import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { stores } from './data/stores.js'

const TAU = Math.PI * 2
const BLOOM_LAYER = 1
const BLOOM_SCENE = new THREE.Layers()
BLOOM_SCENE.set(BLOOM_LAYER)

const HDR_URL =
  'https://happy358.github.io/Images/HDR/leadenhall_market_1k_s.jpg'

const FOLIAGE_PALETTE = [0x3eba8a, 0x36ad7f, 0x2fa074, 0x289269, 0x22845f]

const TIER_SPECS = [
  { h: 1.12, rb: 1.72, rt: 0.92, y: 0.42 },
  { h: 1.02, rb: 1.42, rt: 0.72, y: 1.28 },
  { h: 0.94, rb: 1.12, rt: 0.52, y: 2.05 },
  { h: 0.86, rb: 0.84, rt: 0.34, y: 2.72 },
  { h: 0.72, rb: 0.58, rt: 0.08, y: 3.34 },
]

const TREE_Y_TOP = 3.78
const TREE_Y_BOTTOM = 0.92
const TREE_HALF_WIDTH = 1.98
const TREE_TOP = 4.55
const TREE_BOTTOM = 0.02

const COMPOSITE_SHADER = {
  uniforms: {
    baseTexture: { value: null },
    bloomTexture: { value: null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D baseTexture;
    uniform sampler2D bloomTexture;
    varying vec2 vUv;
    void main() {
      gl_FragColor = texture2D(baseTexture, vUv) + texture2D(bloomTexture, vUv);
    }
  `,
}

function hexToColor(hex) {
  return new THREE.Color(hex)
}

/** Raio externo real: as camadas se sobrepõem, então vale o maior raio naquela altura. */
function foliageRadiusAtY(y) {
  let maxR = 0
  for (const tier of TIER_SPECS) {
    const y0 = tier.y
    const y1 = tier.y + tier.h
    if (y >= y0 && y <= y1) {
      const u = (y - y0) / tier.h
      maxR = Math.max(maxR, THREE.MathUtils.lerp(tier.rb, tier.rt, u))
    }
  }
  if (maxR > 0) return maxR
  if (y < TIER_SPECS[0].y) return TIER_SPECS[0].rb
  return TIER_SPECS[TIER_SPECS.length - 1].rt
}

/** ny: 0 topo · 1 base — bola pendurada na casca, com a maior parte para fora. */
function ornamentOnTree(nx, ny, ballR) {
  const t = THREE.MathUtils.clamp(ny, 0.08, 0.9)
  const y = THREE.MathUtils.lerp(TREE_Y_TOP, TREE_Y_BOTTOM, t)
  const surfaceR = foliageRadiusAtY(y)
  const r = surfaceR + ballR * 0.38
  const a = nx * TAU
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
}

function createLowPolyStar() {
  const points = []
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 1 ? 0.55 : 1.1
    const ang = (i / 5) * Math.PI
    points.push(new THREE.Vector2(Math.cos(ang) * rad, Math.sin(ang) * rad))
  }
  const shape = new THREE.Shape(points)
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 1,
  })
  geo.center()
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf0c43a,
    emissive: new THREE.Color(0xc99212),
    emissiveIntensity: 0.28,
    metalness: 0.45,
    roughness: 0.38,
    flatShading: true,
  })
  const star = new THREE.Mesh(geo, mat)
  star.rotation.z = Math.PI / 10
  star.position.y = 4.22
  star.scale.setScalar(0.34)
  star.castShadow = true
  star.layers.enable(BLOOM_LAYER)
  return star
}

export function createTree(container, { onSelect, onDeselect, onSpin }) {
  let width = 0
  let height = 0
  let hoveredId = null
  let selectedId = null
  let pointerNdc = new THREE.Vector2(-2, -2)
  let pointerActive = false
  let raf = 0
  let starMesh = null
  let garlandLights = []
  let spinY = 0
  let dragPointerId = null
  let dragLastX = 0
  let dragTravel = 0
  let suppressTap = false
  let built = false
  const SPIN_SENS = 0.007
  const DRAG_TAP_THRESHOLD = 12

  const darkMaterial = new THREE.MeshBasicMaterial({ color: 'black' })
  const savedMaterials = {}

  const scene = new THREE.Scene()
  scene.background = null

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  container.appendChild(renderer.domElement)

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80)
  const lookAt = new THREE.Vector3(0, 2.2, 0)

  let bloomComposer
  let finalComposer
  let compositePass
  let bloomPass

  function initPostprocessing() {
    const size = new THREE.Vector2(Math.max(width, 1), Math.max(height, 1))
    const renderScene = new RenderPass(scene, camera)
    bloomPass = new UnrealBloomPass(size, 0.55, 0.35, 0.55)
    bloomPass.threshold = 0.42
    bloomPass.strength = 0.55
    bloomPass.radius = 0.35

    bloomComposer = new EffectComposer(renderer)
    bloomComposer.renderToScreen = false
    bloomComposer.addPass(renderScene)
    bloomComposer.addPass(bloomPass)

    compositePass = new ShaderPass(
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(COMPOSITE_SHADER.uniforms),
        vertexShader: COMPOSITE_SHADER.vertexShader,
        fragmentShader: COMPOSITE_SHADER.fragmentShader,
      }),
      'baseTexture',
    )
    compositePass.needsSwap = true
    const bloomTarget =
      bloomComposer.readBuffer?.texture ?? bloomComposer.renderTarget2?.texture
    compositePass.material.uniforms.bloomTexture.value = bloomTarget

    finalComposer = new EffectComposer(renderer)
    finalComposer.addPass(renderScene)
    finalComposer.addPass(compositePass)
  }

  function darkenNonBloomed(obj) {
    if ((obj.isMesh || obj.isInstancedMesh) && !BLOOM_SCENE.test(obj.layers)) {
      savedMaterials[obj.uuid] = obj.material
      obj.material = darkMaterial
    }
  }

  function restoreMaterial(obj) {
    if (!savedMaterials[obj.uuid]) return
    obj.material = savedMaterials[obj.uuid]
    delete savedMaterials[obj.uuid]
  }

  function renderPipeline() {
    if (!bloomComposer || !finalComposer) {
      renderer.render(scene, camera)
      return
    }
    scene.traverse(darkenNonBloomed)
    bloomComposer.render()
    scene.traverse(restoreMaterial)
    finalComposer.render()
  }

  const treeRoot = new THREE.Group()
  const meshGroup = new THREE.Group()
  treeRoot.add(meshGroup)
  scene.add(treeRoot)

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(3.4, 48),
    new THREE.MeshStandardMaterial({
      color: 0x7fd89a,
      roughness: 0.88,
      metalness: 0.02,
      transparent: true,
      opacity: 0.38,
    }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = 0.005
  ground.receiveShadow = true
  scene.add(ground)

  const hemi = new THREE.HemisphereLight(0xe8fff4, 0x1e3d32, 0.78)
  scene.add(hemi)

  const key = new THREE.DirectionalLight(0xfff6e8, 0.95)
  key.position.set(4, 9, 6)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.near = 1
  key.shadow.camera.far = 20
  key.shadow.camera.left = -5
  key.shadow.camera.right = 5
  key.shadow.camera.top = 5
  key.shadow.camera.bottom = -1
  scene.add(key)

  const fill = new THREE.DirectionalLight(0xa8c4ff, 0.28)
  fill.position.set(-5, 4, -3)
  scene.add(fill)

  const isMobile = () => width < 900
  const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches

  function disposeObject(obj) {
    obj.traverse((o) => {
      o.geometry?.dispose()
      if (o.material && o.material !== darkMaterial) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose())
        else o.material.dispose()
      }
    })
  }

  function ballRadius() {
    return isMobile() ? 0.2 : 0.17
  }

  function buildLowPolyTree() {
    const dispose = [...meshGroup.children]
    for (const child of dispose) {
      meshGroup.remove(child)
      disposeObject(child)
    }
    garlandLights = []

    const trunk = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.48, 0.42),
      new THREE.MeshStandardMaterial({
        color: 0x6b442c,
        roughness: 0.85,
        metalness: 0.02,
        flatShading: true,
      }),
    )
    trunk.position.y = 0.24
    trunk.castShadow = true
    meshGroup.add(trunk)

    TIER_SPECS.forEach((tier, i) => {
      const geo = new THREE.CylinderGeometry(tier.rt, tier.rb, tier.h, 8, 1)
      const mat = new THREE.MeshStandardMaterial({
        color: FOLIAGE_PALETTE[i % FOLIAGE_PALETTE.length],
        roughness: 0.62,
        metalness: 0.04,
        flatShading: true,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.y = tier.y + tier.h / 2
      mesh.castShadow = true
      mesh.receiveShadow = true
      meshGroup.add(mesh)
    })

    const garlandPts = []
    const steps = 150
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const y = THREE.MathUtils.lerp(TREE_Y_TOP - 0.05, TREE_Y_BOTTOM + 0.12, t)
      const r = foliageRadiusAtY(y) + 0.03
      const a = t * 4.6 * TAU
      garlandPts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r))
    }
    const curve = new THREE.CatmullRomCurve3(garlandPts)
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 200, 0.028, 8, false),
      new THREE.MeshStandardMaterial({
        color: 0xe8b923,
        emissive: new THREE.Color(0x8a6a10),
        emissiveIntensity: 0.18,
        metalness: 0.55,
        roughness: 0.38,
      }),
    )
    meshGroup.add(tube)

    const lightColors = [0xff6b9d, 0x7ee8ff, 0xfff176, 0xb388ff, 0xffffff, 0x69f0ae]
    for (let i = 0; i <= steps; i += 3) {
      const t = i / steps
      const p = curve.getPoint(t)
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 10, 10),
        new THREE.MeshBasicMaterial({
          color: lightColors[i % lightColors.length],
        }),
      )
      bulb.position.copy(p)
      bulb.userData.phase = i * 0.4
      bulb.layers.enable(BLOOM_LAYER)
      meshGroup.add(bulb)
      garlandLights.push(bulb)
    }

    starMesh = createLowPolyStar()
    meshGroup.add(starMesh)
  }

  const ornamentMeshes = new Map()
  const ornamentRoot = new THREE.Group()
  treeRoot.add(ornamentRoot)

  const selectMarker = new THREE.Group()
  const selectRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.028, 10, 40),
    new THREE.MeshBasicMaterial({
      color: 0xfff4c2,
      transparent: true,
      opacity: 0.95,
    }),
  )
  const selectHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.4, 0.014, 8, 40),
    new THREE.MeshBasicMaterial({
      color: 0xffd60a,
      transparent: true,
      opacity: 0.55,
    }),
  )
  selectRing.layers.enable(BLOOM_LAYER)
  selectHalo.layers.enable(BLOOM_LAYER)
  selectMarker.add(selectRing, selectHalo)
  selectMarker.visible = false
  treeRoot.add(selectMarker)

  function buildStoreOrnaments() {
    while (ornamentRoot.children.length) {
      const g = ornamentRoot.children[0]
      ornamentRoot.remove(g)
      disposeObject(g)
    }
    ornamentMeshes.clear()

    const ballR = ballRadius()
    for (const store of stores) {
      const color = hexToColor(store.ornament)
      const anchor = ornamentOnTree(store.nx, store.ny, ballR)
      const group = new THREE.Group()
      group.position.copy(anchor)

      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(ballR, 20, 20),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color.clone().multiplyScalar(0.18),
          emissiveIntensity: 0.35,
          roughness: 0.22,
          metalness: 0.12,
        }),
      )
      ball.castShadow = true
      ball.userData.storeId = store.id
      ball.userData.store = store

      const hanger = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.06, 10),
        new THREE.MeshStandardMaterial({
          color: 0xf5f8ff,
          roughness: 0.35,
          metalness: 0.1,
        }),
      )
      hanger.position.y = ballR + 0.03

      group.add(hanger, ball)
      group.userData.store = store
      group.userData.ballR = ballR
      ornamentRoot.add(group)
      ornamentMeshes.set(store.id, { group, ball })
    }
  }

  function layoutCamera() {
    const mobile = isMobile()
    const panelOpen = document.getElementById('app')?.classList.contains('panel-open')
    const aspect = width / Math.max(height, 1)
    camera.aspect = aspect
    camera.fov = mobile ? 46 : 40
    camera.updateProjectionMatrix()

    treeRoot.position.set(0, 0, 0)
    treeRoot.scale.setScalar(1)

    const topPad = mobile ? 0.14 : 0.12
    const bottomPad = mobile ? (panelOpen ? 0.54 : 0.12) : 0.1
    const usable = Math.max(0.26, 1 - topPad - bottomPad)

    const vFov = THREE.MathUtils.degToRad(camera.fov)
    const halfV = Math.tan(vFov / 2)
    const halfH = halfV * aspect

    const distForWidth = (TREE_HALF_WIDTH + 0.18) / Math.max(halfH, 0.08)
    const distForHeight = (TREE_TOP - TREE_BOTTOM) / 2 / (halfV * usable)
    const dist = Math.max(distForWidth, distForHeight) * (mobile ? 1.06 : 1.12)

    const treeMidY = (TREE_TOP + TREE_BOTTOM) / 2
    // Card aberto embaixo: mira mais baixo para a árvore subir na tela.
    const viewShift = (bottomPad - topPad) * (panelOpen && mobile ? 1.5 : 0.35) * (TREE_TOP - TREE_BOTTOM)
    lookAt.set(0, treeMidY - viewShift, 0)
    camera.position.set(0, lookAt.y + 0.1, dist)
    camera.lookAt(lookAt)
  }

  function pointerClientX(e) {
    return e.clientX ?? e.touches?.[0]?.clientX ?? 0
  }

  function onSpinDown(e) {
    if (e.button !== undefined && e.button !== 0) return
    dragPointerId = e.pointerId ?? 0
    dragLastX = pointerClientX(e)
    dragTravel = 0
    suppressTap = false
    renderer.domElement.setPointerCapture?.(e.pointerId)
    container.classList.add('is-dragging')
  }

  function onSpinMove(e) {
    if (dragPointerId === null) return
    if (e.pointerId !== undefined && e.pointerId !== dragPointerId) return
    const x = pointerClientX(e)
    const dx = x - dragLastX
    dragLastX = x
    if (Math.abs(dx) < 0.01) return
    dragTravel += Math.abs(dx)
    spinY += dx * SPIN_SENS
    treeRoot.rotation.y = spinY
    if (dragTravel > DRAG_TAP_THRESHOLD) {
      suppressTap = true
      onSpin?.()
    }
  }

  function onSpinUp(e) {
    if (e.pointerId !== undefined && dragPointerId !== null && e.pointerId !== dragPointerId) return
    dragPointerId = null
    container.classList.remove('is-dragging')
    renderer.domElement.releasePointerCapture?.(e.pointerId)
  }

  const dom = renderer.domElement
  dom.addEventListener('pointerdown', onSpinDown)
  dom.addEventListener('pointermove', onSpinMove)
  dom.addEventListener('pointerup', onSpinUp)
  dom.addEventListener('pointercancel', onSpinUp)

  let layoutMobile = null

  function resize() {
    width = container.clientWidth
    height = container.clientHeight
    if (width < 2 || height < 2) return

    const mobile = isMobile()
    const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2)
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)

    if (!bloomComposer) initPostprocessing()
    else {
      bloomComposer.setSize(width, height)
      finalComposer.setSize(width, height)
      const bloomTarget =
        bloomComposer.readBuffer?.texture ?? bloomComposer.renderTarget2?.texture
      if (bloomTarget) compositePass.material.uniforms.bloomTexture.value = bloomTarget
    }

    if (!built || layoutMobile !== mobile) {
      layoutMobile = mobile
      buildLowPolyTree()
      buildStoreOrnaments()
      built = true
    }

    layoutCamera()
  }

  const raycaster = new THREE.Raycaster()

  function ndcFromClient(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect()
    return new THREE.Vector2(
      ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
      -(((clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1),
    )
  }

  function hitTest(clientX, clientY) {
    raycaster.setFromCamera(ndcFromClient(clientX, clientY), camera)
    const balls = [...ornamentMeshes.values()].map((o) => o.ball)
    const hits = raycaster.intersectObjects(balls, false)
    return hits.length ? hits[0].object.userData.storeId : null
  }

  function tick() {
    const time = performance.now() * 0.001
    if (starMesh?.material) {
      starMesh.material.emissiveIntensity = 0.26 + Math.sin(time * 2.1) * 0.06
      starMesh.rotation.z = Math.PI / 10 + Math.sin(time * 0.7) * 0.04
    }

    for (const bulb of garlandLights) {
      const flicker = 0.75 + Math.sin(time * 4 + bulb.userData.phase) * 0.25
      bulb.scale.setScalar(0.9 + flicker * 0.2)
    }

    for (const [id, { group, ball }] of ornamentMeshes) {
      const store = group.userData.store
      const ballR = group.userData.ballR
      const base = ornamentOnTree(store.nx, store.ny, ballR)
      const selected = id === selectedId
      const hovered = id === hoveredId
      const pulse = selected ? 1.16 : hovered ? 1.06 : 1
      const bob = Math.sin(time * 2.2 + base.x * 2) * 0.018
      group.position.set(base.x, base.y + bob, base.z)
      ball.scale.setScalar(pulse)
      ball.material.emissiveIntensity = selected ? 0.85 : hovered ? 0.48 : 0.32
    }

    const selectedOrnament = selectedId ? ornamentMeshes.get(selectedId) : null
    if (selectedOrnament) {
      const ballR = selectedOrnament.group.userData.ballR
      const accent = hexToColor(selectedOrnament.group.userData.store.ornament)
      selectMarker.visible = true
      selectMarker.position.copy(selectedOrnament.group.position)
      selectMarker.quaternion.copy(treeRoot.quaternion).invert().multiply(camera.quaternion)
      const ringScale = (ballR / 0.17) * (1 + Math.sin(time * 3.2) * 0.04)
      selectRing.scale.setScalar(ringScale)
      selectHalo.scale.setScalar(ringScale * 1.08)
      selectRing.material.color.copy(accent).lerp(new THREE.Color(0xffffff), 0.35)
      selectHalo.material.color.copy(accent)
    } else {
      selectMarker.visible = false
    }

    if (pointerActive && canHover()) {
      raycaster.setFromCamera(pointerNdc, camera)
      const hits = raycaster.intersectObjects(
        [...ornamentMeshes.values()].map((o) => o.ball),
        false,
      )
      hoveredId = hits.length ? hits[0].object.userData.storeId : null
      container.style.cursor = hoveredId ? 'pointer' : 'grab'
    }

    renderPipeline()
    raf = requestAnimationFrame(tick)
  }

  function setPointer(clientX, clientY, active = true) {
    pointerActive = active && canHover()
    if (!pointerActive) {
      hoveredId = null
      container.style.cursor = 'grab'
      return
    }
    pointerNdc = ndcFromClient(clientX, clientY)
    hoveredId = hitTest(clientX, clientY)
    container.style.cursor = hoveredId ? 'pointer' : 'grab'
  }

  function selectAt(clientX, clientY) {
    const id = hitTest(clientX, clientY)
    if (!id) return null
    if (selectedId === id) {
      selectedId = null
      onDeselect?.()
      return null
    }
    selectedId = id
    onSelect?.(stores.find((s) => s.id === id))
    layoutCamera()
    return id
  }

  new THREE.TextureLoader().load(HDR_URL, (tex) => {
    tex.mapping = THREE.EquirectangularReflectionMapping
    scene.environment = tex
  })

  resize()
  window.addEventListener('resize', resize)
  tick()

  function shouldIgnoreTap() {
    if (!suppressTap) return false
    suppressTap = false
    return true
  }

  return {
    setPointer,
    selectAt,
    shouldIgnoreTap,
    setSelected(id) {
      selectedId = id
    },
    destroy() {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      dom.removeEventListener('pointerdown', onSpinDown)
      dom.removeEventListener('pointermove', onSpinMove)
      dom.removeEventListener('pointerup', onSpinUp)
      dom.removeEventListener('pointercancel', onSpinUp)
      disposeObject(treeRoot)
      disposeObject(ground)
      renderer.dispose()
      darkMaterial.dispose()
      container.removeChild(renderer.domElement)
    },
  }
}
