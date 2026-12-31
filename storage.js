import { GoogleAuth } from 'google-auth-library'
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import { fresh } from './game.js'

export async function localStore(dir) {
  await mkdir(dir, { recursive: true })
  const file = dir + '/game.json'
  const read = async () => JSON.parse(await readFile(file, 'utf8'))
  async function write(data) {
    await writeFile(file + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 })
    await rename(file + '.tmp', file)
  }
  try {
    await read()
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    await write(fresh())
  }
  return {
    read,
    write,
    async archive(data) {
      const path = dir + '/archive-' + data.game.id + '.json',
        json = JSON.stringify(data, null, 2)
      await writeFile(path, json, { mode: 0o600 })
      if ((await readFile(path, 'utf8')) !== json) throw Error('Archive verification failed')
    },
  }
}

const tables = {
  game: ['M_Games', 'id name date notice stage created'],
  people: ['M_Participants', 'id login salt verifier version change'],
  edges: ['M_Assignments', 'id from to slot'],
  songs: ['M_Recommendations', 'id edge title artist reason video'],
  picks: ['M_Selections', 'person song'],
  audit: ['M_Audit', 'time action actor details'],
}
const schema = Object.entries(tables).map(([key, [title, fields]]) => ({
  key,
  title,
  cols: fields.split(' '),
}))
const rowsFor = (data, { key, cols }) => [
  cols,
  ...(key === 'game' ? [data.game] : data[key]).map((row) => cols.map((k) => row[k] ?? '')),
]
// Explicit cell types prevent Sheets interpreting input as formulas, dates or numbers.
function update(sheetId, rows) {
  const values = rows.map((row) => ({
    values: row.map((x) => ({
      userEnteredValue: {
        [typeof x === 'number' ? 'numberValue' : typeof x === 'boolean' ? 'boolValue' : 'stringValue']: x,
      },
    })),
  }))
  return { updateCells: { range: { sheetId }, rows: values, fields: 'userEnteredValue' } }
}
export async function sheetsStore(
  id,
  client = new GoogleAuth({
    credentials: process.env.GOOGLE_CREDENTIALS_JSON
      ? JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON)
      : undefined,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
  }),
) {
  if (!/^[\w-]+$/.test(id)) throw Error('Invalid spreadsheet ID')
  const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + id
  async function permission() {
    const { data } = await client.request({
      url:
        'https://www.googleapis.com/drive/v3/files/' +
        id +
        '?fields=capabilities(canEdit),permissions(type,role,deleted)',
    })
    if (
      !data.capabilities?.canEdit ||
      !data.permissions?.length ||
      data.permissions.some((p) => !p.deleted && p.type !== 'user')
    )
      throw Error('Require private spreadsheet with explicit user access only')
  }
  const get = async (path) => (await client.request({ url: base + path })).data
  const metadata = async () =>
    (await get('?fields=sheets(properties(sheetId,title,gridProperties(rowCount)))')).sheets.map(
      (s) => s.properties,
    )
  const batch = (requests) =>
    client.request({ url: base + ':batchUpdate', method: 'POST', data: { requests } })
  const add = (title, sheetId, rowCount) => ({
    addSheet: { properties: { title, sheetId, gridProperties: { rowCount, columnCount: 8 } } },
  })
  const nextId = (tabs) => Math.max(0, ...tabs.map((t) => t.sheetId)) + 1
  await permission()
  const tabs = await metadata()
  const found = schema.filter((s) => tabs.some((t) => t.title === s.title))
  if (!found.length) {
    if (tabs.some((t) => t.title.startsWith('M_'))) throw Error('Existing M_ tabs detected')
    const initial = fresh()
    await batch(
      schema.flatMap((s, i) => {
        const sid = nextId(tabs) + i
        return [add(s.title, sid, 1000), update(sid, rowsFor(initial, s))]
      }),
    )
  } else if (found.length !== schema.length) throw Error('Incomplete game tables')
  let before, active
  async function read() {
    await permission()
    active = await metadata()
    const { valueRanges } = await get(
      '/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&' +
        schema.map((s) => 'ranges=' + s.title + '!A:H').join('&'),
    )
    const data = {}
    schema.forEach(({ key, cols }, i) => {
      const [header, ...rows] = valueRanges[i].values
      // Older participant sheets have an extra column before login. Map by header
      // so the ID and PIN verifier stay aligned until the next participant write.
      const legacy = key === 'people' && JSON.stringify(header) === JSON.stringify(['id', 'name', ...cols.slice(1)])
      if (!legacy && JSON.stringify(header) !== JSON.stringify(cols)) throw Error('Schema mismatch')
      const list = rows.map((row) => Object.fromEntries(cols.map((col) => [col, row[header.indexOf(col)] ?? ''])))
      if (key === 'game' && (list.length !== 1 || !list[0].id || !Number.isInteger(list[0].stage)))
        throw Error('Invalid game')
      data[key] = key === 'game' ? list[0] : list
    })
    before = structuredClone(data)
    return data
  }
  async function write(data) {
    const requests = []
    for (const s of schema) {
      if (JSON.stringify(data[s.key]) === JSON.stringify(before[s.key])) continue
      const { sheetId, gridProperties } = active.find((t) => t.title === s.title)
      const rows = rowsFor(data, s)
      if (rows.length > gridProperties.rowCount)
        requests.push({
          appendDimension: {
            sheetId,
            dimension: 'ROWS',
            length: rows.length - gridProperties.rowCount + 100,
          },
        })
      requests.push(update(sheetId, rows))
    }
    await batch(requests)
  }
  async function archive(data) {
    const baseName = 'M_Archive_' + data.game.id.replaceAll('-', '')
    let name = baseName
    // A prior archive can survive a failed activation. Preserve it on retry.
    for (let i = 2; active.some((t) => t.title === name); i++) name = baseName + '_' + i
    const rows = schema.flatMap((s) => [
      [s.title],
      ...rowsFor(data, s.key === 'people' ? { ...s, cols: ['id', 'login'] } : s),
    ])
    const sid = nextId(active)
    await batch([add(name, sid, rows.length), update(sid, rows)])
    const saved = (await get('/values/' + name + '!A:H?valueRenderOption=UNFORMATTED_VALUE')).values
    if (saved?.length !== rows.length || rows.some((r, i) => r.some((x, j) => x !== (saved[i][j] ?? ''))))
      throw Error('Archive verification failed')
  }
  return { read, write, archive }
}
