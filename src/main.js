import './style.css'
import { createSnow } from './snow.js'
import { createTree } from './tree.js'
import { deliveryStory } from './data/formatStory.js'

const snowCanvas = document.getElementById('snow-canvas')
const treeCanvas = document.getElementById('tree-canvas')
const panel = document.getElementById('product-panel')
const panelImage = document.getElementById('panel-image')
const panelStore = document.getElementById('panel-store')
const panelCollaborator = document.getElementById('panel-collaborator')
const panelManager = document.getElementById('panel-manager')
const panelDate = document.getElementById('panel-date')
const panelReason = document.getElementById('panel-reason')
const panelStory = document.getElementById('panel-story')
const panelClose = document.getElementById('panel-close')
const hint = document.getElementById('hint')
const selectionBadge = document.getElementById('selection-badge')
const selectionBadgeName = document.getElementById('selection-badge__name')
const welcome = document.getElementById('welcome')
const btnStart = document.getElementById('btn-start')

let experienceStarted = false

const snow = createSnow(snowCanvas)

function clientCoords(e) {
  const src = e.changedTouches?.[0] ?? e.touches?.[0] ?? e
  return { x: src.clientX ?? 0, y: src.clientY ?? 0 }
}

const appEl = document.getElementById('app')

function showPanel(store) {
  if (!store) return
  const story = deliveryStory(store)
  panelImage.src = store.image
  panelImage.alt = story
  panelCollaborator.textContent = store.collaborator || '—'
  panelManager.textContent = store.manager || '—'
  panelStore.textContent = store.name || '—'
  panelDate.textContent = store.date || '—'
  panelReason.textContent = store.reason || '—'
  panelStory.textContent = story
  panel.style.setProperty('--panel-accent', store.ornament)
  panel.style.setProperty('--panel-glow', store.glow)
  panel.hidden = false
  panel.classList.add('is-active')
  appEl.classList.add('panel-open')
  selectionBadge.hidden = false
  selectionBadgeName.textContent = store.name || '—'
  selectionBadge.style.setProperty('--panel-accent', store.ornament)
  hint.classList.add('is-hidden')
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
}

function hidePanel() {
  panel.hidden = true
  panel.classList.remove('is-active')
  appEl.classList.remove('panel-open')
  selectionBadge.hidden = true
  tree.setSelected(null)
  if (experienceStarted) hint.classList.remove('is-hidden')
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
}

const tree = createTree(treeCanvas, {
  onSelect: showPanel,
  onDeselect: hidePanel,
  onSpin: () => appEl.classList.add('has-spun'),
})

function pointerFromEvent(e) {
  const { x, y } = clientCoords(e)
  tree.setPointer(x, y, true)
}

treeCanvas.addEventListener('mousemove', pointerFromEvent)
treeCanvas.addEventListener('mouseleave', () => tree.setPointer(0, 0, false))

let lastTouchTap = 0

function handleTap(e) {
  if (!experienceStarted) return
  if (tree.shouldIgnoreTap()) return
  const { x, y } = clientCoords(e)
  tree.selectAt(x, y)
}

treeCanvas.addEventListener('click', (e) => {
  if (Date.now() - lastTouchTap < 500) return
  handleTap(e)
})
treeCanvas.addEventListener(
  'touchend',
  (e) => {
    if (!experienceStarted) return
    if (e.changedTouches?.length !== 1) return
    lastTouchTap = Date.now()
    e.preventDefault()
    handleTap(e)
  },
  { passive: false },
)

panelClose.addEventListener('click', hidePanel)

btnStart.addEventListener('click', () => {
  experienceStarted = true
  welcome.classList.add('is-dismissed')
  setTimeout(() => hint.classList.add('is-hidden'), 8000)
})