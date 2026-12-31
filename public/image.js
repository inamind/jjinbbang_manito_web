export async function makeImage({ event, type, rows }) {
  const titles = {
    recommendations: '전체 추천곡',
    performances: '최종 연주곡',
    assignments: '마니또 배정 관계',
  }
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d')
  const ink = '#31211f'
  let y = 0
  const draw = []
  function box(x, top, w, h, bg, outline = true) {
    ctx.beginPath()
    ctx.roundRect(x, top, w, h, 32)
    ctx.fillStyle = bg
    ctx.fill()
    if (outline) {
      ctx.lineWidth = 5
      ctx.strokeStyle = ink
      ctx.stroke()
    }
  }
  async function text(str, size, x = 80, color = ink, heading = false) {
    const font = (heading ? '400 ' : '600 ') + size + 'px ' + (heading ? 'Jua' : '"Noto Sans KR Variable"')
    await document.fonts.load(font, str)
    ctx.font = font
    let line = ''
    function push() {
      const top = y,
        value = line
      draw.push(() => {
        ctx.font = font
        ctx.fillStyle = color
        ctx.fillText(value, x, top + size)
      })
      y += Math.ceil(size * 1.48)
      line = ''
    }
    for (const c of str) {
      if (c === '\n') {
        push()
        continue
      }
      if (ctx.measureText(line + c).width > 1080 - 2 * x) push()
      line += c
    }
    push()
  }
  y = 55
  await text(event.name, 62, 65, ink, true)
  await text(titles[type] + (event.date ? '  ·  ' + event.date : ''), 40, 65, '#822f44', true)
  if (type === 'assignments') await text('곡을 받는 사람별로 추천해 준 마니또를 정리했어요.', 29, 65, '#73534a')
  y += 34
  for (const row of rows) {
    const start = y
    let height
    draw.push(() => {
      box(53, start + 8, 984, height, ink)
      box(45, start, 984, height, '#fffaf0')
    })
    y += 28
    if (type === 'assignments') await text('마니또 대상', 31, 84, '#932f49', true)
    await text(row.login, 46, 84, ink, true)
    if (type === 'assignments') {
      y += 12
      const panelTop = y
      let panelHeight
      draw.push(() => box(78, panelTop, 918, panelHeight, '#dcf1e7', false))
      y += 17
      await text('이 대상에게 곡을 추천한 사람', 29, 104, '#34584b')
      y += 4
      // Keep exports usable while a previously deployed server is still handling requests.
      const recommenders = row.recommenders ??
        rows.filter((giver) => giver.targets?.includes(row.login)).map((giver) => ({ login: giver.login }))
      for (const { slot, login } of recommenders) {
        const label = slot ? '마니또 ' + slot : '마니또'
        await text(label + '  ·  ' + login, 38, 104, ink, true)
      }
      y += 17
      panelHeight = y - panelTop
    } else if (!row.received.length) {
      await text('미선택', 36)
    }
    for (const r of row.received || []) {
      y += 14
      const s = r.song
      await text(
        (r.giver || '마니또 ' + r.slot) + (s?.selected ? '   ♥ 연주곡' : '') + (!s ? '   · 미등록' : ''),
        33,
        84,
        '#932f49',
      )
      if (!s) continue
      await text(s.title + '  —  ' + s.artist, 38, 84)
      if (s.reason) await text(s.reason, 30, 84, '#73534a')
    }
    y += 32
    height = y - start
    y += 34
  }
  const fail = () =>
    Object.assign(Error('이미지가 너무 길어 저장할 수 없어요. PC에서 다시 시도해 주세요.'), { code: 'IMAGE' })
  if (y > 65500) throw fail()
  canvas.width = 1080
  canvas.height = y + 20
  ctx.fillStyle = '#ffdfd2'
  ctx.fillRect(0, 0, 1080, canvas.height)
  draw.forEach((fn) => fn())
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw fail()
  const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replaceAll('-', '')
  return new File([blob], 'manitto_' + type + '_' + date + '.png', { type: 'image/png' })
}
