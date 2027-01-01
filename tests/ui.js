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
  base = 'http://127.0.0.1:4199',
  screenshotDir = process.env.SCREENSHOT_DIR || '.local'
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
  await mkdir(screenshotDir, { recursive: true })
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
    await p.screenshot({
      path: join(screenshotDir, name + '.png'),
      animations: 'disabled',
      fullPage: !(await p.locator('dialog[open]').count()),
      style: '#toast { visibility: hidden }',
    })
  }
  const snapDialog = async (name, button) => {
    await action(button)
    await wait('dialog[open]')
    await snap(name)
    await p.locator('dialog .round').click()
  }
  const advance = async (stage, expected) => {
    await action('advance')
    await wait('dialog[open]')
    if (expected) assert.match(await p.locator('dialog').innerText(), expected)
    await snap('admin-confirm-' + stage)
    await p.locator('dialog .primary').click()
    await wait('main.admin details')
  }
  const participantStage = async (stage) => {
    for (const tab of [0, 1, 2]) {
      await p.locator(`nav [data-action="tab:${tab}"]`).click()
      await wait(`nav [data-action="tab:${tab}"][aria-current="true"]`)
      await snap(`participant-${stage}-${tab}`)
    }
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
  assert.match(await p.locator('.notice').innerText(), /두 명의 마니또가 나에게 한 곡씩 추천/)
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
  await snapDialog('help', 'help')
  await action('id')
  await wait('.solo .bunny')
  assert.match(await p.locator('.cafe-tip').innerText(), /카페와 동일한 아이디/)
  await snap('id')
  await fill('login', '기타친구')
  await submit()
  await wait('.solo .wink')
  assert.match(await p.locator('form').innerText(), /로그인 암호 4자리/)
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
  assert.match(await p.locator('.card').innerText(), /추천곡이 마감되면 내 마니또 두 명/)
  await snap('waiting')
  await action('account')
  await wait('dialog[open] .pup')
  assert.equal(await p.locator('dialog p').innerText(), '찐빵기타')
  await snap('puppy-profile')
  await p.locator('dialog .round').click()
  await action('account')
  await snapDialog('change-password', 'change')
  await action('account')
  await snapDialog('withdraw', 'withdraw')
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
  const members = []
  for (const login of ['기타칩', '귤잼', '리프토끼', '민트솔로', '소리용', '앰프별', '핑크피크']) {
    const registration = await playerApi('register', { login, pin: '0001' })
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
  await snap('admin-recruiting')
  await snapDialog('admin-settings', 'settings')
  await p.locator('summary').nth(1).click()
  const personButton = async (actionName) => {
    await p.locator(`details[open] [data-action^="${actionName}:"]`).click()
    await wait('dialog[open]')
    await snap('admin-' + actionName)
  }
  await personButton('remove')
  await p.locator('dialog .round').click()
  await personButton('resetPin')
  await fill('pin', '0002')
  await p.locator('dialog form button:not([type])').click()
  await wait('main.admin details')
  const loginPage = await browser.newPage({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' })
  loginPage.on('pageerror', (e) => errors.push(e.message))
  p = loginPage
  await p.goto(base)
  await action('id')
  await fill('login', '기타칩')
  await submit()
  await wait('form[data-kind="login"]')
  await snap('participant-login')
  await fill('pin', '0002')
  await submit()
  await wait('form[data-kind="change"]')
  await snap('temporary-password')
  await fill('old', '0002')
  await fill('pin', '0003')
  await submit()
  await wait('.tabs')
  members[0] = await post('login', { login: '기타칩', pin: '0003' })
  p = a
  await p.setViewportSize({ width: 1250, height: 880 })
  await advance(1)
  await snap('admin')
  await p.setViewportSize({ width: 360, height: 740 })
  await snap('admin-mobile')
  p = user
  await p.locator('.steps .now').filter({ hasText: '추천곡 등록' }).waitFor({ timeout: 10000 })
  await wait('form[data-kind="save"]')
  await snap('song-form')
  await p.locator('[name="title"]').nth(1).fill('임시 작성')
  for (let i = 0; i < 2; i++) {
    const f = p.locator('form').nth(i)
    if (i === 1) assert.equal(await f.locator('[name="title"]').inputValue(), '임시 작성')
    await f.locator('[name="title"]').fill(['밤하늘 기타', '분홍 앰프'][i])
    await f.locator('[name="artist"]').fill('찐빵 밴드')
    await f.locator('[name="reason"]').fill('추천 이유 <b>문자열</b>')
    await f.locator('button:not([type])').click()
    await wait('form[data-kind="save"]')
  }
  await p.locator('[data-action^="delete:"]').first().click()
  await snap('delete-song')
  await p.locator('dialog .round').click()
  await participantStage(1)
  const titles = [
    '하늘을 닮은 코드', '달빛 산책', '귤빛 소나타', '너와 나의 리프', '느린 새벽', '별 헤는 밤',
    '여름 끝자락', '초록 파도', '따뜻한 피크', '스무 살의 기타', '바람 타고', '밤의 합주', '구름 스텝', '비밀 코드',
  ]
  for (const member of members) {
    const info = await post('home', {}, member.token)
    for (const edge of info.sent)
      await post(
        'save',
        { id: edge.id, title: titles.shift(), artist: '연습실 밴드', reason: '기타 솔로가 잘 어울려요!', url: '' },
        member.token,
      )
  }
  p = a
  await advance(2, /미등록 0건 · 미완료 0명/)
  await snap('admin-closed')
  p = user
  await action('tab:0')
  await wait('nav [data-action="tab:0"][aria-current="true"]')
  assert.equal(await p.locator('.steps .now').innerText(), '3\n추천곡 마감')
  await p.getByRole('button', { name: '내가 받은 곡 보기' }).click()
  await wait('main.game .song')
  assert.equal(await p.locator('main.game .song').count(), 2)
  assert.equal(await p.locator('form[data-kind="select"]').count(), 0)
  assert.doesNotMatch(await p.locator('main.game').innerText(), /마니또 [12] ·|기타 솔로가 잘 어울려요/)
  await participantStage(2)
  p = a
  await advance(3)
  await snap('admin-songs')
  p = user
  await action('tab:1')
  await wait('.pick')
  const choices = p.getByRole('radio')
  assert.equal(await choices.count(), 2)
  assert.equal(await p.locator('.pick input:checked').count(), 0)
  await choices.first().check()
  await submit()
  await wait('.pick')
  assert.equal(await choices.first().isChecked(), true)
  await choices.nth(1).check()
  assert.equal(await choices.first().isChecked(), false)
  assert.equal(await choices.nth(1).isChecked(), true)
  await action('tab:2')
  await wait('.roster-title')
  await action('tab:1')
  await wait('.pick')
  assert.equal(await choices.nth(1).isChecked(), true)
  await submit()
  await wait('.pick')
  await p.reload()
  await wait('main.game .tabs')
  await action('tab:1')
  await wait('.pick')
  assert.equal(await p.locator('.pick input:checked').count(), 1)
  assert.equal(await choices.nth(1).isChecked(), true)
  await snap('select')
  const ownSong = await p.locator('form .song h3').nth(1).innerText()
  await apiAnonymousCheck()
  for (const [i, member] of members.entries()) {
    if (i === members.length - 1) break
    const { received } = await post('home', {}, member.token)
    await post('select', { ids: [received[0].song.id] }, member.token)
  }
  await participantStage(3)
  async function apiAnonymousCheck() {
    const other = await playerApi('home', {}, members[0].token)
    assert.ok(other.data.list[0].received.some((r) => r.song.title === ownSong && r.song.selected))
    assert.deepEqual(other.data.list[0].received.map((r) => r.song.selected), [false, true])
    assert.doesNotMatch(JSON.stringify(other.data.list), /"(?:giver|reason|video|edge|id|done)"/)
    await action('tab:2')
    await wait('.roster-title')
    const row = p.locator('section.card').first()
    assert.match(await row.innerText(), /선택 1곡/)
    assert.match(await row.innerText(), /마니또 1\s/)
    assert.ok((await row.innerText()).includes(ownSong))
    assert.doesNotMatch(await row.innerText(), /마니또 [12] ·|기타 솔로가 잘 어울려요/)
  }
  p = a
  await action('refresh')
  await wait('main.admin')
  await snapDialog('admin-images-anonymous', 'images')
  await action('images')
  assert.equal(await p.getByRole('button', { name: '마니또로부터 추천받은 곡' }).count(), 1)
  assert.equal(await p.locator('[data-action="image:performances"]').count(), 0)
  await action('image:recommendations')
  await wait('#preview img')
  assert.equal(await p.locator('#preview img').getAttribute('alt'), '마니또로부터 추천받은 곡')
  const saveButton = await p.getByRole('button', { name: 'PNG 저장' }).boundingBox()
  assert.ok(saveButton && saveButton.y + saveButton.height <= p.viewportSize().height)
  await p.locator('#preview img').evaluate((img) => img.decode())
  await snap('admin-preview-anonymous')
  const anonDownload = p.waitForEvent('download')
  await action('download')
  await (await anonDownload).saveAs(join(screenshotDir, 'share-anonymous.png'))
  await p.locator('dialog .round').click()
  await advance(4)
  await snap('admin-completed')
  await p.locator('summary').first().click()
  await snap('admin-participant-details')
  p = user
  await participantStage(4)
  assert.match(await p.locator('section.card').first().innerText(), /마니또 1 · [가-힣]/)
  p = a
  await snapDialog('admin-images-final', 'images')
  for (const t of ['performances', 'assignments']) {
    await action('images')
    assert.equal(await p.locator('[data-action="image:recommendations"]').count(), 0)
    await action('image:' + t)
    await wait('#preview img')
    if (t === 'performances')
      assert.equal(await p.locator('#preview img').getAttribute('alt'), '멤버별 연주곡(최종확정)')
    await p.locator('#preview img').evaluate((img) => img.decode())
    assert.equal(await p.locator('#preview img').evaluate((img) => img.naturalWidth), 1080)
    await snap('admin-preview-' + t)
    const download = p.waitForEvent('download')
    await action('download')
    const image = await download
    assert.ok(image.suggestedFilename().startsWith('manitto_' + t))
    await image.saveAs(join(screenshotDir, 'share-' + t + '.png'))
    await p.locator('dialog .round').click()
  }
  await action('settings')
  await action('reset')
  await snap('admin-reset-game')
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
