import { icon } from './icons.js'
import { imageTitles, makeImage } from './image.js'

const $ = (s) => document.querySelector(s),
  app = $('main'),
  dialog = $('dialog')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const stages = ['모집', '추천곡 등록', '추천곡 마감', '곡 공개', '마니또 공개']
const status = ['참여자 모집 중', '추천곡 등록 중', '추천곡 마감', '연주곡 선택 중', '마니또 공개']
const next = ['게임 시작하기', '추천곡 마감하기', '추천곡 공개하기', '마니또 공개하기']
const sessionKey = 'manito-session:' + location.pathname
let event,
  session,
  token = '',
  screen = 'start',
  login = '',
  tab = 0,
  busy = false,
  syncingStage = false,
  pendingSong = '',
  timer,
  picture
const drafts = new Map()
document.addEventListener('input', (e) => {
  const form = e.target.form
  if (form?.dataset.kind === 'save') drafts.set(form.dataset.id, Object.fromEntries(new FormData(form)))
  if (form?.dataset.kind === 'select') pendingSong = e.target.value
})
const btn = (action, text, css = '', extra = '') =>
  '<button type="button" data-action="' + action + '" class="' + css + '" ' + extra + '>' + text + '</button>'
const round = (action, k, label) => btn(action, icon(k), 'round', 'aria-label="' + label + '"')
const submit = (text, css = 'primary') =>
  '<div role="alert" class="error"></div><button class="' + css + '">' + text + '</button>'
const field = (label, name, type = 'text', attrs = '', value = '') =>
  '<label>' +
  label +
  '<input type="' +
  type +
  '" name="' +
  name +
  '" ' +
  attrs +
  ' value="' +
  esc(value) +
  '"></label>'
const pin = (label = '로그인 암호 4자리', name = 'pin') =>
  field(
    label,
    name,
    'password',
    'required inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" autocomplete="off"',
  )
const area = (label, name, val, placeholder = '') =>
  '<label>' +
  label +
  '<textarea name="' +
  name +
  '" rows="3" maxlength="500" placeholder="' + esc(placeholder) + '">' +
  esc(val) +
  '</textarea></label>'
// Transparent sticker atlas. Each entry is a 350px-wide window at [x, y, height].
const friends = {
  bunny: [15, 0, 384],
  lamb: [361, 0, 384],
  dragon: [712, 0, 384],
  hero: [1098, 0, 384],
  guitar: [29, 386, 345],
  keys: [371, 386, 345],
  bass: [726, 386, 345],
  drums: [1072, 386, 345],
  singer: [34, 733, 353],
  snow: [365, 733, 353],
  wink: [714, 733, 353],
  letter: [1071, 733, 353],
}
const sticker = (name) => {
  const [x, y, h] = friends[name]
  return `<span aria-hidden="true" class="friend ${name}" style="--x:${x};--y:${y};--h:${h}"></span>`
}
const band = '<div class="band">' + ['guitar','keys','singer','drums','bass'].map(sticker).join('') + '</div>'
const solo = (name) => '<div class="solo">' + sticker(name) + '</div>'
const puppy = '<span class="pup" aria-hidden="true"></span>'
const nap = '<div class="solo naptime"><span class="pup asleep" aria-hidden="true"></span>' + sticker('letter') + '</div>'
const withFriend = (name, label) => '<span class="with-friend">' + sticker(name) + '<span>' + label + '</span></span>'
const chip = (text, done) => '<span class="chip ' + (done ? 'ok' : '') + '">' + text + '</span>'
const tag = () => '<span class="tag">' + status[event.stage] + '</span>'
function steps() {
  return (
    '<div class="steps" aria-label="게임 진행 단계">' +
    stages
      .map(
        (s, i) =>
          '<span class="' +
          (i < event.stage ? 'past' : i === event.stage ? 'now' : '') +
          '" ' +
          (i === event.stage ? 'aria-current="step"' : '') +
          '><b>' +
          (i < event.stage ? icon('check') : i + 1) +
          '</b>' +
          s +
          '</span>',
      )
      .join('') +
    '</div>'
  )
}
function toast(text) {
  clearTimeout(timer)
  $('#toast').textContent = text
  timer = setTimeout(() => ($('#toast').textContent = ''), 3000)
}
function modal(title, html) {
  dialog.innerHTML =
    '<div class="bar"><h2>' +
    title +
    '</h2>' +
    round('cancel', 'close', '닫기') +
    '</div><div class="stack">' +
    html +
    '<div class="error" role="alert"></div></div>'
  if (!dialog.open) dialog.showModal()
}
function confirmBox(title, info, action, label, css = 'primary') {
  modal(title, '<p>' + info + '</p>' + btn(action, label, css) + btn('cancel', '취소', 'simple'))
}
function help() {
  modal(
    '찐빵 마니또 게임 방법',
    band +
      [
        '찐빵 카페와 동일한 아이디와 게임 전용 로그인 암호로 가입해요. 5명 이상 모이면 관리자가 게임을 시작해요.',
        '배정된 두 멤버가 일렉기타로 연주하면 좋을 곡을 한 곡씩 추천해요. 누가 골랐는지는 비밀이에요!',
        '추천곡이 마감되면 받은 곡 탭에서 내 추천곡을 미리 볼 수 있어요. 등록한 추천곡의 수정은 마감돼요.',
        '두 명의 마니또가 골라 준 곡 중 연주할 한 곡을 선택해요. 참여 현황에서 모두가 받은 추천곡과 선택 결과를 볼 수 있어요.',
        '마니또가 공개되면 누가 어떤 곡을 추천했는지 알 수 있어요. 추천 이유와 영상 링크도 확인할 수 있어요.',
      ]
        .map((text, i) => '<div><h3>' + (i + 1) + '. ' + stages[i] + '</h3><p>' + text + '</p></div>')
        .join('') +
      btn('cancel', '알겠어요', 'yellow'),
  )
}
function title() {
  if (event.name.replaceAll(' ', '') !== '찐빵마니또')
    return '<h1 class="custom">' + esc(event.name) + '</h1>'
  return (
    '<h1 aria-label="찐빵 마니또"><svg class="title" viewBox="0 0 380 88" aria-hidden="true">' +
    [
      '<g transform="translate(0 5)" stroke="#392321" stroke-width="10">',
      '<g stroke="#392321" stroke-width="10">',
      '<g stroke="#fffaf0" stroke-width="3">',
    ]
      .map(
        (g) =>
          g +
          '<text x="190" y="68" text-anchor="middle" fill="#fffaf0">찐빵 <tspan fill="#ff8295">마니또</tspan></text></g>',
      )
      .join('') +
    '<path d="m16 28 7 8M6 45l11 2m339-17 7-9m-2 21 11-3" stroke="#392321" stroke-width="4.5" stroke-linecap="round"/></svg></h1>'
  )
}
function landing() {
  return (
    '<section class="sheet landing"><div class="scene"><div class="row">' +
    (event.pending ? '<span class="tag">공개 준비 중</span>' : tag()) +
    btn('help', puppy + '<span class="question">?</span>', 'help', 'aria-label="게임 방법"') +
    '</div><div class="ensemble" role="img" aria-label="편지를 든 찐빵과 기타 치는 양, 아기 용">' +
    '<img class="mascot" src="bun.svg" alt="">' +
    sticker('lamb') + sticker('dragon') +
    '</div></div><div class="welcome">' +
    title() +
    '<div class="club">' + icon('guitar') + '일렉기타 모임 찐빵의 곡 추천 게임</div>' +
    (event.date
      ? '<div class="date">' + icon('calendar') + esc(event.date.replaceAll('-', '. ')) + '</div>'
      : '') +
    '<p class="notice">' +
    esc(event.notice) +
    '</p><div class="actions">' +
    (event.pending ? '' : btn('id', icon('person') + '참여자로 시작하기' + icon('arrow'), 'primary')) +
    (event.participantsOnly ? '' : btn('admin', icon('lock') + '관리자 로그인')) +
    '</div></div></section>'
  )
}
function auth() {
  const heading = {
    id: '아이디 입력',
    register: '참여자 가입',
    login: '참여자 로그인',
    admin: '관리자 로그인',
    change: '새 로그인 암호 설정',
  }[screen]
  const body = {
    id:
      (event.stage === 0
        ? '<p class="cafe-tip">처음 가입하시나요?\n찐빵 카페와 동일한 아이디를 입력해 주세요.</p>'
        : '') +
      field(
        '아이디',
        'login',
        'text',
        'required autocomplete="username" minlength="2" maxlength="32" autocapitalize="none" autocorrect="off" spellcheck="false"',
        login,
      ) +
      '<p class="sub">한글, 영문, 숫자, 밑줄, 하이픈을 사용해 2~32자로 입력해 주세요.</p>',
    admin:
      '<div class="admin-password"><label for="admin-password">관리자 비밀번호</label>' +
      '<div class="password-entry"><input id="admin-password" name="password" type="password" required ' +
      'autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" ' +
      'enterkeyhint="go" placeholder="비밀번호를 입력하세요">' +
      btn('togglePassword', icon('eye') + '보기', 'password-toggle',
        'aria-controls="admin-password" aria-label="비밀번호 보기"') +
      '</div></div>',
    register:
      '<p class="cafe-tip">찐빵 카페와 동일한 아이디인지 확인해 주세요.</p>' +
      '<div class="row"><p>아이디 <b>' +
      esc(login) +
      '</b></p>' +
      btn('back', '수정', 'simple') +
      '</div><p class="sub">아이디는 참여자 명단과 공유 이미지에 표시돼요.</p>' +
      pin('게임 전용 로그인 암호 4자리'),
    login: '<p>아이디 <b>' + esc(login) + '</b></p>' + pin(),
    change: '<p>임시 로그인 암호를 새 암호로 변경해 주세요.</p>' + pin('임시 로그인 암호', 'old') + pin('새 로그인 암호'),
  }[screen]
  return (
    '<section class="sheet"><div class="row">' +
    round(screen === 'change' ? 'logout' : 'back', 'back', '뒤로') +
    tag() +
    '</div>' +
    solo({ id: 'bunny', register: 'wink', login: 'letter', admin: 'hero', change: 'snow' }[screen]) +
    '<form data-kind="' +
    screen +
    '"><h1 class="center">' +
    heading +
    '</h1>' +
    body +
    submit({ id: '다음', register: '가입하고 시작하기', change: '변경하기' }[screen] || '로그인') +
    '</form></section>'
  )
}
function header(admin = false) {
  return (
    '<header class="bar"><h1>' +
    esc(event.name) +
    '</h1><div class="wrap">' +
    round('refresh', 'refresh', '새로고침') +
    (admin
      ? btn('settings', '행사 설정', 'compact yellow') + btn('logout', '로그아웃', 'compact')
      : btn('account', puppy, 'round profile', 'aria-label="내 계정"')) +
    '</div></header>' +
    steps()
  )
}
const youtube = (id) => 'https://www.youtube.com/watch?v=' + id
function song(s, showSelection = true) {
  if (!s) return '<p class="sub">추천 미등록</p>'
  return (
    '<div class="song"><h3>' +
    esc(s.title) +
    '</h3><b>' +
    esc(s.artist) +
    '</b>' +
    (s.reason ? '<p>' + esc(s.reason) + '</p>' : '') +
    (s.video
      ? '<div class="wrap">' +
        btn('play:' + s.video, icon('play') + '재생', 'compact') +
        '<a href="' +
        youtube(s.video) +
        '" target="_blank" rel="noopener noreferrer">YouTube에서 열기 ↗</a></div>'
      : '') +
    (showSelection && s.selected ? '<div>' + chip('연주곡 선택', true) + '</div>' : '') +
    '</div>'
  )
}
const waiting = (heading, message, art = band) =>
  '<section class="card stack center">' + art + '<h2>' + heading + '</h2><p>' + message + '</p></section>'
function targets() {
  if (!event.stage)
    return (
      waiting(
        '친구들을 기다리고 있어요',
        session.list.length +
          '명 참여 중 · 5명부터 시작할 수 있어요.\n추천곡이 마감되면 내 마니또 두 명이 골라 준 곡을 볼 수 있어요.',
      ) + btn('refresh', icon('refresh') + '새로고침', 'yellow')
    )
  return (
    '<div class="row"><h2>나의 마니또 대상</h2>' +
    chip(session.sent.filter((x) => x.song).length + ' / 2 완료', true) +
    '</div>' +
    (event.stage === 1
      ? '<p class="sub">마니또 공개 후 추천 이유는 참여자 모두에게 보이고, 영상 링크는 곡을 받은 멤버가 볼 수 있어요.</p>'
      : '') +
    (event.stage === 2 ? btn('tab:1', icon('music') + '내가 받은 곡 보기', 'yellow') : '') +
    session.sent
      .map(
        ({ id, target, song: s }, i) =>
          '<section class="card stack" style="--i:' +
          i +
          '"><div class="row"><h2>' +
          withFriend(i ? 'dragon' : 'lamb', esc(target)) +
          '</h2>' +
          chip(s ? '등록 완료' : '미등록', !!s) +
          '</div>' +
          (event.stage !== 1
            ? song(s)
            : '<form data-kind="save" data-id="' +
              id +
              '">' +
              field('곡명 *', 'title', 'text', 'required maxlength="100"', s?.title) +
              field('가수 *', 'artist', 'text', 'required maxlength="100"', s?.artist) +
              field(
                'YouTube 링크',
                'url',
                'url',
                'maxlength="500" placeholder="https://youtu.be/…"',
                s?.video ? youtube(s.video) : '',
              ) +
              area('추천 이유', 'reason', s?.reason, '예) 이 곡의 기타 솔로가 잘 어울릴 것 같아요!') +
              submit(s ? '수정 저장' : '추천곡 저장') +
              (s ? btn('delete:' + id, '추천 삭제', 'simple') : '') +
              '</form>') +
          '</section>',
      )
      .join('')
  )
}
function received() {
  if (event.stage < 2 || !session.received.length)
    return waiting('아직 비밀이에요', '추천곡이 마감되면\n여기서 내게 온 곡을 확인할 수 있어요.', nap)
  const songs = session.received.filter((x) => x.song),
    editable = event.stage === 3
  const saved = songs.filter((r) => r.song.selected)
  const checked = pendingSong || (saved.length === 1 ? saved[0].song.id : '')
  const same = songs.length === 2 && ['title', 'artist'].every((k) => songs[0].song[k] === songs[1].song[k])
  return (
    (editable ? '<form data-kind="select">' : '<div class="stack">') +
    '<h2>받은 추천곡</h2>' +
    (event.stage === 2 ? '<p class="sub">곡 공개 단계가 시작되면 연주곡을 선택할 수 있어요.</p>' : '') +
    (editable && songs.length ? '<p class="sub">연주할 곡을 한 곡 골라 저장해 주세요.</p>' : '') +
    (same ? '<p>두 마니또가 같은 곡을 추천했어요.</p>' : '') +
    session.received
      .map(
        ({ slot, giver, song: s }, i) =>
          '<section class="card stack" style="--i:' +
          i +
          '"><h3>' +
          withFriend(i ? 'keys' : 'singer', '마니또 ' + slot + (giver ? ' · ' + esc(giver) : '')) +
          '</h3>' +
          song(s, !editable) +
          (s && editable
            ? '<label class="pick"><input type="radio" name="ids" required aria-label="' +
              esc(s.title + ' · 마니또 ' + slot + ' 추천곡 선택') +
              '" value="' +
              s.id +
              '" ' +
              (s.id === checked ? 'checked' : '') +
              '>연주곡으로 선택</label>'
            : '') +
          '</section>',
      )
      .join('') +
    (!songs.length
      ? '<p>추천이 등록되지 않아 선택할 곡이 없어요.</p>'
      : editable
        ? submit('연주곡 선택 저장')
        : event.stage === 4 ? '<p>연주곡 선택이 마감됐어요.</p>' : '') +
    (editable ? '</form>' : '</div>')
  )
}
function roster() {
  const heading =
    '<div class="roster-title"><h2>참여 현황 · ' +
    session.list.length +
    '명</h2>' + band + '</div>'
  if (!session.list.some((p) => p.received))
    return heading + '<div class="card stack">' +
      session.list.map((p) => '<div class="row"><b>' + esc(p.login) + '</b></div>').join('') + '</div>'
  return (
    heading +
    (event.stage === 3 ? '<p class="sub">참여자별 추천곡과 선택 결과를 볼 수 있어요. 마니또의 정체는 아직 비밀이에요.</p>' : '') +
    session.list.filter((p) => p.received).map((p) => {
      const count = p.received.filter((r) => r.song?.selected).length
      return '<section class="card stack"><div class="row"><h3>' + esc(p.login) + '</h3>' +
        chip(count ? '선택 ' + count + '곡' : '미선택', count) + '</div>' +
        p.received.map(({ slot, giver, song: s }) =>
          '<div><p class="sub">마니또 ' + slot + (giver ? ' · ' + esc(giver) : '') + '</p>' + song(s) + '</div>',
        ).join('') + '</section>'
    }).join('')
  )
}
function participant() {
  return (
    header() +
    '<div class="stack">' +
    [targets, received, roster][tab]() +
    '</div><nav class="tabs">' +
    ['내 대상', '받은 곡', '참여 현황']
      .map((t, i) =>
        btn('tab:' + i, icon(['mail', 'music', 'people'][i]) + t, '', 'aria-current="' + (tab === i) + '"'),
      )
      .join('') +
    '</nav>'
  )
}
function stats() {
  const { list, total } = session,
    n = list.length,
    missing = list.filter((p) => !p.sent.length || p.sent.some((r) => !r.song)),
    unpicked = list.filter((p) => !p.received.some((r) => r.song?.selected))
  return { n, total, missing, unpicked, left: 2 * n - total }
}
function admin() {
  const { n, total, missing, unpicked } = stats(),
    st = event.stage
  const kpi = (name, value) => '<div>' + name + '<strong>' + value + '</strong></div>'
  return (
    header(true) +
    '<div class="stack"><section class="card stack"><div class="row dashboard-heading"><h2>' +
    withFriend('hero', '관리자 현황판') + '</h2>' +
    tag() +
    '</div><div class="kpis">' +
    kpi('참여자', n + '명') +
    kpi('추천곡 등록', total + ' / ' + 2 * n) +
    kpi('추천 완료율', (n ? Math.round((total / (n * 2)) * 100) : 0) + '%') +
    kpi('추천 완료 · 미완료', n - missing.length + '명 · ' + missing.length + '명') +
    kpi('선택 완료 · 미완료', n - unpicked.length + '명 · ' + unpicked.length + '명') +
    '</div><div class="row">' +
    (st < 4
      ? btn('advance', next[st], 'primary', !st && n < 5 ? 'disabled' : '')
      : '<h3>게임이 끝났어요!</h3>') +
    btn('images', icon('image') + '공유 이미지', 'yellow', st < 3 ? 'disabled' : '') +
    '</div>' +
    (!st && n < 5 ? '<p>' + (5 - n) + '명이 더 모이면 시작할 수 있어요.</p>' : '') +
    (st < 3 ? '<p class="sub">곡 공개 후 공유 이미지를 저장할 수 있어요.</p>' : '') +
    '</section><h2>' + withFriend('drums', '참여자 명단 · ' +
    n +
    '명') + '</h2>' +
    (n
      ? session.list
          .map((p, i) => {
            const chosen = p.received.filter((r) => r.song?.selected).map((r) => esc(r.song.title))
            return (
              '<details class="card" style="--i:' +
              Math.min(i + 1, 6) +
              '"><summary><span>' +
              esc(p.login) +
              '</span>' +
              (st
                ? p.sent
                    .map(
                      (r, j) =>
                        '<span class="desktop"><small>대상 ' +
                        (j + 1) +
                        ' · ' +
                        esc(r.target) +
                        '</small><br>' +
                        esc(r.song?.title || '미등록') +
                        '</span>',
                    )
                    .join('') +
                  '<span class="desktop">' +
                  (chosen.join(', ') || '미선택') +
                  '</span>' +
                  chip(
                    '추천 ' + p.sent.filter((r) => r.song).length + '/2',
                    p.sent.every((r) => r.song),
                  ) +
                  chip(chosen.length ? '선택 완료' : '미선택', chosen.length)
                : chip('참여 중', true)) +
              '</summary><div class="details stack">' +
              p.sent
                .map((r) => '<div><b>보낸 곡 → ' + esc(r.target) + '</b>' + song(r.song) + '</div>')
                .join('') +
              p.received
                .map((r) => '<div><b>받은 곡 ← ' + esc(r.giver) + '</b>' + song(r.song) + '</div>')
                .join('') +
              '<div class="wrap">' +
              btn('resetPin:' + p.id, '로그인 암호 초기화', 'compact') +
              (!st ? btn('remove:' + p.id, '참여자 삭제', 'compact danger') : '') +
              '</div></div></details>'
            )
          })
          .join('')
      : waiting('아직 참여자가 없어요', '행사 링크를 친구들에게 알려 주세요.')) +
    '</div>'
  )
}
function render() {
  app.className =
    screen === 'home' ? (session.role === 'admin' ? 'admin' : 'game') : screen === 'start' ? '' : 'auth'
  app.innerHTML =
    screen === 'start'
      ? landing()
      : screen === 'home'
        ? session.role === 'admin'
          ? admin()
          : participant()
        : auth()
  if (event.stage !== 1) drafts.clear()
  if (event.stage !== 3) pendingSong = ''
  for (const form of app.querySelectorAll('form[data-kind="save"]')) {
    const draft = drafts.get(form.dataset.id)
    if (draft) for (const [key, value] of Object.entries(draft)) form.elements.namedItem(key).value = value
  }
}
function navigate(s) {
  dialog.close()
  screen = s
  render()
  window.scrollTo(0, 0)
  if (s === 'admin') $('#admin-password').focus()
  else app.focus({ preventScroll: true })
}
async function api(action, data = {}) {
  const endpoint = $('meta[name="game-api"]')?.content || '/api'
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ action, data }),
  })
  if (!r.ok) throw Error()
  const result = await r.json()
  if (result.error) throw Object.assign(Error(result.message), { code: result.error })
  return result.data
}
function tabSession(value) {
  try {
    if (value === undefined) return sessionStorage.getItem(sessionKey) || ''
    if (value) sessionStorage.setItem(sessionKey, value)
    else sessionStorage.removeItem(sessionKey)
  } catch {
    return ''
  }
}
async function resume() {
  token = tabSession()
  if (token) {
    app.innerHTML = ''
    try {
      await update('home')
      return
    } catch (e) {
      if (!['UNAUTHENTICATED', 'FORBIDDEN'].includes(e.code)) throw e
    }
  }
  await start()
}
async function start() {
  drafts.clear()
  pendingSong = ''
  tabSession('')
  token = ''
  session = null
  login = ''
  tab = 0
  app.innerHTML = ''
  dialog.close()
  if ($('meta[name="game-api"]')?.content === '') {
    event = {
      name: '찐빵 마니또',
      notice: '서버 연결이 완료되면 이 주소에서 참여할 수 있어요.',
      pending: true,
      participantsOnly: true,
    }
  } else {
    event = await api('public')
  }
  navigate('start')
}
async function update(action, data = {}, msg = '') {
  const result = await api(action, data)
  if (action === 'save' || action === 'delete') drafts.delete(data.id)
  if (action === 'select') pendingSong = ''
  if (result.exit || action === 'logout') await start()
  else {
    if (result.token) {
      token = result.token
      tabSession(result.role === 'admin' ? '' : token)
    }
    session = result
    event = result.event
    dialog.close()
    const target = result.role === 'change' ? 'change' : 'home'
    if (target === screen) render()
    else navigate(target)
  }
  if (msg) toast(msg)
}

async function syncStage() {
  if (syncingStage || busy || dialog.open || document.hidden || session?.role !== 'user' || event.stage === 4)
    return
  syncingStage = true
  const activeToken = token
  try {
    const latest = await api('stage')
    if (activeToken === token && !busy && !dialog.open && latest.stage !== event.stage)
      await guard(() => update('home', {}, '게임 단계가 바뀌었어요.'))
  } catch {
    // A background connection failure can be retried on the next check.
  } finally {
    syncingStage = false
  }
}

function settings() {
  modal(
    '행사 설정',
    '<form data-kind="settings">' +
      field('행사명', 'name', 'text', 'required maxlength="60"', event.name) +
      field('행사 날짜', 'date', 'date', '', event.date) +
      area('안내문', 'notice', event.notice) +
      submit('설정 저장') +
      '</form><div class="line"></div>' +
      btn('reset', '기록 보관 후 새 게임', 'danger'),
  )
}
// Some mobile browsers expose randomUUID only on secure origins.
function operationId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (byte, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + byte.toString(16).padStart(2, '0'),
  ).join('')
}
async function advance() {
  const st = event.stage
  await update('home')
  if (st !== event.stage || st === 4) return toast('게임 단계가 바뀌었어요.')
  const { n, missing, unpicked, left } = stats()
  if (st === 0 && n < 5) return toast('다섯 명부터 시작할 수 있어요.')
  const names = (list) => list.map((p) => esc(p.login)).join(', ')
  const msg = [
    n + '명의 마니또를 배정해요. 시작하면 가입, 탈퇴, 삭제 및 재배정이 불가능해요.',
    '미등록 ' +
      left +
      '건 · 미완료 ' +
      missing.length +
      '명\n' +
      names(missing) +
      '\n마감하면 참여자는 받은 곡을 확인할 수 있어요. 등록한 추천곡은 수정할 수 없어요.',
    '모두가 참여자별 추천곡과 선택 결과를 볼 수 있어요. 추천자의 정체는 아직 비밀이에요.',
    '미등록 ' +
      left +
      '건 · 미선택 ' +
      unpicked.length +
      '명\n' +
      names(unpicked) +
      '\n마니또의 정체와 배정 관계를 공개하고 연주곡 선택을 확정해요.',
  ]
  confirmBox(next[st], msg[st] + '\n되돌릴 수 없어요.', 'advanceNow:' + operationId(), next[st])
}
async function preview(type) {
  const data = await api('image', { type })
  picture = await makeImage(data)
  const share = navigator.canShare?.({ files: [picture] })
  modal(
    '이미지 미리보기',
    '<div class="wrap">' + btn('download', 'PNG 저장', 'yellow') +
      (share ? btn('share', '공유하기', 'mint') : '') + '</div>' +
      '<div id="preview"><img alt="' + esc(imageTitles[type]) + '"></div>' +
      btn('images', '종류 다시 선택', 'simple'),
  )
  $('#preview img').src = URL.createObjectURL(picture)
  dialog.scrollTop = 0
}
dialog.addEventListener('close', () => {
  const img = $('#preview img')
  if (img) URL.revokeObjectURL(img.src)
})
async function click(el) {
  const [a, id] = el.dataset.action.split(':')
  const person = () => session.list.find((p) => p.id === id)
  switch (a) {
    case 'cancel':
      return dialog.close()
    case 'help':
      return help()
    case 'id':
    case 'admin':
      return navigate(a)
    case 'togglePassword': {
      const input = $('#admin-password')
      const show = input.type === 'password'
      const label = show ? '숨기기' : '보기'
      input.type = show ? 'text' : 'password'
      el.innerHTML = icon(show ? 'eyeOff' : 'eye') + label
      el.setAttribute('aria-label', '비밀번호 ' + label)
      return
    }
    case 'back':
      return navigate(['register', 'login'].includes(screen) ? 'id' : 'start')
    case 'retry':
      return resume()
    case 'refresh':
      return update('home', {}, '최신 상태로 불러왔어요.')
    case 'tab':
      tab = Number(id)
      await update('home')
      window.scrollTo(0, 0)
      return
    case 'logout':
      return update(a)
    case 'account':
      return modal(
        '내 계정',
        '<div class="solo">' + puppy + '</div><p class="center">' +
          esc(session.me.login) +
          '</p>' +
          btn('change', '로그인 암호 변경') +
          btn('logout', '로그아웃', 'yellow') +
          (!event.stage ? btn('withdraw', '탈퇴하기', 'simple') : ''),
      )
    case 'change':
      return modal(
        '로그인 암호 변경',
        '<form data-kind="change">' + pin('현재 로그인 암호', 'old') + pin('새 로그인 암호') + submit('변경하기') + '</form>',
      )
    case 'withdraw':
      return confirmBox(
        '탈퇴할까요?',
        '참여자 명단에서 사라지고 이 계정으로 로그인할 수 없어요.',
        'withdrawNow',
        '탈퇴하기',
        'danger',
      )
    case 'withdrawNow':
      return update('withdraw')
    case 'delete':
      return confirmBox(
        '추천곡을 삭제할까요?',
        '마감 전까지 다시 등록할 수 있어요.',
        'deleteNow:' + id,
        '추천 삭제',
        'danger',
      )
    case 'deleteNow':
      return update('delete', { id }, '삭제했어요.')
    case 'play': {
      const frame = document.createElement('iframe')
      frame.title = 'YouTube 영상'
      frame.allow = 'autoplay; encrypted-media; picture-in-picture'
      frame.allowFullscreen = true
      frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1'
      el.replaceWith(frame)
      return
    }
    case 'settings':
      return settings()
    case 'remove':
      return confirmBox(
        '참여자 삭제',
        esc(person().login) + ' 님을 명단에서 삭제할까요?',
        'removeNow:' + id,
        '삭제하기',
        'danger',
      )
    case 'removeNow':
      return update('remove', { id }, '삭제했어요.')
    case 'resetPin':
      return modal(
        '임시 로그인 암호 발급',
        '<p>' +
          esc(person().login) +
          ' 님의 기존 로그인이 해제돼요. 임시 로그인 암호를 직접 전달해 주세요.</p><form data-kind="resetPin" data-id="' +
          id +
          '">' +
          pin('임시 로그인 암호') +
          submit('로그인 암호 초기화') +
          '</form>',
      )
    case 'advance':
      return advance()
    case 'advanceNow':
      return update('advance', { operation: id, stage: event.stage, revision: session.revision }, '게임 단계가 바뀌었어요.')
    case 'reset':
      return modal(
        '새 게임을 시작할까요?',
        '<p>' +
          esc(event.name) +
          ' · ' +
          session.list.length +
          '명 · ' +
          stages[event.stage] +
          '\n기존 기록을 따로 보관하고 모든 계정을 초기화합니다. 되돌릴 수 없어요.</p><form data-kind="reset" data-id="' +
          operationId() +
          '">' +
          field('‘초기화’를 입력해 주세요.', 'confirm', 'text', 'required autocomplete="off"') +
          submit('보관 후 초기화', 'danger') +
          '</form>',
      )
    case 'images': {
      const finalized = event.stage === 4
      const hasPerformances = session.list.some((p) => p.received.some((r) => r.song?.selected))
      return modal(
        '공유 이미지',
        band + (finalized
          ? btn('image:performances', imageTitles.performances, 'mint', hasPerformances ? '' : 'disabled') +
            (!hasPerformances ? '<p class="sub">확정된 연주곡이 없어요.</p>' : '')
          : btn('image:recommendations', imageTitles.recommendations, 'yellow') +
            '<p class="sub">참여자마다 추천곡 두 자리를 익명으로 표시해요.</p>') +
          btn('image:assignments', '마니또 배정 관계 · 대상별', 'primary', finalized ? '' : 'disabled'),
      )
    }
    case 'image':
      return preview(id)
    case 'download': {
      const link = document.createElement('a')
      link.download = picture.name
      link.href = $('#preview img').src
      link.click()
      return
    }
    case 'share':
      return navigator.share({ files: [picture] })
  }
}
async function submitForm(form) {
  const f = new FormData(form),
    data = Object.fromEntries(f),
    kind = form.dataset.kind
  if (kind === 'id') {
    login = data.login.trim()
    const result = await api('check', { login })
    if (!result.exists && !result.open)
      return modal('모집이 끝났어요', '기존 아이디로만 참여할 수 있어요.' + btn('cancel', '확인'))
    return navigate(result.exists ? 'login' : 'register')
  }
  if (kind === 'reset')
    return update(
      'reset',
      { ...data, operation: form.dataset.id, stage: event.stage },
      '기록을 보관하고 초기화했어요.',
    )
  if (kind === 'select') data.ids = f.getAll('ids')
  if (form.dataset.id) data.id = form.dataset.id
  if (['login', 'register'].includes(kind)) data.login = login
  await update(
    kind,
    data,
    {
      settings: '설정을 저장했어요.',
      save: '추천곡을 저장했어요.',
      change: '로그인 암호를 변경했어요.',
      select: '연주곡을 저장했어요.',
      resetPin: '임시 로그인 암호를 발급했어요.',
    }[kind],
  )
}
async function guard(fn, form) {
  if (busy) return
  busy = true
  document.body.classList.add('busy')
  const button = form?.querySelector('button:not([type])')
  if (button) button.disabled = true
  try {
    await fn()
  } catch (e) {
    if (e.name === 'AbortError') return
    const message = e.code ? e.message : '연결을 확인하고 다시 시도해 주세요.'
    if (e.code === 'UNAUTHENTICATED') {
      await start()
      toast(message)
    } else if (e.code === 'INVALID_STAGE') {
      if (token) await update('home')
      else await start()
      toast(message)
    } else if (e.code === 'STALE_ADVANCE') {
      await advance()
      toast(message)
    } else if (!app.innerHTML)
      app.innerHTML =
        '<div class="card stack"><p>' + esc(message) + '</p>' + btn('retry', '다시 시도') + '</div>'
    else {
      const error = form?.querySelector('.error') || (dialog.open && dialog.querySelector('.error'))
      if (error) {
        error.textContent = message
        error.scrollIntoView({ block: 'nearest' })
      } else toast(message)
    }
  } finally {
    if (button) button.disabled = false
    busy = false
    document.body.classList.remove('busy')
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]')
  if (el) guard(() => click(el))
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  guard(() => submitForm(e.target), e.target)
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) guard(token ? () => update('home') : resume)
})
document.addEventListener('visibilitychange', syncStage)
setInterval(syncStage, 5000)
guard(resume)
