import http from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { engine } from './game.js'
import { localStore, sheetsStore } from './storage.js'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { isIPv4 } from 'node:net'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const {
  SHEET_ID, ADMIN_PASSWORD, PIN_PEPPER, PORT = 4173, HOST = '127.0.0.1',
  PUBLIC_ORIGIN = process.env.RENDER_EXTERNAL_URL, PAGES_ORIGIN,
} = process.env
const dir = process.env.NODE_ENV === 'test' ? process.env.TEST_DATA_DIR : '.local'
// Optional private preview. Keep the normal listener on loopback and share
// its game engine and sessions with a second listener on the VPN only.
function mobilePreview() {
  if (!process.argv.includes('--mobile')) return
  if (SHEET_ID || PUBLIC_ORIGIN) throw Error('Mobile preview is for local games only')
  const status = JSON.parse(execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8' }))
  const address = status.Self?.TailscaleIPs?.find(isIPv4)
  if (status.BackendState !== 'Running' || !status.Self.UserID || !address)
    throw Error('Start Tailscale before mobile preview')
  const allowed = new Set([address])
  for (const peer of Object.values(status.Peer || {})) {
    if (peer.UserID !== status.Self.UserID || !['android', 'ios'].includes(peer.OS?.toLowerCase())) continue
    for (const ip of peer.TailscaleIPs.filter(isIPv4)) allowed.add(ip)
  }
  if (allowed.size === 1) throw Error('No mobile devices on this Tailscale account')
  return { address, allowed }
}
const mobile = mobilePreview()
if (PAGES_ORIGIN && (new URL(PAGES_ORIGIN).origin !== PAGES_ORIGIN || !PAGES_ORIGIN.startsWith('https://')))
  throw Error('Set PAGES_ORIGIN to an exact HTTPS origin')
if (process.env.RENDER === 'true' && !SHEET_ID) throw Error('Configure the Google Sheets store before deploy')
let auth = { admin: ADMIN_PASSWORD, pepper: PIN_PEPPER }
if (!SHEET_ID) {
  if (HOST !== '127.0.0.1') throw Error('Local games must use loopback')
  await mkdir(dir, { recursive: true })
  const path = dir + '/secrets.json'
  try {
    auth = JSON.parse(await readFile(path, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    auth = { admin: randomBytes(9).toString('base64url'), pepper: randomBytes(32).toString('hex') }
    await writeFile(path, JSON.stringify(auth), { flag: 'wx', mode: 0o600 })
  }
  if (ADMIN_PASSWORD) auth.admin = ADMIN_PASSWORD
  console.log('Local game. Administrator password in .local/secrets.json (admin).')
} else if (!PUBLIC_ORIGIN?.startsWith('https://') || !auth.admin || !(auth.pepper?.length >= 32))
  throw Error('Set PUBLIC_ORIGIN, ADMIN_PASSWORD and PIN_PEPPER')
const run = engine(SHEET_ID ? await sheetsStore(SHEET_ID) : await localStore(dir), auth)
const types = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff2: 'font/woff2',
}
async function handleRequest(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-src https://www.youtube-nocookie.com; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  )
  if (!SHEET_ID) {
    const vpn = mobile && req.socket.localAddress === mobile.address
    const hosts = vpn ? [mobile.address + ':' + PORT] : ['127.0.0.1:' + PORT, 'localhost:' + PORT]
    if (!hosts.includes(req.headers.host) || (vpn && !mobile.allowed.has(req.socket.remoteAddress)))
      return res.writeHead(403).end()
  }
  const fromPages = Boolean(PAGES_ORIGIN && req.headers.origin === PAGES_ORIGIN)
  if (req.url === '/api' && fromPages) {
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Origin', PAGES_ORIGIN)
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Max-Age', '600')
      return res.writeHead(204).end()
    }
  }
  if (req.url === '/api' && req.method === 'POST') {
    res.setHeader('Content-Type', 'application/json')
    if (
      (!fromPages && req.headers.origin !== (PUBLIC_ORIGIN || 'http://' + req.headers.host)) ||
      req.headers['content-type'] !== 'application/json'
    )
      return res.writeHead(403).end()
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 8192) return res.writeHead(413).end()
      }
      const { action, data } = JSON.parse(body)
      const source = fromPages ? 'pages-proxy' : req.socket.remoteAddress
      const out = await run(action, data, req.headers.authorization?.slice(7), source, fromPages)
      return res.end(JSON.stringify({ data: out }))
    } catch (e) {
      if (!e.client) console.error('API failure', e.code || e.name)
      return res.end(
        JSON.stringify({
          error: e.client ? e.code : 'STORAGE_ERROR',
          message: e.client ? e.message : '저장소에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.',
        }),
      )
    }
  }
  const url = req.url === '/' ? '/index.html' : req.url
  let file
  if (/^\/[a-z0-9-]+\.(html|css|js|svg|webp)$/.test(url)) file = 'public' + url
  if (/^\/(jua|noto)\/(index\.css|LICENSE|files\/[\w-]+\.woff2)$/.test(url)) {
    file = url
      .replace('/jua/', 'node_modules/@fontsource/jua/')
      .replace('/noto/', 'node_modules/@fontsource-variable/noto-sans-kr/')
    res.setHeader('Cache-Control', 'public,max-age=86400')
  }
  if (!file || req.method !== 'GET') return res.writeHead(404).end()
  try {
    const bytes = await readFile(file)
    res.setHeader('Content-Type', types[file.split('.').pop()] || 'text/plain')
    res.end(bytes)
  } catch {
    res.writeHead(404).end()
  }
}
function listen(address) {
  http.createServer(handleRequest).listen(Number(PORT), address, () => console.log('http://' + address + ':' + PORT))
}
listen(HOST)
if (mobile) listen(mobile.address)
