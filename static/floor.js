const palettes = [
  ['#c3f974', '#f4ffbe', '#81c956', '#417765', '#263f3b'],
  ['#b49cff', '#f6deff', '#8972dc', '#574894', '#37314f'],
  ['#6ed7fc', '#d4fcff', '#379edf', '#315d94', '#1e384e'],
  ['#ffb45c', '#fff1ad', '#ec763d', '#9d4640', '#493031']
]

const ink = '#0c101c', steel = '#41495e', rim = '#737d94', paper = '#e7e7e6'

function painter(canvas, index, width, height) {
  const [base, light, mid, shade, dim] = palettes[index]
  canvas.width = width
  canvas.height = height
  canvas.style.imageRendering = 'pixelated'
  const ctx = canvas.getContext('2d')

  function rect(x, y, w, h, color) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }

  function bevel(x, y, w, h, color, cuts = [1]) {
    rect(x, y + cuts.length, w, h - 2 * cuts.length, color)
    cuts.forEach((cut, row) => {
      rect(x + cut, y + row, w - 2 * cut, 1, color)
      rect(x + cut, y + h - row - 1, w - 2 * cut, 1, color)
    })
  }

  function glow(x, y, radius, strength) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, base + strength)
    g.addColorStop(1, base + '00')
    rect(x - radius, y - radius, radius * 2, radius * 2, g)
  }

  function head(x, y, frame = 0, busy = false, paused = false, fold = 0) {
    ctx.save()
    ctx.translate(x, y)
    // Fold antennae and ears toward the shell at the top of the jump.
    ctx.save()
    ctx.translate(0, fold)
    if (index === 0) {
      // Two leaves on the aerial.
      rect(15, -4, 3, 7, shade)
      for (let i = 0; i < 4; i++) {
        rect(14 - i * 2, -3 - i, 3, 3, mid)
        rect(14 - i * 2, -4 - i, 3, 1, light)
        rect(17 + i * 2, -4 - i, 3, 3, shade)
        rect(17 + i * 2, -5 - i, 3, 2, base)
      }
      rect(13, -1, 7, 2, mid)
    }
    if (index === 1) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const x = 13 + side * (7 + (i >> 1))
          rect(x, 2 - i * 2, 7, 3, ink)
          rect(x + 1, 2 - i * 2, 5, 3, i === 5 ? light : base)
          if (i < 5) rect(x + 3, 2 - i * 2, 2, 3, '#f59ac6')
        }
      }
    }
    if (index === 2) {
      // Receiver and headband.
      rect(3, -4, 3, 10, steel)
      bevel(1, -7, 7, 5, ink)
      bevel(2, -7, 5, 4, base)
      rect(3, -6, 2, 1, paper)
      bevel(1, -3, 32, 21, ink, [9, 6, 4, 3, 2, 1])
      bevel(3, -2, 28, 20, mid, [7, 5, 3, 2, 1])
    }
    ctx.restore()
    const contour = index === 1 ? [10, 7, 5, 4, 3, 2, 1, 1] : [6, 4, 2, 2, 1, 1]
    bevel(-1, -1, 36, 25, ink, contour)
    bevel(0, 0, 34, 23, shade, contour)
    bevel(0, 0, 34, 21, mid, contour)
    bevel(2, 0, 32, 20, base, contour)
    bevel(6, 1, 22, 3, light, [3])
    rect(8, 1, 7, 1, '#fff')
    rect(4, 4, 3, 1, light)
    bevel(5, 5, 28, 16, light, [5, 3, 2, 1])
    bevel(5, 5, 28, 15, shade, [5, 3, 2, 1])
    bevel(6, 6, 26, 13, ink, [4, 2, 1])
    bevel(7, 7, 24, 11, '#151a28', [4, 2, 1])
    rect(10, 7, 9, 1, dim)
    rect(9, 8, 3, 1, dim)
    const closed = paused || frame % 39 === 28
    for (const x of [12, 23]) {
      const eye = busy ? x + 1 : x
      if (closed) {
        rect(x, 13, 4, 1, base)
      } else if ((index === 1 && !busy) || (index === 0 && frame % 47 > 40)) {
        rect(x, 11, 5, 2, base)
        rect(x + 1, 10, 3, 1, light)
        rect(x + 1, 12, 3, 1, ink)
      } else {
        glow(eye + 1, 12, 5, '50')
        bevel(eye, 9, 4, 6, base)
        rect(eye + 1, 10, 2, 3, light)
        rect(eye + 1, 10, 1, 1, '#fff')
      }
    }
    rect(10, 15, 3, 1, '#f08098')
    rect(26, 15, 3, 1, '#f08098')
    rect(18, 15, 3, 1, base)
    if (!busy && !paused) {
      rect(17, 14, 1, 1, base)
      rect(21, 14, 1, 1, base)
    }
    if (index === 3) {
      // Safety helmet with reinforced ribs.
      ctx.save()
      ctx.beginPath()
      ctx.rect(-2, -4, 39, 11)
      ctx.clip()
      bevel(-1, -4, 36, 19, ink, [9, 6, 4, 3, 2, 1])
      bevel(0, -3, 34, 17, mid, [8, 5, 3, 2, 1])
      bevel(3, -3, 31, 15, base, [7, 4, 3, 2, 1])
      rect(11, -3, 4, 7, mid)
      rect(12, -3, 2, 7, light)
      rect(24, -3, 2, 7, mid)
      rect(7, 0, 2, 3, light)
      rect(18, -2, 3, 6, shade)
      rect(16, 0, 7, 2, shade)
      bevel(-2, 3, 39, 4, ink)
      bevel(-1, 3, 37, 3, mid)
      rect(1, 3, 33, 1, light)
      ctx.restore()
    }
    if (index === 0 || index === 2) {
      const x = index === 0 ? -3 : -5
      bevel(x, 6, 10, 13, ink, [3, 1])
      bevel(x + 1, 7, 8, 11, steel, [2, 1])
      bevel(x + 1, 8, 6, 8, index === 0 ? mid : base, [2, 1])
      rect(x + 2, 10, 2, 4, light)
      if (index === 0) {
        rect(2, 16, 2, 5, steel)
        rect(3, 20, 8, 1, steel)
        bevel(9, 19, 5, 3, ink)
        rect(10, 20, 3, 1, light)
      } else {
        bevel(32, 7, 6, 12, ink, [2, 1])
        bevel(33, 8, 4, 9, mid)
        rect(35, 9, 1, 5, light)
      }
    }
    if (index === 1) {
      for (let x = 0; x < 4; x++) {
        rect(0, 5 + x, 5 - x, 2, '#ff99ba')
        rect(4 + x, 5 + x, 4 - x, 2, '#ff99ba')
      }
      rect(2, 5, 4, 4, '#ffda93')
      rect(3, 6, 2, 2, light)
    }
    ctx.restore()
  }

  return {ctx, rect, bevel, glow, head}
}

export function mountBuddy(canvas, index) {
  const [base, light, mid, shade, dim] = palettes[index]
  const {rect, bevel, head} = painter(canvas, index, 46, 46)
  // Jet boots, chest and outstretched arms, behind the visor.
  for (const x of [9, 26]) {
    bevel(x, 36, 11, 7, ink, [2, 1])
    bevel(x + 1, 37, 9, 5, shade)
    rect(x + 1, 38, 9, 3, mid)
    rect(x + 2, 38, 5, 2, base)
    rect(x + 3, 38, 3, 1, light)
    rect(x + 2, 43, 7, 1, mid)
    rect(x + 4, 43, 3, 2, light)
  }
  bevel(10, 27, 26, 14, ink, [4, 2, 1])
  bevel(12, 28, 22, 11, shade)
  bevel(13, 29, 20, 9, mid)
  bevel(17, 31, 12, 8, dim)
  rect(20, 34, 6, 2, base)
  rect(20, 34, 3, 1, light)
  for (const x of [1, 33]) {
    const y = x === 1 ? 28 : 27
    bevel(x, y, 12, 10, ink, [3, 1])
    bevel(x + 1, y + 1, 10, 8, mid, [2, 1])
    bevel(x + 2, y + 1, 8, 6, base)
    rect(x + 3, y + 2, 4, 1, light)
    rect(x + 6, y + 6, 1, 3, shade)
  }
  head(6, 9)
}

// One pixel-art jump. Negative heights tuck the head on takeoff and landing.
const jump = [0, -1, -2, 1, 4, 6, 7, 7, 6, 4, 1, -2, -1, 0, 1, 0, 0, 0, 0, 0]

export function mountFloor(canvas, index) {
  const [base, light, mid, shade, dim] = palettes[index]
  const {ctx, rect, bevel, glow, head} = painter(canvas, index, 154, 48)

  function sparkle(x, y, color) {
    rect(x, y - 2, 1, 5, color)
    rect(x - 2, y, 5, 1, color)
    rect(x, y, 1, 1, light)
  }

  function workshop(frame, busy) {
    rect(0, 0, 154, 48, '#17191e')
    for (const x of [7, 35, 78, 123, 148]) {
      rect(x, 0, 1, 39, '#10131a')
      rect(x + 1, 0, 1, 38, '#242830')
      rect(x + 3, 5, 1, 1, steel)
    }
    for (const x of [0, 125]) {
      rect(x, 3, 28, 2, '#252832')
      for (let i = 0; i < 6; i++) rect(x + i * 4, 8, 2, 4, '#2a2e38')
      rect(x, 14, 28, 1, '#0f131a')
      rect(x, 15, 28, 1, '#303440')
    }
    // Cable bundle and junction box.
    const bend = [10, 16, 8, 13][index]
    for (let x = 0; x < 30; x++) {
      const y = Math.round(bend + 6 - (x - 10) ** 2 / 16)
      rect(x + 8, y, 1, 3, '#0c1017')
      rect(x + 8, y, 1, 1, '#393d4a')
    }
    rect(0, 18, 13, 21, '#10131a')
    for (let i = 0; i < 3; i++) {
      rect(0, 19 + i * 6, 12, 5, '#262b36')
      rect(2, 21 + i * 6, 5, 1, steel)
      rect(9, 21 + i * 6, 1, 1, (frame >> 2) % 3 === i ? mid : shade)
    }
    rect(136, 27, 18, 12, '#222733')
    for (let x = 139; x < 154; x += 3) rect(x, 29, 1, 5, '#12161e')
    rect(141, 19, 13, 3, '#313744')
    rect(143, 20, 11, 1, busy ? base : shade)
    glow(66, 22, 55, busy ? '50' : '26')
    glow(107, 24, 38, busy ? '4a' : '20')
    rect(0, 38, 154, 10, '#10121c')
    rect(0, 38, 154, 5, '#353a49')
    rect(0, 38, 154, 1, '#4a5467')
    rect(0, 42, 154, 1, '#555c70')
    rect(40, 42, 85, 1, shade)
    for (let x = -3; x < 154; x += 32) {
      rect(x, 44, 30, 4, '#222635')
      rect(x + 2, 45, 1, 1, steel)
      rect(x + 23, 45, 5, 1, '#0f131c')
    }
    for (let i = 0; i < 6; i++) rect(76 + i * 3, 45, 2, 1, busy && i <= frame % 6 ? base : shade)
  }

  function monitor(x, y, w, h) {
    const stand = x + (w >> 1)
    rect(stand - 3, y + h - 1, 6, 40 - y - h, ink)
    rect(stand - 2, y + h, 4, 38 - y - h, steel)
    rect(stand - 9, 38, 18, 2, ink)
    rect(stand - 8, 38, 15, 1, rim)
    bevel(x, y, w, h, ink, [2, 1])
    bevel(x + 1, y + 1, w - 2, h - 3, steel)
    rect(x + 2, y + 1, w - 4, 1, rim)
    rect(x + 2, y + 3, w - 4, h - 6, ink)
    rect(x + 3, y + 4, w - 6, h - 8, dim)
    rect(x + w - 6, y + h - 3, 2, 1, base)
  }

  function display(frame, busy) {
    monitor(85, 9, 37, 26)
    const active = busy ? light : base
    if (index === 0) {
      // Three lanes on a planning board.
      for (let i = 0; i < 3; i++) {
        const x = 89 + i * 10
        rect(x, 14, 9, 2, [base, '#83c7eb', '#f6b970'][i])
        for (let j = 0; j < [2, 1, 2][i]; j++) {
          const y = 17 + j * 7
          rect(x, y, 9, 6, busy && (frame % 12 >> 2) === i ? light : '#93a9ae')
          rect(x + 1, y + 1, 6, 1, shade)
          rect(x + 1, y + 3, 4, 1, steel)
        }
      }
    } else if (index === 1) {
      // Pixel landscape in the editor.
      rect(89, 14, 22, 16, '#7668bb')
      rect(89, 20, 22, 6, '#dc94c9')
      bevel(101, 16, 6, 6, '#ffda93', [2, 1])
      for (let x = 0; x < 22; x++) {
        const h = Math.max(10 - Math.abs(6 - x), 7 - Math.abs(17 - x))
        rect(89 + x, 30 - h, 1, h, '#493775')
        rect(89 + x, 30 - (h >> 1), 1, h >> 1, dim)
      }
      const colors = ['#e58da5', '#ffda93', '#93ebdc', base]
      colors.forEach((c, i) => rect(113, 14 + 4 * i, 4, 3, c))
      const x = busy ? 96 + Math.round(Math.sin(frame / 4) * 6) : 96
      for (let i = 0; i < 4; i++) rect(x, 23 + i, i + 1, 1, paper)
    } else if (index === 2) {
      rect(88, 13, 6, 18, '#111d2c')
      for (let i = 0; i < 8; i++) {
        const x = 96 + (i % 3) * 2
        const y = 14 + i * 2
        rect(90, y, 2, 1, rim)
        rect(x, y, 4, 1, [active, '#f79eba', '#d9b5fc'][i % 3])
        rect(x + 5, y, i === 7 ? 3 + frame % 7 : 3 + i * 7 % 11, 1, i % 2 ? '#a8ddc6' : mid)
      }
      rect(119, 16, 1, 7, mid)
    } else {
      monitor(122, 16, 17, 19)
      for (let i = 0; i < 5; i++) rect(126 + i * 2, 30, 1, -(2 + (i * 7 + frame) % 9), mid)
      bevel(91, 14, 15, 16, shade, [5, 3, 2, 1, 1])
      for (let i = 0; i < 4; i++) rect(94 + i, 21 + i, 2, 2, light)
      for (let i = 0; i < 6; i++) rect(98 + i, 24 - i, 2, 2, light)
      for (let i = 0; i < 4; i++) {
        rect(108, 15 + i * 4, 2, 2, i <= frame % 5 ? active : shade)
        rect(111, 15 + i * 4, 6, 1, mid)
      }
    }
    if (busy) rect(88, 13 + frame % 18, 31, 2, base + '45')
  }

  function props(frame) {
    if (index === 0 || index === 2) {
      // The two little desktop planters.
      for (let i = 0; i < 7; i++) {
        const d = i - 3
        const h = index === 0 ? [5, 6, 4, 10, 5, 8, 6][i] : 9 - 2 * Math.abs(d)
        bevel(24 + 2 * d, 33 - h, 4, h + 1, ['#45795e', '#69ad6a', '#93db76'][i % 3])
        rect(25 + 2 * d, 33 - h, 2, 1, '#c1ec92')
      }
      if (index === 2) {
        bevel(23, 22, 5, 4, '#e37896')
        rect(24, 22, 2, 2, '#ffd9aa')
      }
      bevel(20, 32, 12, 8, ink)
      rect(21, 33, 10, 5, rim)
      rect(23, 34, 3, 4, paper)
      rect(20, 32, 12, 2, '#b2b7c9')
    } else {
      for (let i = 0; i < 3; i++) {
        const x = 16 + i % 2 * 2, y = 36 - i * 4
        rect(x, y, 17, 4, ink)
        rect(x + 1, y, 15, 3, [shade, rim, mid][i])
        rect(x + 5, y + 1, 9, 1, paper)
      }
      if (index === 3) {
        bevel(20, 21, 9, 7, ink)
        rect(21, 22, 7, 4, steel)
        rect(22, 23, 2, 2, base)
        rect(26, 23, 1, 2, light)
        rect(24, 18, 1, 3, rim)
        rect(23, 17, 3, 2, mid)
      }
    }
    if (index === 3) return
    const x = 129
    for (let i = 0; i < 6; i++) rect(x + 4 + Math.round(Math.cos((i + frame) / 2)), 28 - i, 2, 1, '#acbde544')
    bevel(x + 8, 32, 5, 6, rim)
    rect(x + 9, 33, 3, 3, ink)
    bevel(x, 30, 10, 10, ink)
    rect(x + 1, 31, 8, 7, mid)
    rect(x + 1, 32, 5, 6, base)
    rect(x + 2, 30, 6, 1, light)
    rect(x + 2, 32, 1, 3, light)
  }

  function robot(frame, busy, paused) {
    const hopping = busy && !motion.matches
    // 每个工位接单就起跳，短任务也能看到完整动作。
    const beat = step + 2
    const height = hopping ? jump[beat % jump.length] : 0
    const lift = Math.max(0, height)
    const direction = (Math.floor(beat / jump.length) + index) % 2 ? -1 : 1
    const shift = direction * Math.round(lift * 0.45)
    if (lift) {
      bevel(45 + lift, 38, 30 - lift * 2, 3, '#181c28')
      for (const x of [51, 62]) {
        rect(x + shift, 40 - lift, 5, 2, mid)
        rect(x + shift + 1, 40 - lift, 3, 3, light)
        if (lift > 4) rect(x + shift + 2, 44 - lift, 1, 1, base)
      }
    }
    ctx.save()
    ctx.translate(shift, -lift)
    bevel(42, 29, 32, 12, ink, [5, 3, 1])
    bevel(44, 30, 28, 10, shade, [4, 2])
    rect(49, 32, 18, 7, mid)
    rect(54, 33, 12, 6, dim)
    rect(57, 35, 6, 2, base)
    const bob = paused ? 1 : Math.round(Math.sin(frame / 4))
    const y = busy ? 13 - Math.min(0, height) : 11 + bob
    head(busy ? 43 : 41, y, motion.matches ? 0 : frame, busy, paused, Math.max(0, lift - 4))
    ctx.restore()
    // The keyboard stays on the bench while the hands carry their tools.
    bevel(49, 38, 36, 4, ink)
    for (let x = 51; x < 84; x += 3) {
      rect(x, 38, 2, 1, busy ? base : rim)
      rect(x - 1, 40, 2, 1, steel)
    }
    ctx.save()
    ctx.translate(shift, -lift)
    const stroke = busy ? Math.round(Math.sin(frame * 1.4) * 2) : 0
    if (index === 1) {
      for (let i = 0; i < 8; i++) {
        const x = 68 + Math.round(i * (1.65 + stroke / 8)), y = 38 - 2 * i
        rect(x, y, 4, 4, ink)
        rect(x + 1, y, 2, 3, i > 4 ? '#ff9dc0' : light)
      }
    }
    if (index === 3) {
      ctx.save()
      ctx.translate(80 + stroke, 26 - (stroke >> 1))
      const cuts = [5, 3, 2, 1, 1]
      for (let i = 0; i < 9; i++) rect(-10 + i, 10 - i, 4, 3, i > 4 ? rim : ink)
      bevel(-7, -7, 15, 15, ink, cuts)
      bevel(-6, -6, 13, 13, base, [4, 2, 1, 1])
      bevel(-5, -5, 11, 11, '#283c50', [3, 2, 1])
      rect(-2, -3, 4, 1, '#abe0ee')
      rect(-3, -2, 1, 3, paper)
      rect(2, 2, 2, 1, '#77b8db')
      ctx.restore()
    }
    for (const side of [-1, 1]) {
      const x = side === 1 ? 67 + (index === 3 ? stroke : 0) : 45
      const y = 33 + side * (stroke >> 1) - Number(side === 1 && index !== 2)
      bevel(x - 1, y, 12, 8, ink, [3, 1])
      bevel(x, y + 1, 10, 6, mid, [2, 1])
      bevel(x + 2, y + 1, 8, 5, base)
      rect(x + 3, y + 1, 4, 1, light)
      rect(x + 6, y + 4, 1, 2, shade)
    }
    ctx.restore()
  }

  let busy = false, paused = false, frame = index * 7, step = 0, timer
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  function draw() {
    clearTimeout(timer)
    workshop(frame, busy)
    display(frame, busy)
    props(frame)
    robot(frame, busy, paused)
    if (busy) {
      sparkle(34, 8 + frame % 4, base)
      sparkle(84, 8 - (frame >> 1) % 5, light)
      sparkle(126, 8 + frame % 6, base)
    } else if (!paused) {
      sparkle(80, 7, frame % 15 < 5 ? base : shade)
    }
    if (!paused && !motion.matches) {
      timer = setTimeout(() => {
        if (!canvas.isConnected) return
        if (busy) step++
        if (!busy || step % 2 === 0) frame++
        draw()
      }, busy ? 48 : 165)
    }
  }
  motion.addEventListener('change', draw)
  draw()
  return (working, stopped) => {
    const active = working && !stopped
    if (active === busy && stopped === paused) return
    step = 0
    busy = active
    paused = stopped
    draw()
  }
}
