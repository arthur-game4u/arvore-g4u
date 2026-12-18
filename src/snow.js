export function createSnow(canvas) {
  const ctx = canvas.getContext('2d')
  let width = 0
  let height = 0
  let flakes = []
  let raf = 0
  let time = 0

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const density = width < 900 ? 9500 : 7500
    const count = Math.floor((width * height) / density)
    const cap = width < 900 ? 140 : 220
    flakes = Array.from({ length: Math.min(cap, Math.max(60, count)) }, () => makeFlake())
  }

  function makeFlake() {
    const layer = Math.random()
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      layer,
      r: (0.5 + layer * 2.2) * (Math.random() * 0.9 + 0.55),
      vy: (0.25 + layer * 0.9) * (Math.random() * 0.5 + 0.75),
      vx: (Math.random() - 0.5) * 0.25,
      o: 0.2 + layer * 0.55,
      wobble: Math.random() * Math.PI * 2,
      kind: Math.random() > 0.88 ? 'star' : 'dot',
    }
  }

  function drawStarflake(x, y, r, alpha) {
    ctx.save()
    ctx.translate(x, y)
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`
    ctx.lineWidth = 0.8
    ctx.lineCap = 'round'
    for (let i = 0; i < 3; i++) {
      ctx.rotate(Math.PI / 3)
      ctx.beginPath()
      ctx.moveTo(0, -r * 1.6)
      ctx.lineTo(0, r * 1.6)
      ctx.stroke()
    }
    ctx.restore()
  }

  function tick() {
    time += 0.01
    ctx.clearRect(0, 0, width, height)
    for (const f of flakes) {
      f.wobble += 0.01 + f.layer * 0.008
      f.x += f.vx + Math.sin(f.wobble) * (0.1 + f.layer * 0.12)
      f.y += f.vy
      if (f.y > height + 12) {
        f.y = -12
        f.x = Math.random() * width
      }
      if (f.x < -12) f.x = width + 12
      if (f.x > width + 12) f.x = -12

      const twinkle = 0.75 + Math.sin(time * 2 + f.wobble) * 0.25
      const alpha = f.o * twinkle

      if (f.kind === 'star' && f.r > 1.8) {
        drawStarflake(f.x, f.y, f.r, alpha * 0.85)
      } else {
        ctx.beginPath()
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.8)
        g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`)
        g.addColorStop(1, `rgba(200, 220, 255, 0)`)
        ctx.fillStyle = g
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    raf = requestAnimationFrame(tick)
  }

  resize()
  window.addEventListener('resize', resize)
  tick()

  return {
    destroy() {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    },
  }
}