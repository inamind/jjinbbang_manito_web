import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fresh, engine, assign, videoId } from '../game.js'
import { sheetsStore } from '../storage.js'

function memory() {
  let data = fresh()
  return {
    read: async () => structuredClone(data),
    write: async (x) => {
      data = structuredClone(x)
    },
    async archive(d) {
      this.saved = d
    },
  }
}
async function setup(store = memory()) {
  const api = engine(store, { admin: 'test-admin', pepper: 'test-pepper' })
  const admin = (await api('admin', { password: 'test-admin' })).token
  const reg = (i) => api('register', { login: 'test' + i, pin: '0001' })
  const advance = (stage, operation = randomUUID()) => api('advance', { stage, operation }, admin)
  const people = await Promise.all(Array.from({ length: 4 }, (_, i) => reg(i)))
  await assert.rejects(advance(0), { code: 'NOT_ENOUGH_PARTICIPANTS' })
  people.push(await reg(4))
  return { store, api, admin, reg, advance, people, tokens: people.map((x) => x.token) }
}
test('5~50명 무작위 배정, 중복·자기 배정 없음, 상호 추천 가능', () => {
  let mutual = false
  for (const n of [5, 6, 10, 30, 50])
    for (let i = 0; i < 50; i++) {
      const ids = Array.from({ length: n }, (_, j) => j),
        e = assign(ids)
      assert.equal(e.length, n * 2)
      for (const id of ids) {
        assert.deepEqual(
          e
            .filter((x) => x.to === id)
            .map((x) => x.slot)
            .sort(),
          [1, 2],
        )
        const out = e.filter((x) => x.from === id)
        assert.equal(new Set(out.map((x) => x.to)).size, 2)
        assert.ok(out.every((x) => x.to !== id))
        mutual ||= out.some((x) => e.some((y) => y.from === x.to && y.to === id))
      }
    }
  assert.ok(mutual)
})
test('가입, 중복, PIN 잠금, 임시 PIN과 세션 폐기', async () => {
  const { api, admin, tokens } = await setup()
  const login = (pin) => api('login', { login: 'TEST0', pin })
  await assert.rejects(api('register', { login: 'TeSt0', pin: '0000' }), {
    code: 'DUPLICATE_ID',
  })
  for (let i = 0; i < 5; i++) await assert.rejects(login('1111'))
  await assert.rejects(login('0001'), { code: 'RATE_LIMITED' })
  const id = (await api('home', {}, admin)).list[0].id
  await api('resetPin', { id, pin: '0002' }, admin)
  await assert.rejects(api('home', {}, tokens[0]), { code: 'UNAUTHENTICATED' })
  const tmp = await login('0002')
  assert.equal(tmp.role, 'change')
  await assert.rejects(api('withdraw', {}, tmp.token))
  const user = await api('change', { old: '0002', pin: '0003' }, tmp.token)
  assert.equal(user.role, 'user')
  await api('logout', {}, user.token)
  await assert.rejects(api('home', {}, user.token))
  await api('withdraw', {}, tokens[2])
  await api('remove', { id }, admin)
  assert.equal((await api('home', {}, admin)).list.length, 3)
})
test('카페 아이디만 등록하고 표시하며 기존 요청의 이름은 저장하지 않음', async () => {
  const store = memory()
  const api = engine(store, { admin: 'test-admin', pepper: 'test-pepper' })
  const user = await api('register', { login: '기타왕_K', pin: '0123', name: 'old' })
  assert.deepEqual(user.me, { login: '기타왕_K' })
  assert.deepEqual(user.list, [user.me])
  assert.ok(!('name' in (await store.read()).people[0]))
  assert.deepEqual((await api('login', { login: '기타왕_k', pin: '0123' })).me, user.me)
  await assert.rejects(api('register', { login: '기타왕_k', pin: '1111' }), { code: 'DUPLICATE_ID' })
})
test('기존 기본 안내를 갱신하고 직접 작성한 안내는 유지', async () => {
  const store = memory()
  const api = engine(store, { admin: 'test-admin', pepper: 'test-pepper' })
  const db = await store.read()
  const current = db.game.notice
  db.game.notice = '두 친구에게 한 곡씩 추천하고,\n추천받은 곡 중 내 연주곡을 골라요!'
  await store.write(db)
  assert.equal((await api('public')).notice, current)
  db.game.notice = '직접 작성한 안내'
  await store.write(db)
  assert.equal((await api('public')).notice, db.game.notice)
})
test('전체 흐름, 권한, 동시 저장, 마감, 익명, 중복 추천, PNG, 초기화', async () => {
  const { api, admin, advance, tokens, reg, store } = await setup()
  assert.deepEqual(await api('stage'), { stage: 0 })
  const operation = randomUUID()
  const [a, b] = await Promise.all([advance(0, operation), advance(0, operation)])
  assert.deepEqual(a, b)
  assert.deepEqual(await api('stage'), { stage: 1 })
  assert.ok(a.list.every((p) => !('name' in p) && p.sent.every((r) => /^test[0-4]$/.test(r.target))))
  await assert.rejects(advance(0))
  await assert.rejects(reg(5))
  await assert.rejects(api('withdraw', {}, tokens[0]))
  await assert.rejects(api('remove', { id: a.list[0].id }, admin))
  await assert.rejects(api('advance', { stage: 1, operation: randomUUID() }, tokens[0]))
  const home = (i) => api('home', {}, tokens[i])
  const images = (t) => api('image', { type: t }, admin)
  const payload = {
    title: '=위험한 <script>',
    artist: '가수',
    reason: '신나요',
    url: 'https://youtu.be/abcdefghijk',
  }
  const send = (p, t) => api('save', { ...payload, id: p.id }, t)
  const edge = a.list[0].sent[0]
  await assert.rejects(send(edge, tokens[1]))
  await assert.rejects(send(edge, admin))
  await send(edge, tokens[0])
  await api('delete', { id: edge.id }, tokens[0])
  await Promise.all(
    a.list.flatMap((p, i) => p.sent.filter((r) => r.target !== 'test1').map((r) => send(r, tokens[i]))),
  )
  await Promise.all([send(edge, tokens[0]), send(edge, tokens[0])])
  const pending = await home(0)
  assert.equal(pending.received.length, 0)
  assert.deepEqual(pending.list, a.list.map(({ login }) => ({ login })))
  await assert.rejects(
    api('advance', { stage: 1, operation: randomUUID(), revision: a.revision }, admin),
    { code: 'STALE_ADVANCE' },
  )
  await advance(1)
  await assert.rejects(send(edge, tokens[0]))
  await assert.rejects(api('delete', { id: edge.id }, tokens[0]))
  await assert.rejects(images('recommendations'))
  const closed = await home(0)
  assert.deepEqual(closed.list, pending.list)
  assert.deepEqual(closed.received, [1, 2].map((slot) => ({
    slot,
    song: { title: payload.title, artist: payload.artist, selected: false },
  })))
  assert.ok((await home(1)).received.some((r) => !r.song))
  const ownSongId = (await api('home', {}, admin)).list[0].received[0].song.id
  await assert.rejects(api('select', { ids: [ownSongId] }, tokens[0]), { code: 'INVALID_STAGE' })
  await advance(2)
  const received = (await home(0)).received
  assert.equal(received[0].song.title, received[1].song.title)
  assert.doesNotMatch(JSON.stringify(received), /test[0-4]/)
  assert.doesNotMatch(JSON.stringify(received), /"(?:giver|reason|video|edge)"/)
  const shared = (await home(1)).list
  assert.deepEqual(shared.map((p) => p.login), a.list.map((p) => p.login))
  assert.ok(shared.every((p) => p.received.length === 2))
  assert.deepEqual(shared[0].received[0].song, { title: payload.title, artist: payload.artist, selected: false })
  assert.doesNotMatch(JSON.stringify(shared), /"(?:giver|reason|video|id|edge|done)"/)
  const anonymousImage = await images('recommendations')
  assert.deepEqual(anonymousImage.rows, shared)
  assert.deepEqual(anonymousImage.rows[1].received.map((r) => r.slot), [1, 2])
  assert.ok(anonymousImage.rows[1].received.some((r) => !r.song))
  await assert.rejects(images('assignments'))
  await assert.rejects(api('image', { type: 'recommendations' }, tokens[0]))
  const ids = received.map((x) => x.song.id)
  await assert.rejects(api('select', { ids: [ids[0]] }, tokens[1]), { code: 'FORBIDDEN' })
  await assert.rejects(api('select', { ids: [] }, tokens[0]), { code: 'INVALID_INPUT' })
  const firstPick = await api('select', { ids: [ids[0]] }, tokens[0])
  assert.deepEqual(firstPick.received.map((r) => r.song.selected), [true, false])
  await assert.rejects(api('select', { ids }, tokens[0]), { code: 'INVALID_INPUT' })
  await api('select', { ids: [ids[1]] }, tokens[0])
  const otherPlayerView = await home(1)
  assert.deepEqual(otherPlayerView.list[0].received.map((r) => r.song.selected), [false, true])
  await assert.rejects(images('performances'), { code: 'INVALID_STAGE' })
  await advance(3)
  assert.ok((await home(0)).received.every((r) => /^test[0-4]$/.test(r.giver) && r.song.video === 'abcdefghijk'))
  assert.ok((await home(1)).list[0].received.every((r) => /^test[0-4]$/.test(r.giver) && r.song.reason === payload.reason))
  await assert.rejects(api('select', { ids: [ids[0]] }, tokens[0]), { code: 'INVALID_STAGE' })
  const assignments = (await images('assignments')).rows
  for (const recipient of assignments) {
    const receivedFrom = a.list.filter((p) => p.sent.some((edge) => edge.target === recipient.login))
    assert.deepEqual(recipient.recommenders.map((p) => p.slot), [1, 2])
    assert.deepEqual(
      recipient.recommenders.map((p) => p.login).sort(),
      receivedFrom.map((p) => p.login).sort(),
    )
  }
  await assert.rejects(images('recommendations'), { code: 'INVALID_STAGE' })
  const finalImage = await images('performances')
  assert.deepEqual(finalImage.rows, [{
    login: 'test0',
    received: [{ slot: 2, song: { title: payload.title, artist: payload.artist, selected: true } }],
  }])
  assert.equal(assignments.length, 5)
  assert.doesNotMatch(JSON.stringify(assignments), /"name"|"id"|verifier|salt|token/)
  const reset = () => api('reset', { confirm: '초기화', stage: 4, operation: randomUUID() }, admin)
  const save = store.archive
  store.archive = async () => {
    throw Error('archive error')
  }
  await assert.rejects(reset())
  assert.equal((await home(0)).event.stage, 4)
  store.archive = save
  await reset()
  assert.deepEqual(await api('stage'), { stage: 0 })
  assert.doesNotMatch(JSON.stringify(store.saved), /verifier|salt|pepper|token/)
  assert.equal((await store.read()).people.length, 0)
  await assert.rejects(home(0))
  await assert.rejects(api('home', {}, admin))
})
test('YouTube 검증', () => {
  for (const x of [
    'javascript:alert(1)',
    'https://youtube.com.example.org/watch?v=abcdefghijk',
    'http://youtu.be/abc',
    'https://youtube.com@evil.example',
  ])
    assert.throws(() => videoId(x))
  assert.equal(videoId('https://www.youtube.com/watch?v=abcdefghijk&t=10'), 'abcdefghijk')
})
test('공개 편집 시트는 읽기·쓰기 전에 거절', async () => {
  let calls = 0
  await assert.rejects(
    sheetsStore('sheet', {
      request: async () => {
        calls++
        return {
          data: { capabilities: { canEdit: true }, permissions: [{ type: 'anyone', role: 'writer' }] },
        }
      },
    }),
    /private/,
  )
  assert.equal(calls, 1)
})

test('모의 Sheets에서 기존 탭 보존, 수식의 문자열 저장, 보관 검증 실패와 재시도', async () => {
  const tabs = [{ sheetId: 0, title: '기존 탭' }],
    values = { '기존 탭': [['기존 데이터']] }
  let corrupt = true
  const client = {
    async request({ url, data }) {
      if (url.includes('/drive/v3/'))
        return { data: { capabilities: { canEdit: true }, permissions: [{ type: 'user', role: 'owner' }] } }
      if (url.includes('?fields=sheets'))
        return { data: { sheets: tabs.map((properties) => ({ properties })) } }
      if (url.includes('/values:batchGet'))
        return {
          data: {
            valueRanges: new URL(url).searchParams
              .getAll('ranges')
              .map((r) => ({ values: values[r.split('!')[0]] })),
          },
        }
      if (url.includes('/values/M_Archive_'))
        return { data: { values: corrupt ? [] : values[url.split('/values/')[1].split('!')[0]] } }
      assert.ok(url.endsWith(':batchUpdate'))
      for (const op of data.requests) {
        if (op.addSheet) {
          tabs.push(op.addSheet.properties)
          continue
        }
        const { range, rows } = op.updateCells
        const tab = tabs.find((t) => t.sheetId === range.sheetId)
        values[tab.title] = rows.map((row) =>
          row.values.map(({ userEnteredValue: v }) => {
            assert.ok(!('formulaValue' in v))
            return Object.values(v)[0]
          }),
        )
      }
      return {}
    },
  }
  const store = await sheetsStore('test', client)
  const { api, admin, advance, tokens } = await setup(store)
  assert.ok(!values.M_Participants[0].includes('name'))
  values.M_Participants.forEach((row, i) => row.splice(1, 0, i === 0 ? 'name' : 'old-' + i))
  const returning = await api('login', { login: 'test0', pin: '0001' })
  assert.deepEqual(returning.me, { login: 'test0' })
  const started = await advance(0)
  await api(
    'save',
    { id: started.list[0].sent[0].id, title: '=1+1', artist: '테스트', reason: '', url: '' },
    tokens[0],
  )
  assert.equal(values.M_Recommendations[1][2], '=1+1')
  const reset = () => api('reset', { stage: 1, confirm: '초기화', operation: randomUUID() }, admin)
  await assert.rejects(reset(), /verification/)
  assert.equal((await store.read()).people.length, 5)
  corrupt = false
  await reset()
  assert.equal((await store.read()).people.length, 0)
  const archives = tabs.filter((t) => t.title.startsWith('M_Archive_'))
  assert.equal(archives.length, 2)
  for (const t of archives) assert.doesNotMatch(JSON.stringify(values[t.title]), /salt|verifier|old-/)
  assert.deepEqual(values['기존 탭'], [['기존 데이터']])
})
