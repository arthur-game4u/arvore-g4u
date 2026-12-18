import { stores } from './data/stores.js'

const TAU = Math.PI * 2

export function createTree(canvas, { onSelect, onDeselect }) {
  const ctx = canvas.getContext('2d')
  let width = 0
  let height = 0
  let foliage = []
  let lights = []
  let bokeh = []
  let sparkles = []
  let time = 0
  let hoveredId = null
  let selectedId = null
  let pointer = { x: -9999, y: -9999, active: false }
  let raf = 0
  let layout = { ornaments: [] }

  const isMobile = () => width < 900
  const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches

  function treeMetrics() {
    const mobile = isMobile()
    const panelOpen = document.getElementById('app')?.classList.contains('panel-open')

    if (mobile) {
      const topMargin = Math.max(52, height * 0.055)
      const bottomReserve = panelOpen ? height * 0.52 : Math.max(72, height * 0.11)
      const availH = height - topMargin - bottomReserve
      const treeH = Math.min(availH * 0.98, width * 1.18)
      const treeW = treeH * 0.72
      const cx = width * 0.5
      const topY = topMargin + Math.max(0, (availH - treeH) * 0.42)
      const baseY = topY + treeH
      return { cx, baseY, topY, treeH, treeW, mobile, panelOpen }
    }

    const baseY = height * 0.9
    const treeH = Math.min(height * 0.76, width * 1.05)
    const treeW = treeH * 0.7
    const cx = width * 0.42
    const topY = baseY - treeH
    return { cx, baseY, topY, treeH, treeW, mobile: false, panelOpen }
  }

  function buildFoliage() {
    const { cx, topY, treeH, treeW, mobile } = treeMetrics()
    const density = mobile ? 0.72 : 1
    foliage = []
    const layers = mobile ? 13 : 16
    for (let layer = 0; layer < layers; layer++) {
      const t = layer / (layers - 1)
      const y = topY + treeH * (0.1 + t * 0.86)
      const layerW = treeW * (0.18 + t * 0.82)
      const count = Math.floor((18 + t * 40) * density)
      for (let i = 0; i < count; i++) {
        const u = (i + Math.random() * 0.5) / count
        const x = cx - layerW / 2 + layerW * u + (Math.random() - 0.5) * 12
        const yy = y + (Math.random() - 0.5) * 14
        foliage.push({
          hx: x,
          hy: yy,
          x,
          y: yy,
          layer: t,
          hue: 126 + Math.random() * 32,
          size: (2 + Math.random() * 3.2) * (mobile ? 1.05 : 1),
        })
      }
    }

    lights = []
    const lightCount = mobile ? 36 : 48
    for (let i = 0; i < lightCount; i++) {
      const palette = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#ff85a1', '#c77dff']
      const t = 0.12 + (i / (lightCount - 1)) * 0.78
      const y = topY + treeH * t
      const w = treeW * (0.22 + t * 0.68)
      const side = i % 2 === 0 ? -1 : 1
      lights.push({
        x: cx + side * w * (0.32 + Math.random() * 0.42),
        y: y + (Math.random() - 0.5) * 20,
        phase: Math.random() * TAU,
        color: palette[i % palette.length],
      })
    }

    const bokehCount = mobile ? 10 : 18
    bokeh = Array.from({ length: bokehCount }, (_, i) => ({
      x: Math.random(),
      y: Math.random() * 0.7,
      r: (mobile ? 28 : 40) + Math.random() * (mobile ? 50 : 90),
      hue: [210, 280, 45, 160][i % 4],
      phase: Math.random() * TAU,
    }))

    sparkles = Array.from({ length: mobile ? 8 : 12 }, () => ({
      angle: Math.random() * TAU,
      dist: 20 + Math.random() * 50,
      phase: Math.random() * TAU,
      speed: 0.5 + Math.random(),
    }))
  }

  function ornamentPositions() {
    const { cx, topY, treeH, treeW, mobile } = treeMetrics()
    return stores.map((s) => ({
      ...s,
      x: cx - treeW / 2 + s.nx * treeW,
      y: topY + s.ny * treeH,
      radius: Math.max(mobile ? 20 : 15, treeW * (mobile ? 0.052 : 0.04)),
    }))
  }

  function applyRepulsion() {
    const spring = 0.12
    if (!canHover() || !pointer.active) {
      for (const p of foliage) {
        p.x += (p.hx - p.x) * spring
        p.y += (p.hy - p.y) * spring
      }
      return
    }
    const radius = Math.min(width, height) * 0.08
    const maxForce = 7
    for (const p of foliage) {
      const dx = p.x - pointer.x
      const dy = p.y - pointer.y
      const dist = Math.hypot(dx, dy) || 1
      if (dist < radius) {
        const force = (1 - dist / radius) ** 2 * maxForce
        p.x += (dx / dist) * force
        p.y += (dy / dist) * force
      }
      p.x += (p.hx - p.x) * spring
      p.y += (p.hy - p.y) * spring
    }
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    buildFoliage()
    layout.ornaments = ornamentPositions()
  }

  function drawBokeh() {
    for (const b of bokeh) {
      const x = b.x * width
      const y = b.y * height
      const pulse = 0.04 + Math.sin(time * 0.8 + b.phase) * 0.02
      const r = b.r * (1 + pulse)
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `hsla(${b.hue}, 75%, 60%, 0.08)`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
  }

  function drawBackground() {
    const { cx, baseY, treeH } = treeMetrics()
    const grd = ctx.createRadialGradient(cx, baseY - treeH * 0.4, 20, cx, baseY - treeH * 0.35, treeH * 1.1)
    grd.addColorStop(0, 'rgba(46, 196, 140, 0.16)')
    grd.addColorStop(0.4, 'rgba(20, 60, 100, 0.07)')
    grd.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grd
    ctx.fillRect(0, 0, width, height)
  }

  function drawGround() {
    const { cx, baseY, treeW } = treeMetrics()
    const moundW = treeW * 1.12
    const snow = ctx.createRadialGradient(cx, baseY + 8, 10, cx, baseY + 8, moundW * 0.65)
    snow.addColorStop(0, 'rgba(240, 248, 255, 0.55)')
    snow.addColorStop(0.5, 'rgba(200, 220, 240, 0.18)')
    snow.addColorStop(1, 'rgba(200, 220, 240, 0)')
    ctx.fillStyle = snow
    ctx.beginPath()
    ctx.ellipse(cx, baseY + 6, moundW * 0.55, moundW * 0.14, 0, 0, TAU)
    ctx.fill()
  }

  function drawTreeSilhouette() {
    const { cx, topY, treeH, treeW } = treeMetrics()
    const tiers = 7
    ctx.save()
    ctx.shadowColor = 'rgba(34, 197, 94, 0.32)'
    ctx.shadowBlur = 32
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1)
      const yMid = topY + treeH * (0.2 + t * 0.72)
      const tierH = treeH * (0.19 - i * 0.007)
      const half = treeW * (0.22 + t * 0.38)
      const tipY = yMid - tierH
      const botY = yMid + tierH * 0.35

      const grad = ctx.createLinearGradient(cx, tipY, cx, botY)
      grad.addColorStop(0, '#328f62')
      grad.addColorStop(0.4, '#1d6b47')
      grad.addColorStop(1, '#0e3f2a')

      ctx.beginPath()
      ctx.moveTo(cx, tipY)
      ctx.lineTo(cx - half, botY)
      ctx.lineTo(cx + half, botY)
      ctx.closePath()
      ctx.fillStyle = grad
      ctx.globalAlpha = 0.94 - i * 0.035
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.restore()
  }

  function drawGarland() {
    const { cx, topY, treeH, treeW } = treeMetrics()
    ctx.save()
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    const points = 64
    for (let strand = 0; strand < 2; strand++) {
      ctx.beginPath()
      const side = strand === 0 ? -1 : 1
      for (let i = 0; i <= points; i++) {
        const t = i / points
        const y = topY + treeH * (0.2 + t * 0.7)
        const w = treeW * (0.2 + t * 0.55)
        const x = cx + side * w * 0.42 + Math.sin(t * 14 + time * 1.1 + strand) * (5 + t * 4)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      const garlandGrad = ctx.createLinearGradient(cx, topY, cx, topY + treeH)
      garlandGrad.addColorStop(0, 'rgba(255, 215, 100, 0.12)')
      garlandGrad.addColorStop(1, 'rgba(255, 120, 180, 0.3)')
      ctx.strokeStyle = garlandGrad
      ctx.stroke()
    }
    ctx.restore()
  }

  function drawTrunk() {
    const { cx, baseY, treeH } = treeMetrics()
    const trunkW = treeH * 0.085
    const trunkH = treeH * 0.11
    pathRoundRect(cx - trunkW / 2, baseY - trunkH * 0.85, trunkW, trunkH, 5)
    const trunkGrad = ctx.createLinearGradient(cx - trunkW / 2, 0, cx + trunkW / 2, 0)
    trunkGrad.addColorStop(0, '#2a1810')
    trunkGrad.addColorStop(0.5, '#5c3d2e')
    trunkGrad.addColorStop(1, '#2a1810')
    ctx.fillStyle = trunkGrad
    ctx.fill()
  }

  function drawFoliage() {
    const mobile = isMobile()
    for (const p of foliage) {
      const lit = 40 + p.layer * 40
      const alpha = mobile ? 0.75 : 0.88
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 1.7)
      g.addColorStop(0, `hsla(${p.hue}, 52%, ${lit + 16}%, ${alpha})`)
      g.addColorStop(1, `hsla(${p.hue}, 42%, ${lit}%, 0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size * (0.88 + p.layer * 0.28), 0, TAU)
      ctx.fill()
    }
  }

  function drawLights() {
    for (const L of lights) {
      const blink = 0.5 + Math.sin(time * 2.6 + L.phase) * 0.5
      ctx.save()
      ctx.shadowBlur = 12 * blink
      ctx.shadowColor = L.color
      ctx.fillStyle = L.color
      ctx.globalAlpha = 0.45 + blink * 0.55
      ctx.beginPath()
      ctx.arc(L.x, L.y, 2.3, 0, TAU)
      ctx.fill()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  function drawStar() {
    const { cx, topY, treeH } = treeMetrics()
    const y = topY - treeH * 0.035
    const pulse = 1 + Math.sin(time * 2.5) * 0.06

    for (const s of sparkles) {
      const a = s.angle + time * 0.15 * s.speed
      const d = s.dist * (1 + Math.sin(time * 3 + s.phase) * 0.15)
      const sx = cx + Math.cos(a) * d
      const sy = y + Math.sin(a) * d * 0.6
      const alpha = 0.15 + Math.sin(time * 4 + s.phase) ** 2 * 0.5
      ctx.fillStyle = `rgba(255, 240, 180, ${alpha})`
      ctx.beginPath()
      ctx.arc(sx, sy, 1.5, 0, TAU)
      ctx.fill()
    }

    ctx.save()
    ctx.translate(cx, y)
    ctx.scale(pulse, pulse)
    ctx.shadowBlur = 26
    ctx.shadowColor = '#ffe566'
    pathStar(0, 0, 5, 18, 8)
    const starFill = ctx.createRadialGradient(-4, -6, 2, 0, 0, 20)
    starFill.addColorStop(0, '#fff9e6')
    starFill.addColorStop(0.35, '#ffd60a')
    starFill.addColorStop(1, '#f4a100')
    ctx.fillStyle = starFill
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    ctx.lineWidth = 0.8
    ctx.stroke()
    ctx.restore()
  }

  function drawOrnaments() {
    layout.ornaments = ornamentPositions()

    for (const o of layout.ornaments) {
      const isSelected = selectedId === o.id
      const isHovered = !isSelected && hoveredId === o.id
      const bob = Math.sin(time * 2 + o.nx * 10) * (isSelected ? 0 : 1.5)
      const scale = isSelected ? 1.2 : isHovered ? 1.08 : 1
      const r = o.radius * scale
      const oy = o.y + bob

      if (isHovered || isSelected) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(o.x, oy, r * 2.3, 0, TAU)
        const glow = ctx.createRadialGradient(o.x, oy, r * 0.15, o.x, oy, r * 2.3)
        glow.addColorStop(0, o.glow)
        glow.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = glow
        ctx.fill()
        ctx.restore()
      }

      ctx.save()
      ctx.fillStyle = '#8b7355'
      pathRoundRect(o.x - 4, oy - r * 1.35, 8, 5, 2)
      ctx.fill()
      ctx.fillStyle = '#d4af37'
      pathRoundRect(o.x - 3, oy - r * 1.32, 6, 3, 1)
      ctx.fill()

      ctx.strokeStyle = 'rgba(255,220,150,0.5)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(o.x, oy - r * 1.28)
      ctx.lineTo(o.x, oy - r * 1.05)
      ctx.stroke()

      const ball = ctx.createRadialGradient(o.x - r * 0.32, oy - r * 0.38, r * 0.08, o.x, oy, r)
      ball.addColorStop(0, '#ffffff')
      ball.addColorStop(0.22, o.ornament)
      ball.addColorStop(1, shadeColor(o.ornament, -50))
      ctx.fillStyle = ball
      ctx.shadowBlur = isSelected ? 22 : 10
      ctx.shadowColor = o.glow
      ctx.beginPath()
      ctx.arc(o.x, oy, r, 0, TAU)
      ctx.fill()

      ctx.strokeStyle = 'rgba(255,255,255,0.45)'
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.arc(o.x - r * 0.28, oy - r * 0.32, r * 0.2, 0, TAU)
      ctx.stroke()
      ctx.restore()

      if (isSelected) {
        ctx.save()
        ctx.strokeStyle = 'rgba(255, 230, 150, 0.95)'
        ctx.lineWidth = 2
        ctx.setLineDash([5, 4])
        ctx.lineDashOffset = -time * 22
        ctx.beginPath()
        ctx.arc(o.x, oy, r * 1.5, 0, TAU)
        ctx.stroke()
        ctx.restore()
      }
    }
  }

  function hitTest(px, py) {
    let found = null
    let best = Infinity
    for (const o of layout.ornaments) {
      const bob = Math.sin(time * 2 + o.nx * 10) * 1.5
      const oy = o.y + bob
      const d = Math.hypot(px - o.x, py - oy)
      const hitR = o.radius * 1.6
      if (d < hitR && d < best) {
        best = d
        found = o.id
      }
    }
    return found
  }

  function tick() {
    time += 0.016
    applyRepulsion()
    ctx.clearRect(0, 0, width, height)
    drawBokeh()
    drawBackground()
    drawGround()
    drawTreeSilhouette()
    drawFoliage()
    drawGarland()
    drawTrunk()
    drawLights()
    drawStar()
    drawOrnaments()
    raf = requestAnimationFrame(tick)
  }

  function setPointer(x, y, active = true) {
    pointer = { x, y, active: active && canHover() }
    if (!active) {
      hoveredId = null
      canvas.style.cursor = 'default'
      return
    }
    hoveredId = hitTest(x, y)
    canvas.style.cursor = hoveredId ? 'pointer' : 'default'
  }

  function selectAt(x, y) {
    const id = hitTest(x, y)
    if (!id) return null
    if (selectedId === id) {
      selectedId = null
      onDeselect?.()
      return null
    }
    selectedId = id
    onSelect?.(stores.find((s) => s.id === id))
    return id
  }

  function pathRoundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.arcTo(x + w, y, x + w, y + h, rr)
    ctx.arcTo(x + w, y + h, x, y + h, rr)
    ctx.arcTo(x, y + h, x, y, rr)
    ctx.arcTo(x, y, x + w, y, rr)
    ctx.closePath()
  }

  function pathStar(cx, cy, spikes, outer, inner) {
    let rot = (Math.PI / 2) * 3
    const step = Math.PI / spikes
    ctx.beginPath()
    ctx.moveTo(cx, cy - outer)
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outer, cy + Math.sin(rot) * outer)
      rot += step
      ctx.lineTo(cx + Math.cos(rot) * inner, cy + Math.sin(rot) * inner)
      rot += step
    }
    ctx.closePath()
  }

  resize()
  window.addEventListener('resize', resize)
  tick()

  return {
    setPointer,
    selectAt,
    setSelected(id) {
      selectedId = id
    },
    destroy() {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    },
  }
}

function shadeColor(hex, amount) {
  const n = parseInt(hex.slice(1), 16)
  let r = (n >> 16) + amount
  let g = ((n >> 8) & 0xff) + amount
  let b = (n & 0xff) + amount
  r = Math.max(0, Math.min(255, r))
  g = Math.max(0, Math.min(255, g))
  b = Math.max(0, Math.min(255, b))
  return `rgb(${r},${g},${b})`
}