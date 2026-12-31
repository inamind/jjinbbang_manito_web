import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { once } from 'node:events'
const dir = await mkdtemp(join(tmpdir(), 'bun-test-'))
const password = randomUUID(),
  base = 'http://127.0.0.1:4199'
const server = spawn(process.execPath, ['server.js'], {
  env: {
    ...process.env,
    NODE_ENV: 'test',
    TEST_DATA_DIR: dir,
    PORT: '4199',
    PAGES_ORIGIN: 'https://players.example',
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: '',
    SHEET_ID: '',
    ADMIN_PASSWORD: password,
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser, p
try {
  await once(server.stdout, 'data')
  await mkdir('.local', { recursive: true })
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  p = await browser.newPage({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  const action = (a) => p.locator('[data-action="' + a + '"]:visible').click()
  const fill = (k, v) =>
    p
      .locator('[name="' + k + '"]')
      .first()
      .fill(v)
  const submit = () => p.locator('form button:not([type])').first().click()
  const wait = async (selector) => {
    await p.waitForSelector(selector)
    await p.waitForSelector('body:not(.busy)')
    await p.evaluate(() => document.fonts.ready)
  }
  const snap = async (name) => {
    await p.evaluate(() => document.fonts.ready)
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      'horizontal overflow ' + name,
    )
    await p.screenshot({ path: '.local/' + name + '.png', animations: 'disabled', fullPage: true })
  }
  const advance = async () => {
    await action('advance')
    await p.locator('dialog .primary').click()
    await wait('main.admin details')
  }
  const post = async (action, data = {}, token = '') => {
    const r = await p.request.post(base + '/api', {
      headers: { Origin: base, Authorization: 'Bearer ' + token },
      data: { action, data },
    })
    const result = await r.json()
    assert.ok(!result.error, result.message)
    return result.data
  }
  const playerApi = async (action, data = {}, token = '', origin = 'https://players.example') => {
    const response = await p.request.post(base + '/api', {
      headers: { Origin: origin, Authorization: 'Bearer ' + token },
      data: { action, data },
    })
    return response.status() === 403 ? { error: 'WRONG_ORIGIN' } : response.json()
  }
  assert.equal((await playerApi('public')).data.participantsOnly, true)
  assert.equal((await playerApi('public', {}, '', 'https://other.example')).error, 'WRONG_ORIGIN')
  const preflight = await p.request.fetch(base + '/api', {
    method: 'OPTIONS',
    headers: { Origin: 'https://players.example', 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(preflight.status(), 204)
  assert.equal(preflight.headers()['access-control-allow-origin'], 'https://players.example')
  assert.equal((await playerApi('admin', { password })).error, 'FORBIDDEN')
  const privateSession = await post('admin', { password })
  for (const action of ['home', 'settings', 'advance', 'reset', 'image']) {
    assert.equal((await playerApi(action, {}, privateSession.token)).error, 'FORBIDDEN')
  }
  await post('logout', {}, privateSession.token)
  await p.route('https://players.example/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const response = await route.fetch({ url: base + path })
    if (path === '/api') {
      assert.equal(response.headers()['access-control-allow-origin'], 'https://players.example')
    }
    await route.fulfill({ response })
  })
  await p.goto('https://players.example/')
  await wait('.landing')
  assert.equal(await p.locator('[data-action="admin"]').count(), 0)
  await snap('public-landing')
  await p.goto(base)
  await wait('.landing')
  await p.evaluate(async () => {
    const image = new Image()
    image.src = '/band.webp'
    await image.decode()
    if (image.width !== 1448 || image.height !== 1086) throw Error('Unexpected sticker atlas size')
    image.src = '/puppy.webp'
    await image.decode()
    if (image.width !== 2 * image.height) throw Error('Expected two square puppy stickers')
  })
  assert.equal(await p.locator('.ensemble .friend').count(), 2)
  await snap('mobile')
  await action('help')
  await wait('dialog[open] .band')
  await p.locator('dialog .round').click()
  await action('id')
  await wait('.solo .bunny')
  assert.match(await p.locator('.cafe-tip').innerText(), /카페와 동일한 아이디/)
  await snap('id')
  await fill('login', '기타친구')
  await submit()
  await wait('.solo .wink')
  assert.equal(await p.locator('form input').count(), 1)
  assert.match(await p.locator('form').innerText(), /카페와 동일한 아이디/)
  await p.locator('form [data-action="back"]').click()
  await wait('input[name="login"]')
  assert.equal(await p.locator('input[name="login"]').inputValue(), '기타친구')
  await fill('login', '찐빵기타')
  await submit()
  await wait('.solo .wink')
  await snap('registration')
  await fill('pin', '0001')
  await submit()
  await wait('.tabs')
  await snap('waiting')
  await action('account')
  await wait('dialog[open] .pup')
  assert.equal(await p.locator('dialog p').innerText(), '찐빵기타')
  await snap('puppy-profile')
  await p.locator('dialog .round').click()
  await action('tab:1')
  await wait('.solo .letter')
  await wait('.pup.asleep')
  await snap('secret')
  await action('tab:2')
  await wait('.roster-title')
  assert.equal(await p.locator('.card .row b').innerText(), '찐빵기타')
  await snap('roster')
  await action('tab:0')
  await wait('.band')
  let members = []
  for (let i = 1; i <= 4; i++) {
    const registration = await playerApi('register', { login: 'friend' + i, pin: '0001' })
    assert.equal(registration.data.role, 'user')
    members.push(registration.data)
  }
  const a = await browser.newPage({ viewport: { width: 1250, height: 880 }, reducedMotion: 'reduce' })
  a.on('pageerror', (e) => errors.push(e.message))
  const user = p
  p = a
  await p.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }))
  await p.goto(base)
  await wait('.landing')
  await snap('desktop')
  await action('admin')
  await wait('.solo .hero')
  await snap('admin-login')
  await p.setViewportSize({ width: 360, height: 740 })
  const pass = p.locator('#admin-password')
  assert.ok(await pass.isVisible())
  assert.equal(await pass.getAttribute('type'), 'password')
  await snap('admin-login-mobile')
  await fill('password', 'test-only')
  await action('togglePassword')
  assert.equal(await pass.getAttribute('type'), 'text')
  assert.equal(await pass.inputValue(), 'test-only')
  await action('togglePassword')
  assert.equal(await pass.getAttribute('type'), 'password')
  await submit()
  await wait('form .error:not(:empty)')
  await action('togglePassword')
  await fill('password', password)
  await submit()
  await wait('main.admin')
  assert.equal(await p.locator('summary > span:first-child').first().innerText(), '찐빵기타')
  await p.setViewportSize({ width: 1250, height: 880 })
  await advance()
  await snap('admin')
  await p.setViewportSize({ width: 360, height: 740 })
  await snap('admin-mobile')
  p = user
  await p.locator('header [data-action="refresh"]').click()
  await wait('form[data-kind="save"]')
  await snap('song-form')
  await p.locator('[name="title"]').nth(1).fill('임시 작성')
  for (let i = 0; i < 2; i++) {
    const f = p.locator('form').nth(i)
    if (i === 1) assert.equal(await f.locator('[name="title"]').inputValue(), '임시 작성')
    await f.locator('[name="title"]').fill('테스트 곡 ' + i)
    await f.locator('[name="artist"]').fill('친구')
    await f.locator('[name="reason"]').fill('추천 이유 <b>문자열</b>')
    await f.locator('button:not([type])').click()
    await wait('form[data-kind="save"]')
  }
  for (const member of members) {
    const info = await post('home', {}, member.token)
    for (const edge of info.sent)
      await post(
        'save',
        { id: edge.id, title: '테스트 노래', artist: '테스트 가수', reason: '즐거운 하루!', url: '' },
        member.token,
      )
  }
  p = a
  await action('refresh')
  await wait('main.admin')
  await advance()
  await advance()
  p = user
  await action('tab:1')
  await wait('.pick')
  await p.locator('input[type="checkbox"]').first().check()
  await submit()
  await wait('.song .chip')
  await snap('select')
  p = a
  await action('refresh')
  await wait('main.admin')
  await advance()
  for (const t of ['recommendations', 'performances', 'assignments']) {
    await action('images')
    await action('image:' + t)
    await wait('#preview img')
    await p.locator('#preview img').evaluate((img) => img.decode())
    assert.equal(await p.locator('#preview img').evaluate((img) => img.naturalWidth), 1080)
    const download = p.waitForEvent('download')
    await action('download')
    assert.ok((await download).suggestedFilename().startsWith('manitto_' + t))
    await p.locator('dialog .round').click()
  }
  await action('settings')
  await action('reset')
  await fill('confirm', '초기화')
  await submit()
  await wait('.landing')
  assert.deepEqual(errors, [])
  console.log('Browser tests passed')
} catch (e) {
  if (p) console.log((await p.locator('body').innerText()).slice(0, 500))
  throw e
} finally {
  await browser?.close()
  server.kill()
}
