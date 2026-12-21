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

const FOLIAGE_PALETTE = [0x1f8a4c, 0x187a44, 0x249656, 0x1c834c, 0x2aa05c, 0x167240]
const TIER_TIPS = 8
const TIER_JAG = 0.24

const TIER_SPECS = [
  { y: 0.46, h: 1.12, rb: 2.02, rt: 1.2, droop: 0.16, rot: 0 },
  { y: 1.2, h: 1.0, rb: 1.66, rt: 0.96, droop: 0.14, rot: 0.39 },
  { y: 1.88, h: 0.9, rb: 1.32, rt: 0.74, droop: 0.12, rot: 0.12 },
  { y: 2.5, h: 0.8, rb: 1.02, rt: 0.52, droop: 0.1, rot: 0.48 },
  { y: 3.06, h: 0.7, rb: 0.74, rt: 0.32, droop: 0.08, rot: 0.22 },
  { y: 3.56, h: 0.62, rb: 0.48, rt: 0.06, droop: 0.05, rot: 0.55 },
]

const TREE_Y_TOP = 3.92
const TREE_Y_BOTTOM = 0.82
const TREE_HALF_WIDTH = 2.28
const TREE_TOP = 5.05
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

function tierRadiusAt(tier, y) {
  const u = THREE.MathUtils.clamp((y - tier.y) / tier.h, 0, 1)
  return THREE.MathUtils.lerp(tier.rb, tier.rt, u)
}

function wrapAngle(angle) {
  return ((angle % TAU) + TAU) % TAU
}

/** Raio da copa irregular: ponta do galho no ângulo 0 local, reentrância no meio. */
function pineRadius(circumR, angle, tips = TIER_TIPS, jag = TIER_JAG) {
  const step = TAU / tips
  const phase = wrapAngle(angle) / step
  const tri = 1 - Math.abs((phase % 1) * 2 - 1)
  return circumR * (1 - jag * tri)
}

function snapToBranchTip(angle, rot) {
  const step = TAU / TIER_TIPS
  const local = wrapAngle(angle - rot)
  const tipIndex = Math.round(local / step) % TIER_TIPS
  return wrapAngle(rot + tipIndex * step)
}

function tierForNy(ny) {
  const fromTop = THREE.MathUtils.clamp(ny, 0, 0.999)
  const indexFromTop = Math.min(TIER_SPECS.length - 1, Math.floor(fromTop * TIER_SPECS.length))
  return TIER_SPECS[TIER_SPECS.length - 1 - indexFromTop]
}

function foliageSurfaceR(y, angle) {
  let maxR = 0
  for (const tier of TIER_SPECS) {
    const y0 = tier.y - tier.droop
    const y1 = tier.y + tier.h
    if (y >= y0 && y <= y1) {
      maxR = Math.max(maxR, pineRadius(tierRadiusAt(tier, y), angle - tier.rot))
    }
  }
  if (maxR > 0) return maxR
  if (y < TIER_SPECS[0].y) return pineRadius(TIER_SPECS[0].rb, angle - TIER_SPECS[0].rot)
  const top = TIER_SPECS[TIER_SPECS.length - 1]
  return pineRadius(top.rt, angle - top.rot)
}

function createPineGeometry(radiusTop, radiusBottom, height, tips, jag, droop) {
  const segs = tips * 2
  const positions = [0, height / 2, 0]
  const indices = []

  for (let i = 0; i < segs; i++) {
    const angle = (i / segs) * TAU
    const tip = i % 2 === 0
    const k = tip ? 1 : 1 - jag
    positions.push(Math.sin(angle) * radiusTop * k, height / 2, Math.cos(angle) * radiusTop * k)
  }

  const botStart = 1 + segs
  for (let i = 0; i < segs; i++) {
    const angle = (i / segs) * TAU
    const tip = i % 2 === 0
    const k = tip ? 1 : 1 - jag
    const y = -height / 2 - (tip ? droop : droop * 0.18)
    positions.push(Math.sin(angle) * radiusBottom * k, y, Math.cos(angle) * radiusBottom * k)
  }

  const botCenter = botStart + segs
  positions.push(0, -height / 2, 0)

  for (let i = 0; i < segs; i++) {
    const a = 1 + i
    const b = 1 + ((i + 1) % segs)
    indices.push(0, b, a)
  }

  for (let i = 0; i < segs; i++) {
    const t0 = 1 + i
    const t1 = 1 + ((i + 1) % segs)
    const b0 = botStart + i
    const b1 = botStart + ((i + 1) % segs)
    indices.push(t0, b0, t1, t1, b0, b1)
  }

  for (let i = 0; i < segs; i++) {
    const a = botStart + i
    const b = botStart + ((i + 1) % segs)
    indices.push(botCenter, a, b)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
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
  star.position.y = 4.46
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
    bloomPass.threshold = 0.48
    bloomPass.strength = 0.42
    bloomPass.radius = 0.32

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
  const foliageMeshes = []
  const raycaster = new THREE.Raycaster()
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

  const hemi = new THREE.HemisphereLight(0xf2fff6, 0x1a3a2c, 0.92)
  scene.add(hemi)

  const key = new THREE.DirectionalLight(0xfff6e8, 1.12)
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

  function outerTierAt(y) {
    let best = TIER_SPECS[0]
    let bestR = -1
    for (const tier of TIER_SPECS) {
      if (y >= tier.y - tier.droop && y <= tier.y + tier.h * 0.72) {
        const radius = tierRadiusAt(tier, Math.max(y, tier.y))
        if (radius > bestR) {
          bestR = radius
          best = tier
        }
      }
    }
    return best
  }

  function foliageHitFromOutside(axis, yGuess) {
    const origin = axis.clone().multiplyScalar(6).setY(yGuess)
    raycaster.set(origin, axis.clone().negate())
    const hits = raycaster.intersectObjects(foliageMeshes, false)
    return hits.length ? hits[0] : null
  }

  /** Raio horizontal da face externa no ângulo (maior entre amostras próximas em Y). */
  function measuredShellRadius(angle, yGuess) {
    treeRoot.updateMatrixWorld(true)
    const axis = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
    let shellR = -1

    for (const delta of [0, -0.04, 0.04]) {
      const hit = foliageHitFromOutside(axis, yGuess + delta)
      if (!hit) continue
      const p = treeRoot.worldToLocal(hit.point.clone())
      shellR = Math.max(shellR, Math.hypot(p.x, p.z))
    }
    return shellR > 0 ? shellR : null
  }

  function nestOrnament(nx, ny, ballR, angle) {
    const t = THREE.MathUtils.clamp((ny - 0.16) / 0.62, 0, 1)
    const yWanted = THREE.MathUtils.lerp(3.52, 0.82, t)
    const tier = outerTierAt(yWanted)
    const y = THREE.MathUtils.clamp(yWanted, tier.y + 0.06, tier.y + tier.h * 0.3)
    const localAngle = wrapAngle(angle - tier.rot)

    const envelopeR = pineRadius(tierRadiusAt(tier, y), localAngle)
    const hitR = measuredShellRadius(angle, y)
    let shellR = envelopeR
    if (hitR != null && hitR >= envelopeR * 0.86 && hitR <= envelopeR * 1.06) {
      shellR = (envelopeR + hitR) * 0.5
    }

    const centerR = Math.max(envelopeR * 0.58, shellR - ballR * 0.58 + 0.02)
    return {
      position: new THREE.Vector3(Math.sin(angle) * centerR, y, Math.cos(angle) * centerR),
      angle,
      hookY: ballR * 0.78,
    }
  }

  function buildLowPolyTree() {
    const dispose = [...meshGroup.children]
    for (const child of dispose) {
      meshGroup.remove(child)
      disposeObject(child)
    }
    garlandLights = []
    foliageMeshes.length = 0

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.26, 0.62, 7),
      new THREE.MeshStandardMaterial({
        color: 0x6b4226,
        roughness: 0.9,
        metalness: 0.02,
        flatShading: true,
      }),
    )
    trunk.position.y = 0.31
    trunk.castShadow = true
    meshGroup.add(trunk)

    const stand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.5, 0.1, 8),
      new THREE.MeshStandardMaterial({
        color: 0x8a5a32,
        roughness: 0.78,
        metalness: 0.04,
        flatShading: true,
      }),
    )
    stand.position.y = 0.05
    stand.castShadow = true
    stand.receiveShadow = true
    meshGroup.add(stand)

    TIER_SPECS.forEach((tier, i) => {
      const geo = createPineGeometry(tier.rt, tier.rb, tier.h, TIER_TIPS, TIER_JAG, tier.droop)
      const mat = new THREE.MeshStandardMaterial({
        color: FOLIAGE_PALETTE[i % FOLIAGE_PALETTE.length],
        roughness: 0.68,
        metalness: 0.02,
        flatShading: true,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.y = tier.y + tier.h / 2
      mesh.rotation.y = tier.rot
      mesh.castShadow = true
      mesh.receiveShadow = true
      meshGroup.add(mesh)
      foliageMeshes.push(mesh)

      const snowH = Math.min(0.13, tier.h * 0.16)
      const snow = new THREE.Mesh(
        createPineGeometry(
          Math.max(0.04, tier.rt * 0.8),
          tierRadiusAt(tier, tier.y + tier.h - snowH) * 0.9,
          snowH,
          TIER_TIPS,
          TIER_JAG * 0.4,
          0.004,
        ),
        new THREE.MeshStandardMaterial({
          color: 0xf7fbff,
          roughness: 0.94,
          metalness: 0,
          flatShading: true,
        }),
      )
      snow.position.y = tier.y + tier.h - snowH / 2 + 0.01
      snow.rotation.y = tier.rot
      snow.castShadow = true
      meshGroup.add(snow)
    })

    const garlandPts = []
    const steps = 200
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const y = THREE.MathUtils.lerp(TREE_Y_TOP - 0.1, TREE_Y_BOTTOM + 0.06, t)
      const a = t * 5.4 * TAU
      const r = Math.max(0.12, foliageSurfaceR(y, a) - 0.02)
      garlandPts.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r))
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
        new THREE.SphereGeometry(0.038, 10, 10),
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
    const hookMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7ff,
      roughness: 0.32,
      metalness: 0.18,
    })
    const usedTips = new Set()
    const claimTip = (tier, rawAngle) => {
      const step = TAU / TIER_TIPS
      let angle = snapToBranchTip(rawAngle, tier.rot)
      for (let i = 0; i < TIER_TIPS; i++) {
        const key = `${tier.y}:${angle.toFixed(3)}`
        if (!usedTips.has(key)) {
          usedTips.add(key)
          return angle
        }
        angle = wrapAngle(angle + step)
      }
      return angle
    }

    for (const store of stores) {
      const color = hexToColor(store.ornament)
      const t = THREE.MathUtils.clamp((store.ny - 0.16) / 0.62, 0, 1)
      const yWanted = THREE.MathUtils.lerp(3.52, 0.82, t)
      const tier = outerTierAt(yWanted)
      const angle = claimTip(tier, store.nx * TAU)
      const nest = nestOrnament(store.nx, store.ny, ballR, angle)
      const group = new THREE.Group()
      group.position.copy(nest.position)

      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 8, 14, Math.PI), hookMat)
      hook.position.y = nest.hookY ?? ballR * 0.92
      hook.rotation.x = Math.PI / 2
      hook.rotation.z = nest.angle

      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(ballR, 22, 22),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color.clone().multiplyScalar(0.16),
          emissiveIntensity: 0.32,
          roughness: 0.2,
          metalness: 0.14,
        }),
      )
      ball.castShadow = true
      ball.userData.storeId = store.id
      ball.userData.store = store

      group.add(hook, ball)
      group.userData.store = store
      group.userData.ballR = ballR
      group.userData.ballRest = new THREE.Vector3(0, 0, 0)
      group.userData.nest = nest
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
    const dist = Math.max(distForWidth, distForHeight) * (mobile ? 1.12 : 1.18)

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
      const selected = id === selectedId
      const hovered = id === hoveredId
      const pulse = selected ? 1.16 : hovered ? 1.06 : 1
      const rest = group.userData.ballRest
      const sway = Math.sin(time * 1.8 + group.position.x * 3) * 0.008
      ball.position.set(sway, rest.y, 0)
      ball.scale.setScalar(pulse)
      ball.material.emissiveIntensity = selected ? 0.85 : hovered ? 0.48 : 0.32
    }

    const selectedOrnament = selectedId ? ornamentMeshes.get(selectedId) : null
    if (selectedOrnament) {
      const ballR = selectedOrnament.group.userData.ballR
      const accent = hexToColor(selectedOrnament.group.userData.store.ornament)
      selectMarker.visible = true
      selectMarker.position.copy(selectedOrnament.group.position).add(selectedOrnament.ball.position)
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
