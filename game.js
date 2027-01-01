import {
  randomUUID as uuid,
  randomInt,
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'

const hash = (x) => createHash('sha256').update(x).digest('hex')
const secret = () => randomBytes(32).toString('hex')
const equal = (x, y) => timingSafeEqual(Buffer.from(hash(x)), Buffer.from(hash(y)))
const validate = (ok, message = '입력 내용을 확인해 주세요.', code = 'INVALID_INPUT') => {
  if (!ok) throw Object.assign(new Error(message), { code, client: true })
}
const clean = (s, max, required = true) => {
  validate(typeof s === 'string' && s.trim().length <= max && (!required || s.trim()))
  return s.trim()
}
const normalize = (s) => s.normalize('NFKC').toLowerCase()
const checkId = (id) => {
  validate(
    typeof id === 'string' && /^[가-힣a-zA-Z0-9_-]{2,32}$/.test(id),
    '아이디는 한글, 영문, 숫자, 밑줄, 하이픈으로 2~32자까지 입력해 주세요.',
  )
  return normalize(id)
}
function verifyPin(pin, salt, pepper) {
  validate(typeof pin === 'string' && /^\d{4}$/.test(pin), '로그인 암호는 숫자 네 자리로 입력해 주세요.')
  return scryptSync(pin + pepper, salt, 32).toString('hex')
}
export function videoId(url) {
  if (!url) return ''
  let u
  try {
    u = new URL(url)
  } catch {}
  const bad = '올바른 YouTube 영상 링크를 입력해 주세요.'
  validate(u && ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password && !u.port, bad)
  let id
  if (u.hostname === 'youtu.be') id = u.pathname.slice(1)
  if (/^((www|m|music)\.)?youtube\.com$/.test(u.hostname))
    id =
      u.pathname === '/watch'
        ? u.searchParams.get('v')
        : u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)$/)?.[1]
  validate(/^[\w-]{11}$/.test(id || ''), bad)
  return id
}
function shuffle(ids) {
  const a = [...ids]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export function assign(ids) {
  validate(ids.length >= 5, '다섯 명부터 시작할 수 있어요.', 'NOT_ENOUGH_PARTICIPANTS')
  for (let n = 0; n < 1000; n++) {
    const a = shuffle(ids),
      b = shuffle(ids)
    if (ids.some((p, i) => p === a[i] || p === b[i] || a[i] === b[i])) continue
    const edges = ids.flatMap((from, i) => [a[i], b[i]].map((to) => ({ id: uuid(), from, to })))
    for (const id of ids) {
      const received = shuffle(edges.filter((e) => e.to === id))
      validate(
        received.length === 2 && new Set(edges.filter((e) => e.from === id).map((e) => e.to)).size === 2,
      )
      received.forEach((e, i) => (e.slot = i + 1))
    }
    return edges
  }
  throw new Error('Assignment failed')
}
const defaultNotice = '두 명의 마니또가 나에게 한 곡씩 추천해 줘요.\n그중 연주할 한 곡을 골라요!'
const previousNotices = new Set([
  '두 명의 마니또가 나에게 한 곡씩 추천해 줘요.\n그중 연주할 곡을 골라요!',
  '두 친구에게 한 곡씩 추천하고,\n추천받은 곡 중 내 연주곡을 골라요!',
  '두 친구에게 마음을 담아 곡을 추천하고,\n나만의 마니또가 고른 곡을 만나보세요!',
])

export function fresh(
  info = {
    name: '찐빵 마니또',
    date: '',
    notice: defaultNotice,
  },
) {
  return {
    game: { ...info, id: uuid(), stage: 0, created: new Date().toISOString() },
    people: [],
    edges: [],
    songs: [],
    picks: [],
    audit: [],
  }
}
function profile(p) {
  return { id: p.id, login: p.login }
}
export function archive(db) {
  return { ...db, people: db.people.map(profile) }
}
function views(db) {
  const { game: g, people, edges, songs, picks } = db
  const reveal = g.stage === 4
  const event = {
    name: g.name,
    date: g.date,
    notice: previousNotices.has(g.notice) ? defaultNotice : g.notice,
    stage: g.stage,
  }
  const loginOf = (id) => people.find((p) => p.id === id).login
  const song = (e) => songs.find((s) => s.edge === e.id)
  const outgoing = (id) => edges.filter((e) => e.from === id)
  const incoming = (id) => edges.filter((e) => e.to === id).sort((a, b) => a.slot - b.slot)
  function received(id, showRecommender, includeSongId = false) {
    return incoming(id).map((e) => {
      const s = song(e)
      return {
        slot: e.slot,
        ...(showRecommender && { giver: loginOf(e.from) }),
        song: s && {
          title: s.title,
          artist: s.artist,
          ...(includeSongId && { id: s.id }),
          ...(showRecommender && { reason: s.reason, ...(includeSongId && { video: s.video }) }),
          selected: picks.some((x) => x.song === s.id),
        },
      }
    })
  }
  const sent = (id) => outgoing(id).map((e) => ({ id: e.id, target: loginOf(e.to), song: song(e) }))
  const list = people.map((p) => ({
    login: p.login,
    ...(g.stage >= 3 && { received: received(p.id, reveal) }),
  }))
  return {
    event,
    participant: (p) => ({
      event,
      role: 'user',
      me: { login: p.login },
      list,
      sent: sent(p.id),
      received: g.stage >= 2 ? received(p.id, reveal, g.stage >= 3) : [],
    }),
    admin: () => ({
      event,
      role: 'admin',
      revision: db.audit.length,
      total: songs.length,
      list: people.map((p) => ({ ...profile(p), sent: sent(p.id), received: received(p.id, true, true) })),
    }),
    image: (type) => {
      validate(['recommendations', 'performances', 'assignments'].includes(type))
      const imageStage = type === 'recommendations' ? 3 : 4
      validate(g.stage === imageStage, '현재 단계에서 저장할 수 없는 이미지예요.', 'INVALID_STAGE')
      if (type === 'assignments')
        return {
          event,
          type,
          rows: people.map(({ id, login }) => ({
            login,
            targets: outgoing(id).map((e) => loginOf(e.to)),
            recommenders: incoming(id).map((e) => ({ slot: e.slot, login: loginOf(e.from) })),
          })),
        }
      const rows = people.map(({ id, login }) => ({
        login,
        received: received(id, false).filter((r) => type === 'recommendations' || r.song?.selected),
      }))
      const included = type === 'performances' ? rows.filter((row) => row.received.length) : rows
      validate(included.length, '확정된 연주곡이 없어요.')
      return { event, type, rows: included }
    },
  }
}

// Sessions and login throttles live only on the server. All writes are serialized here.
export function engine(store, { admin, pepper }) {
  const sessions = new Map(),
    limits = new Map()
  let tail = Promise.resolve()
  // Frequent stage checks share a short-lived snapshot instead of reading Sheets for each participant.
  let stageSnapshot
  function rememberStage(game) {
    stageSnapshot = { stage: game.stage, expires: Date.now() + 30000 }
  }
  function rate(key, max = 5) {
    const now = Date.now()
    for (const [k, v] of limits) if (v.until <= now) limits.delete(k)
    const count = limits.get(key) || { n: 0, until: now + 600000 }
    validate(count.n < max, '시도 횟수를 초과했어요. 잠시 후 다시 시도해 주세요.', 'RATE_LIMITED')
    if (++count.n === max) count.until = now + 600000
    limits.set(key, count)
  }
  function issue(game, p) {
    const token = secret(),
      now = Date.now()
    sessions.set(hash(token), { game: game.id, uid: p?.id, version: p?.version, created: now, last: now })
    return token
  }
  async function request(a, input, token, ip, participantsOnly) {
    const now = Date.now()
    for (const [k, v] of sessions)
      if (now - v.last >= 1800000 || now - v.created >= 7200000) sessions.delete(k)
    const key = hash(token || ''),
      session = sessions.get(key)
    if (participantsOnly) {
      validate(a !== 'admin' && (!session || session.uid), '참여자 전용 주소입니다.', 'FORBIDDEN')
    }
    if (a === 'stage') {
      if (!stageSnapshot || stageSnapshot.expires <= now) rememberStage((await store.read()).game)
      return { stage: stageSnapshot.stage }
    }
    if (['check', 'register', 'login', 'admin'].includes(a)) rate('source:' + ip, 240)
    const db = await store.read()
    const { game: g, people, edges, songs } = db
    rememberStage(g)
    const view = views(db)
    const stage = (n) => validate(g.stage === n, '게임 단계가 바뀌었어요.', 'INVALID_STAGE')
    const commit = async (actor, details = '') => {
      db.audit.push({ time: new Date().toISOString(), action: a, actor, details })
      await store.write(db)
      rememberStage(g)
    }
    const loginView = (p, token) => ({
      ...(p?.change
        ? { role: 'change', event: view.event }
        : p
          ? views(db).participant(p)
          : views(db).admin()),
      token,
    })
    if (a === 'public') return participantsOnly ? { ...view.event, participantsOnly: true } : view.event
    if (a === 'admin') {
      rate('admin')
      validate(
        typeof input.password === 'string' && equal(input.password, admin),
        '관리자 암호가 맞지 않아요.',
      )
      limits.delete('admin')
      return loginView(null, issue(g))
    }
    if (['check', 'register', 'login'].includes(a)) {
      const id = checkId(input.login),
        p = people.find((x) => normalize(x.login) === id)
      if (a === 'check') return { exists: !!p, open: g.stage === 0 }
      if (a === 'register') {
        stage(0)
        validate(!p, '이미 사용 중인 아이디예요.', 'DUPLICATE_ID')
        const salt = secret(),
          user = {
            id: uuid(),
            login: input.login,
            salt,
            verifier: verifyPin(input.pin, salt, pepper),
            version: 1,
            change: false,
          }
        people.push(user)
        await commit(user.id)
        return loginView(user, issue(g, user))
      }
      rate('user:' + id)
      validate(
        p && equal(p.verifier, verifyPin(input.pin, p.salt, pepper)),
        '아이디 또는 로그인 암호를 확인해 주세요.',
      )
      limits.delete('user:' + id)
      return loginView(p, issue(g, p))
    }
    const me = people.find((p) => p.id === session?.uid)
    validate(
      session?.game === g.id && (!session.uid || me?.version === session.version),
      '다시 로그인해 주세요.',
      'UNAUTHENTICATED',
    )
    session.last = now
    if (a === 'logout') {
      sessions.delete(key)
      return {}
    }
    const privileged = !session.uid
    const requireRole = (ok) => validate(ok, '허용되지 않은 요청이에요.', 'FORBIDDEN')
    if (a === 'home') return loginView(me, token)
    if (privileged) {
      if (a === 'image') return view.image(input.type)
      if (['advance', 'reset'].includes(a)) {
        validate(/^[\da-f-]{36}$/i.test(input.operation || ''))
        if (db.audit.some((x) => x.details === input.operation)) return view.admin()
        stage(input.stage)
        if (a === 'advance' && input.revision !== undefined)
          validate(input.revision === db.audit.length, '집계가 바뀌었어요. 최신 집계를 확인해 주세요.', 'STALE_ADVANCE')
      }
      switch (a) {
        case 'advance':
          validate(g.stage < 4)
          if (g.stage === 0) db.edges = assign(people.map((p) => p.id))
          g.stage++
          break
        case 'settings': {
          const date = clean(input.date, 10, false)
          validate(
            !date ||
              (/^\d{4}-\d\d-\d\d$/.test(date) &&
                Number.isFinite(Date.parse(date)) &&
                new Date(date).toISOString().startsWith(date)),
            '날짜를 확인해 주세요.',
          )
          Object.assign(g, { name: clean(input.name, 60), date, notice: clean(input.notice, 500, false) })
          break
        }
        case 'reset':
          validate(input.confirm === '초기화', '초기화를 정확히 입력해 주세요.')
          db.audit.push({
            time: new Date().toISOString(),
            actor: 'admin',
            action: a,
            details: input.operation,
          })
          await store.archive(archive(db))
          const newGame = fresh({ name: g.name, date: g.date, notice: g.notice })
          await store.write(newGame)
          rememberStage(newGame.game)
          sessions.clear()
          return { exit: true }
        case 'remove':
        case 'resetPin': {
          const p = people.find((x) => x.id === input.id)
          validate(p, '참여자를 찾지 못했어요.')
          if (a === 'remove') {
            stage(0)
            db.people = people.filter((x) => x !== p)
          } else {
            p.salt = secret()
            p.verifier = verifyPin(input.pin, p.salt, pepper)
            p.change = true
            p.version++
            limits.delete('user:' + normalize(p.login))
          }
          break
        }
        default:
          requireRole(false)
      }
      await commit(
        'admin',
        ['advance'].includes(a) ? input.operation : ['resetPin', 'remove'].includes(a) ? input.id : '',
      )
      return views(db).admin()
    }
    requireRole(!me.change || a === 'change')
    switch (a) {
      case 'change': {
        rate('user:' + normalize(me.login))
        validate(
          equal(me.verifier, verifyPin(input.old, me.salt, pepper)) && input.old !== input.pin,
          '현재 로그인 암호를 확인하고 다른 암호를 설정해 주세요.',
        )
        limits.delete('user:' + normalize(me.login))
        me.salt = secret()
        me.verifier = verifyPin(input.pin, me.salt, pepper)
        me.version++
        me.change = false
        await commit(me.id)
        sessions.delete(key)
        return loginView(me, issue(g, me))
      }
      case 'withdraw':
        stage(0)
        db.people = people.filter((x) => x !== me)
        await commit(me.id)
        sessions.delete(key)
        return { exit: true }
      case 'save':
      case 'delete': {
        stage(1)
        requireRole(edges.some((e) => e.id === input.id && e.from === me.id))
        const old = songs.find((s) => s.edge === input.id)
        db.songs = songs.filter((s) => s !== old)
        if (a === 'save')
          db.songs.push({
            id: old?.id || uuid(),
            edge: input.id,
            title: clean(input.title, 100),
            artist: clean(input.artist, 100),
            reason: clean(input.reason, 500, false),
            video: videoId(clean(input.url, 500, false)),
          })
        break
      }
      case 'select': {
        stage(3)
        const ids = input.ids
        validate(Array.isArray(ids) && ids.length === 1, '연주할 곡을 한 곡만 골라 주세요.')
        const [id] = ids
        requireRole(!!id && view.participant(me).received.some((r) => r.song?.id === id))
        db.picks = db.picks.filter((x) => x.person !== me.id).concat({ person: me.id, song: id })
        break
      }
      default:
        requireRole(false)
    }
    await commit(me.id)
    return views(db).participant(me)
  }
  return (action, input = {}, token = '', ip = 'local', participantsOnly = false) => {
    const result = tail.then(() => request(action, input, token, ip, participantsOnly))
    tail = result.catch(() => {})
    return result
  }
}
