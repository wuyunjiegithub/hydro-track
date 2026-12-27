import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type {
  LotteryType,
  ThreeGalaxyNode,
  ThreeLabDatasetResponse,
  ThreePhasePoint,
  ThreeTerrainBar,
} from '../../types'

export type ThreeSceneMode = 'terrain' | 'galaxy' | 'phase_cube'
export type CameraPreset = 'default' | 'top' | 'front' | 'side'

export interface CustomPhaseBeacon {
  front: number[]
  sum_val: number
  span_val: number
  ac_val: number
  in_core: boolean
}

export interface HoverInfo {
  x: number
  y: number
  title: string
  subtitle?: string
  metrics: { label: string; value: string; accent?: string }[]
}

interface Props {
  data: ThreeLabDatasetResponse
  mode: LotteryType
  sceneMode: ThreeSceneMode
  cameraPreset: { preset: CameraPreset; seq: number }
  autoRotate: boolean
  // Terrain options
  terrainZone: 'front' | 'back'
  terrainMetric: 'heat' | 'miss'
  selectedTerrainNum: number | null
  onSelectTerrainNum: (n: number) => void
  // Galaxy options
  galaxyEdgeMode: 'hot' | 'cold'
  galaxyEdgeLimit: number
  selectedGalaxyNums: number[]
  galaxyTripletThirds: number[]
  onToggleGalaxyNum: (n: number) => void
  // Phase cube options
  phaseColorBy: 'recency' | 'odd_even'
  showCoreBox: boolean
  customBeacon: CustomPhaseBeacon | null
  selectedPhasePoint: ThreePhasePoint | null
  onSelectPhasePoint: (pt: ThreePhasePoint) => void
}

const TIER_COLORS: Record<string, number> = {
  hot: 0xf43f5e,
  second_hot: 0xf59e0b,
  warm: 0x10b981,
  second_cold: 0x38bdf8,
  cold: 0x6366f1,
}

function heatToColor(ratio: number): THREE.Color {
  // Smooth cold indigo -> cyan -> emerald -> amber -> flame rose
  const c = new THREE.Color()
  if (ratio <= 0.55) {
    c.setHex(0x6366f1).lerp(new THREE.Color(0x0ea5e9), Math.max(0, ratio / 0.55))
  } else if (ratio <= 1.0) {
    c.setHex(0x0ea5e9).lerp(new THREE.Color(0x10b981), (ratio - 0.55) / 0.45)
  } else if (ratio <= 1.45) {
    c.setHex(0x10b981).lerp(new THREE.Color(0xf59e0b), (ratio - 1.0) / 0.45)
  } else {
    c.setHex(0xf59e0b).lerp(new THREE.Color(0xf43f5e), Math.min(1, (ratio - 1.45) / 0.75))
  }
  return c
}

function missToColor(desire: number): THREE.Color {
  const c = new THREE.Color()
  if (desire < 0.8) {
    c.setHex(0x1e3a5f).lerp(new THREE.Color(0x38bdf8), Math.max(0, desire / 0.8))
  } else if (desire < 1.6) {
    c.setHex(0x38bdf8).lerp(new THREE.Color(0xa855f7), (desire - 0.8) / 0.8)
  } else {
    c.setHex(0xa855f7).lerp(new THREE.Color(0xf59e0b), Math.min(1, (desire - 1.6) / 1.4))
  }
  return c
}

function makeTextSprite(
  text: string,
  color = '#e2e8f0',
  bgColor = 'rgba(7, 13, 28, 0.72)',
  fontSize = 34,
  scale = 1.0,
): THREE.Sprite {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`
  const metrics = ctx.measureText(text)
  const padX = 16
  const padY = 10
  canvas.width = Math.max(64, Math.ceil(metrics.width + padX * 2))
  canvas.height = Math.ceil(fontSize + padY * 2)

  ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`
  if (bgColor !== 'transparent') {
    ctx.fillStyle = bgColor
    const r = 10
    ctx.beginPath()
    ctx.moveTo(r, 0)
    ctx.lineTo(canvas.width - r, 0)
    ctx.quadraticCurveTo(canvas.width, 0, canvas.width, r)
    ctx.lineTo(canvas.width, canvas.height - r)
    ctx.quadraticCurveTo(canvas.width, canvas.height, canvas.width - r, canvas.height)
    ctx.lineTo(r, canvas.height)
    ctx.quadraticCurveTo(0, canvas.height, 0, canvas.height - r)
    ctx.lineTo(0, r)
    ctx.quadraticCurveTo(0, 0, r, 0)
    ctx.closePath()
    ctx.fill()
  }

  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1)

  const tex = new THREE.CanvasTexture(canvas)
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  const sprite = new THREE.Sprite(mat)
  const aspect = canvas.width / canvas.height
  sprite.scale.set(0.62 * aspect * scale, 0.62 * scale, 1)
  return sprite
}

function getCameraConfig(sceneMode: ThreeSceneMode, preset: CameraPreset): {
  pos: [number, number, number]
  target: [number, number, number]
} {
  if (sceneMode === 'terrain') {
    if (preset === 'top') return { pos: [0, 26, 2.2], target: [0, 0, 0] }
    if (preset === 'front') return { pos: [0, 5.5, 22], target: [0, 2.2, 0] }
    if (preset === 'side') return { pos: [24, 7.5, 4], target: [0, 2.0, 0] }
    return { pos: [14.5, 13.5, 17.5], target: [0, 2.0, 0] }
  }
  if (sceneMode === 'galaxy') {
    if (preset === 'top') return { pos: [0, 22, 0.5], target: [0, 0, 0] }
    if (preset === 'front') return { pos: [0, 1.5, 21], target: [0, 0, 0] }
    if (preset === 'side') return { pos: [21, 2.5, 0], target: [0, 0, 0] }
    return { pos: [14.5, 9.5, 15.5], target: [0, 0, 0] }
  }
  // phase_cube
  if (preset === 'top') return { pos: [0, 23, 0.8], target: [0, 0, 0] }
  if (preset === 'front') return { pos: [0, 0.5, 22], target: [0, 0, 0] }
  if (preset === 'side') return { pos: [22, 1.5, 0], target: [0, 0, 0] }
  return { pos: [15.5, 11.5, 16.5], target: [0, 0, 0] }
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (mesh.geometry) {
      mesh.geometry.dispose()
    }
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (mat) {
      const list = Array.isArray(mat) ? mat : [mat]
      list.forEach((m) => {
        const std = m as THREE.MeshStandardMaterial & { map?: THREE.Texture | null }
        if (std.map) std.map.dispose()
        m.dispose()
      })
    }
  })
}

export function ObservatoryCanvas3D(props: Props) {
  const {
    data,
    mode,
    sceneMode,
    cameraPreset,
    autoRotate,
    terrainZone,
    terrainMetric,
    selectedTerrainNum,
    onSelectTerrainNum,
    galaxyEdgeMode,
    galaxyEdgeLimit,
    selectedGalaxyNums,
    galaxyTripletThirds,
    onToggleGalaxyNum,
    phaseColorBy,
    showCoreBox,
    customBeacon,
    selectedPhasePoint,
    onSelectPhasePoint,
  } = props

  const mountRef = useRef<HTMLDivElement | null>(null)
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null)

  // Persistent Three.js core refs
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const contentGroupRef = useRef<THREE.Group | null>(null)
  const pickablesRef = useRef<THREE.Object3D[]>([])
  const pulseObjectsRef = useRef<THREE.Object3D[]>([])
  const cameraAnimRef = useRef<{
    startPos: THREE.Vector3
    endPos: THREE.Vector3
    startTarget: THREE.Vector3
    endTarget: THREE.Vector3
    startTime: number
    duration: number
  } | null>(null)

  // Keep latest callbacks accessible from pointer handlers without tearing down renderer
  const callbacksRef = useRef({
    onSelectTerrainNum,
    onToggleGalaxyNum,
    onSelectPhasePoint,
    sceneMode,
    terrainMetric,
  })
  callbacksRef.current = {
    onSelectTerrainNum,
    onToggleGalaxyNum,
    onSelectPhasePoint,
    sceneMode,
    terrainMetric,
  }

  // 1. Initialize WebGLRenderer, Scene, Camera, OrbitControls, Starfield once
  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const width = container.clientWidth || 800
    const height = container.clientHeight || 540

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0x050811, 0.012)
    sceneRef.current = scene

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200)
    const initCam = getCameraConfig(sceneMode, 'default')
    camera.position.set(...initCam.pos)
    cameraRef.current = camera

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    const maxDpr = window.innerWidth < 768 ? 1.5 : 2
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr))
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    container.innerHTML = ''
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.minDistance = 7
    controls.maxDistance = 48
    controls.maxPolarAngle = Math.PI * 0.92
    controls.target.set(...initCam.target)
    controls.autoRotate = autoRotate
    controls.autoRotateSpeed = 0.55
    controls.addEventListener('start', () => {
      cameraAnimRef.current = null
    })
    controlsRef.current = controls

    // Calm observatory lighting
    scene.add(new THREE.AmbientLight(0xbcd4f5, 0.72))
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15)
    keyLight.position.set(16, 28, 18)
    scene.add(keyLight)
    const rimLight = new THREE.PointLight(0x38bdf8, 1.2, 70)
    rimLight.position.set(-18, 12, -16)
    scene.add(rimLight)
    const warmLight = new THREE.PointLight(0xf59e0b, 0.65, 65)
    warmLight.position.set(18, -8, -14)
    scene.add(warmLight)

    // Subtle deep-space background starfield (calm, sparse)
    const starCount = 280
    const starPos = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const r = 34 + Math.random() * 44
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      starPos[i * 3 + 1] = r * Math.cos(phi)
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    const starMat = new THREE.PointsMaterial({
      color: 0x94a3b8,
      size: 0.22,
      transparent: true,
      opacity: 0.42,
    })
    scene.add(new THREE.Points(starGeo, starMat))

    // Content container replaced cleanly when scene data/options change
    const contentGroup = new THREE.Group()
    scene.add(contentGroup)
    contentGroupRef.current = contentGroup

    // Raycasting for crisp hover & click
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0
    let hoveredObj: THREE.Object3D | null = null

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      return rect
    }

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX
      downY = ev.clientY
    }

    const onPointerMove = (ev: PointerEvent) => {
      const rect = updatePointer(ev)
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(pickablesRef.current, false)
      const hitObj = hits.length > 0 ? hits[0].object : null

      if (hoveredObj !== hitObj) {
        if (hoveredObj && hoveredObj.userData?.baseScale) {
          const bs = hoveredObj.userData.baseScale as THREE.Vector3
          hoveredObj.scale.copy(bs)
        }
        hoveredObj = hitObj
        if (hoveredObj && hoveredObj.userData?.baseScale) {
          const bs = hoveredObj.userData.baseScale as THREE.Vector3
          hoveredObj.scale.set(bs.x * 1.16, bs.y * 1.06, bs.z * 1.16)
        }
      }

      if (hitObj && hitObj.userData?.hoverBuilder) {
        renderer.domElement.style.cursor = 'pointer'
        const info = hitObj.userData.hoverBuilder() as Omit<HoverInfo, 'x' | 'y'>
        setHoverInfo({
          x: ev.clientX - rect.left,
          y: ev.clientY - rect.top,
          ...info,
        })
      } else {
        renderer.domElement.style.cursor = 'grab'
        setHoverInfo(null)
      }
    }

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - downX, ev.clientY - downY)
      if (moved > 6) return // ignore drag-orbit gestures
      updatePointer(ev)
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(pickablesRef.current, false)
      if (hits.length === 0) return
      const ud = hits[0].object.userData
      if (ud?.kind === 'terrain_bar') {
        callbacksRef.current.onSelectTerrainNum(ud.number as number)
      } else if (ud?.kind === 'galaxy_node') {
        callbacksRef.current.onToggleGalaxyNum(ud.number as number)
      } else if (ud?.kind === 'phase_point') {
        callbacksRef.current.onSelectPhasePoint(ud.point as ThreePhasePoint)
      }
    }

    const onPointerLeave = () => {
      if (hoveredObj && hoveredObj.userData?.baseScale) {
        hoveredObj.scale.copy(hoveredObj.userData.baseScale as THREE.Vector3)
        hoveredObj = null
      }
      setHoverInfo(null)
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointerleave', onPointerLeave)

    // ResizeObserver for crisp responsive PC + mobile layout
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width
        const h = entry.contentRect.height
        if (w > 10 && h > 10) {
          camera.aspect = w / h
          camera.updateProjectionMatrix()
          renderer.setSize(w, h)
        }
      }
    })
    ro.observe(container)

    // Render loop
    let rafId = 0
    const clock = new THREE.Clock()
    const animate = () => {
      rafId = window.requestAnimationFrame(animate)
      const t = clock.getElapsedTime()

      // Smooth camera preset transition
      const anim = cameraAnimRef.current
      if (anim) {
        const elapsed = performance.now() - anim.startTime
        const p = Math.min(1, elapsed / anim.duration)
        const ease = 1 - Math.pow(1 - p, 3)
        camera.position.lerpVectors(anim.startPos, anim.endPos, ease)
        controls.target.lerpVectors(anim.startTarget, anim.endTarget, ease)
        if (p >= 1) cameraAnimRef.current = null
      }

      // Gentle breathing animation on beacon rings & diamonds
      for (const obj of pulseObjectsRef.current) {
        if (obj.userData.pulseType === 'ring') {
          const s = 1.0 + Math.sin(t * 2.8) * 0.16
          obj.scale.set(s, s, s)
        } else if (obj.userData.pulseType === 'diamond') {
          obj.rotation.y = t * 1.15
          obj.position.y = (obj.userData.baseY as number) + Math.sin(t * 2.4) * 0.14
        }
      }

      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    return () => {
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
      controls.dispose()
      disposeObject3D(scene)
      renderer.dispose()
      rendererRef.current = null
      sceneRef.current = null
      cameraRef.current = null
      controlsRef.current = null
      contentGroupRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 2. Sync autoRotate toggle
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate
    }
  }, [autoRotate])

  // 3. Smoothly transition camera on scene change or camera preset button click
  useEffect(() => {
    const cam = cameraRef.current
    const ctr = controlsRef.current
    if (!cam || !ctr) return
    const cfg = getCameraConfig(sceneMode, cameraPreset.preset)
    cameraAnimRef.current = {
      startPos: cam.position.clone(),
      endPos: new THREE.Vector3(...cfg.pos),
      startTarget: ctr.target.clone(),
      endTarget: new THREE.Vector3(...cfg.target),
      startTime: performance.now(),
      duration: 520,
    }
  }, [sceneMode, cameraPreset.preset, cameraPreset.seq])

  // 4. Rebuild active scene geometry whenever dataset or scene controls update
  useEffect(() => {
    const group = contentGroupRef.current
    if (!group) return

    // Cleanly dispose previous scene meshes/textures
    while (group.children.length > 0) {
      const child = group.children[0]
      group.remove(child)
      disposeObject3D(child)
    }
    pickablesRef.current = []
    pulseObjectsRef.current = []
    setHoverInfo(null)

    const accentHex = mode === 'ssq' ? 0xf43f5e : 0x3b82f6

    /* ══════════════════ SCENE 1: 3D MULTI-HORIZON COLD/HOT TERRAIN ══════════════════ */
    if (sceneMode === 'terrain') {
      const tZone = terrainZone === 'front' ? data.terrain.front : data.terrain.back
      const numCount = tZone.range
      const slices = tZone.slices
      const xStep = numCount > 20 ? 0.68 : 1.05
      const zStep = 2.65
      const totalWidth = (numCount - 1) * xStep
      const totalDepth = (slices.length - 1) * zStep

      // Floor grid
      const grid = new THREE.GridHelper(Math.max(totalWidth + 6, 26), 28, 0x1e3a5f, 0x0f1c33)
      grid.position.y = -0.02
      group.add(grid)

      // Compute max desire for miss-mode normalization
      const maxDesire = Math.max(
        2.5,
        ...slices.flatMap((s) => s.bars.map((b) => b.desire_index)),
      )

      // 1.0x Theoretical Expectation Reference Plane (only in heat mode!)
      if (terrainMetric === 'heat') {
        const refY = 2.6 // height corresponding to heat_ratio === 1.0
        const planeGeo = new THREE.PlaneGeometry(totalWidth + 2.0, totalDepth + 2.2)
        const planeMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.09,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
        const plane = new THREE.Mesh(planeGeo, planeMat)
        plane.rotation.x = -Math.PI / 2
        plane.position.y = refY
        group.add(plane)

        const border = new THREE.LineSegments(
          new THREE.EdgesGeometry(planeGeo),
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.4 }),
        )
        border.rotation.x = -Math.PI / 2
        border.position.y = refY
        group.add(border)

        const refLabel = makeTextSprite(
          `1.0x 理论基准线 (${tZone.theoretical_rate_pct}%)`,
          '#7dd3fc',
          'rgba(8, 22, 46, 0.85)',
          24,
          1.1,
        )
        refLabel.position.set(totalWidth / 2 + 2.8, refY + 0.15, -totalDepth / 2)
        group.add(refLabel)
      }

      // Row horizon labels (Z axis)
      slices.forEach((sl, sIdx) => {
        const zPos = (sIdx - (slices.length - 1) / 2) * zStep
        const label = makeTextSprite(sl.label, '#cbd5e1', 'rgba(10, 18, 36, 0.85)', 26, 1.15)
        label.position.set(-totalWidth / 2 - 2.35, 0.4, zPos)
        group.add(label)
      })

      // Number labels along front edge (X axis)
      for (let n = 1; n <= numCount; n++) {
        const xPos = (n - 1 - (numCount - 1) / 2) * xStep
        const isSel = selectedTerrainNum === n
        const showLabel = numCount <= 20 || n === 1 || n === numCount || n % 2 === 1 || isSel
        if (showLabel) {
          const sp = makeTextSprite(
            String(n).padStart(2, '0'),
            isSel ? '#fde68a' : '#94a3b8',
            isSel ? 'rgba(245, 158, 11, 0.35)' : 'transparent',
            isSel ? 30 : 22,
            isSel ? 0.95 : 0.72,
          )
          sp.position.set(xPos, 0.15, totalDepth / 2 + 1.1)
          group.add(sp)
        }
      }

      const barW = xStep * 0.66
      const barD = 1.18
      const unitBox = new THREE.BoxGeometry(barW, 1, barD)

      slices.forEach((sl, sIdx) => {
        const zPos = (sIdx - (slices.length - 1) / 2) * zStep
        sl.bars.forEach((bar: ThreeTerrainBar) => {
          const xPos = (bar.number - 1 - (numCount - 1) / 2) * xStep
          const isSel = selectedTerrainNum === bar.number

          let h: number
          let color: THREE.Color
          if (terrainMetric === 'heat') {
            h = Math.max(0.18, Math.min(7.2, bar.heat_ratio * 2.6))
            color = heatToColor(bar.heat_ratio)
          } else {
            h = Math.max(0.18, Math.min(7.2, (bar.desire_index / maxDesire) * 6.5))
            color = missToColor(bar.desire_index)
          }

          const mat = new THREE.MeshStandardMaterial({
            color,
            roughness: 0.32,
            metalness: 0.25,
            emissive: isSel ? new THREE.Color(0xfbbf24) : color,
            emissiveIntensity: isSel ? 0.55 : selectedTerrainNum ? 0.08 : 0.2,
            transparent: Boolean(selectedTerrainNum && !isSel),
            opacity: selectedTerrainNum && !isSel ? 0.35 : 0.94,
          })

          const mesh = new THREE.Mesh(unitBox, mat)
          mesh.scale.set(1, h, 1)
          mesh.position.set(xPos, h / 2, zPos)
          mesh.userData = {
            kind: 'terrain_bar',
            number: bar.number,
            baseScale: mesh.scale.clone(),
            hoverBuilder: () => ({
              title: `${terrainZone === 'front' ? '前区' : '后区'} ${String(bar.number).padStart(2, '0')} 号 · ${sl.label}`,
              subtitle: tZone.profiles[bar.number]?.trend_tag,
              metrics: [
                { label: '出现次数', value: `${bar.count} / ${sl.periods} 期` },
                { label: '出现率', value: `${bar.rate_pct}% (理论 ${tZone.theoretical_rate_pct}%)` },
                {
                  label: '热度倍率',
                  value: `${bar.heat_ratio}x`,
                  accent: bar.heat_ratio >= 1.2 ? 'text-rose-300' : bar.heat_ratio <= 0.8 ? 'text-sky-300' : 'text-emerald-300',
                },
                { label: '当前遗漏', value: bar.current_miss === 0 ? '本期刚出' : `${bar.current_miss} 期` },
                { label: '欲出指数', value: `${bar.desire_index}x`, accent: 'text-amber-300' },
              ],
            }),
          }
          group.add(mesh)
          pickablesRef.current.push(mesh)
        })
      })
    }

    /* ══════════════════ SCENE 2: 3D CO-OCCURRENCE GRAVITY GALAXY ══════════════════ */
    if (sceneMode === 'galaxy') {
      const { nodes, hot_edges, cold_edges } = data.galaxy
      const nodeMap = new Map<number, ThreeGalaxyNode>()
      nodes.forEach((n) => nodeMap.set(n.number, n))

      const activeEdges = (galaxyEdgeMode === 'hot' ? hot_edges : cold_edges).slice(0, galaxyEdgeLimit)
      const selSet = new Set(selectedGalaxyNums)
      const thirdSet = new Set(galaxyTripletThirds)
      const hasSelection = selSet.size > 0

      // Find directly connected partner numbers when 1 or 2 nodes are selected
      const connectedPartners = new Set<number>()
      if (selSet.size === 1) {
        const only = selectedGalaxyNums[0]
        const nd = nodeMap.get(only)
        const pList = galaxyEdgeMode === 'hot' ? nd?.top_hot_partners : nd?.top_cold_partners
        pList?.forEach((p) => connectedPartners.add(p.number))
      }

      // Subtle equatorial orbital reference rings
      const eqRing = new THREE.Mesh(
        new THREE.RingGeometry(8.9, 9.0, 96),
        new THREE.MeshBasicMaterial({
          color: galaxyEdgeMode === 'hot' ? 0x38bdf8 : 0x818cf8,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
        }),
      )
      eqRing.rotation.x = Math.PI / 2
      group.add(eqRing)

      // Draw co-occurrence edges via single efficient LineSegments buffer
      const edgePositions: number[] = []
      const edgeColors: number[] = []
      const cTmp = new THREE.Color()

      for (const e of activeEdges) {
        const na = nodeMap.get(e.a)
        const nb = nodeMap.get(e.b)
        if (!na || !nb) continue

        const touchesSel = selSet.has(e.a) || selSet.has(e.b)
        const bothSel = selSet.has(e.a) && selSet.has(e.b)

        if (hasSelection && !touchesSel) {
          // Keep background constellation ultra faint when focused on selected ball(s)
          cTmp.setHex(0x1e293b)
        } else if (bothSel) {
          cTmp.setHex(0xfbbf24)
        } else if (galaxyEdgeMode === 'hot') {
          cTmp.setHex(0x0ea5e9).lerp(new THREE.Color(0xf43f5e), e.strength)
        } else {
          cTmp.setHex(0x6366f1).lerp(new THREE.Color(0x22d3ee), e.strength)
        }

        edgePositions.push(na.x, na.y, na.z, nb.x, nb.y, nb.z)
        edgeColors.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b)
      }

      if (edgePositions.length > 0) {
        const lineGeo = new THREE.BufferGeometry()
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3))
        lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeColors, 3))
        const lineMat = new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: hasSelection ? 0.32 : 0.46,
        })
        group.add(new THREE.LineSegments(lineGeo, lineMat))
      }

      // Highlighted 1-ball Partner Beams OR 2-ball Triplet "Iron Triangles"!
      if (selSet.size === 1) {
        const sNode = nodeMap.get(selectedGalaxyNums[0])
        if (sNode) {
          const pPos: number[] = []
          connectedPartners.forEach((pid) => {
            const pNode = nodeMap.get(pid)
            if (pNode) {
              pPos.push(sNode.x, sNode.y, sNode.z, pNode.x, pNode.y, pNode.z)
            }
          })
          if (pPos.length > 0) {
            const pGeo = new THREE.BufferGeometry()
            pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3))
            group.add(
              new THREE.LineSegments(
                pGeo,
                new THREE.LineBasicMaterial({
                  color: galaxyEdgeMode === 'hot' ? 0xfbbf24 : 0x38bdf8,
                  transparent: true,
                  opacity: 0.92,
                }),
              ),
            )
          }
        }
      } else if (selSet.size >= 2) {
        const na = nodeMap.get(selectedGalaxyNums[0])
        const nb = nodeMap.get(selectedGalaxyNums[1])
        if (na && nb) {
          const triPos: number[] = [na.x, na.y, na.z, nb.x, nb.y, nb.z]
          galaxyTripletThirds.slice(0, 3).forEach((tNum) => {
            const nc = nodeMap.get(tNum)
            if (nc) {
              triPos.push(na.x, na.y, na.z, nc.x, nc.y, nc.z)
              triPos.push(nb.x, nb.y, nb.z, nc.x, nc.y, nc.z)
            }
          })
          const triGeo = new THREE.BufferGeometry()
          triGeo.setAttribute('position', new THREE.Float32BufferAttribute(triPos, 3))
          group.add(
            new THREE.LineSegments(
              triGeo,
              new THREE.LineBasicMaterial({
                color: galaxyEdgeMode === 'hot' ? 0xfbbf24 : 0xc084fc,
                transparent: true,
                opacity: 0.95,
              }),
            ),
          )
        }
      }

      // Render all 33/35 ball nodes
      const maxCnt = Math.max(...nodes.map((n) => n.count), 1)
      const minCnt = Math.min(...nodes.map((n) => n.count), 0)
      const sphereGeo = new THREE.SphereGeometry(1, 24, 24)

      for (const nd of nodes) {
        const isSel = selSet.has(nd.number)
        const isThird = thirdSet.has(nd.number)
        const isPartner = connectedPartners.has(nd.number)
        const dimmed = hasSelection && !isSel && !isThird && !isPartner

        const normC = (nd.count - minCnt) / Math.max(maxCnt - minCnt, 1)
        const radius = (0.38 + normC * 0.34) * (isSel ? 1.32 : isThird ? 1.18 : 1.0)
        const hex = isSel ? 0xfbbf24 : isThird ? 0x34d399 : TIER_COLORS[nd.tier] ?? accentHex

        const mat = new THREE.MeshStandardMaterial({
          color: hex,
          roughness: 0.24,
          metalness: 0.3,
          emissive: new THREE.Color(hex),
          emissiveIntensity: isSel ? 0.65 : isThird ? 0.48 : dimmed ? 0.06 : 0.24,
          transparent: dimmed,
          opacity: dimmed ? 0.28 : 0.96,
        })
        const sphere = new THREE.Mesh(sphereGeo, mat)
        sphere.position.set(nd.x, nd.y, nd.z)
        sphere.scale.set(radius, radius, radius)
        sphere.userData = {
          kind: 'galaxy_node',
          number: nd.number,
          baseScale: sphere.scale.clone(),
          hoverBuilder: () => ({
            title: `前区 ${String(nd.number).padStart(2, '0')} 号`,
            subtitle:
              selSet.size === 1 && !isSel
                ? '点击组合为双球，点亮 3D「铁三角」第 3 球！'
                : '点击锁定/取消锁定该球查看伴生连线',
            metrics: [
              { label: '窗口出现', value: `${nd.count} 次 (${nd.pct}%)` },
              { label: '当前遗漏', value: nd.current_miss === 0 ? '本期出' : `${nd.current_miss} 期` },
              { label: '欲出指数', value: `${nd.desire_index}x`, accent: 'text-amber-300' },
              {
                label: galaxyEdgeMode === 'hot' ? '最热拍档' : '最冷拍档 (逆向视角)',
                value: (galaxyEdgeMode === 'hot' ? nd.top_hot_partners : nd.top_cold_partners)
                  .slice(0, 3)
                  .map((p) => String(p.number).padStart(2, '0'))
                  .join(' · '),
                accent: galaxyEdgeMode === 'hot' ? 'text-rose-300' : 'text-cyan-300',
              },
            ],
          }),
        }
        group.add(sphere)
        pickablesRef.current.push(sphere)

        // Pulsing orbital ring for selected, triplet-3rd, or deep overdue balls
        if (isSel || isThird || (!dimmed && nd.desire_index >= 1.85)) {
          const ringGeo = new THREE.TorusGeometry(radius * 1.48, 0.035, 10, 32)
          const ringMat = new THREE.MeshBasicMaterial({
            color: isSel ? 0xfbbf24 : isThird ? 0x34d399 : 0x818cf8,
            transparent: true,
            opacity: isSel || isThird ? 0.9 : 0.55,
          })
          const ring = new THREE.Mesh(ringGeo, ringMat)
          ring.position.set(nd.x, nd.y, nd.z)
          ring.lookAt(0, 0, 0)
          ring.userData = { pulseType: 'ring' }
          group.add(ring)
          pulseObjectsRef.current.push(ring)
        }

        // Crisp floating ball number sprite
        if (!dimmed) {
          const sp = makeTextSprite(
            String(nd.number).padStart(2, '0'),
            isSel ? '#fef08a' : isThird ? '#a7f3d0' : '#ffffff',
            isSel
              ? 'rgba(180, 83, 9, 0.85)'
              : isThird
                ? 'rgba(6, 95, 70, 0.85)'
                : 'rgba(5, 10, 24, 0.65)',
            28,
            isSel ? 0.98 : 0.78,
          )
          sp.position.set(nd.x, nd.y + radius + 0.42, nd.z)
          group.add(sp)
        }
      }
    }

    /* ══════════════════ SCENE 3: 3D PATTERN PHASE SPACE CUBE ══════════════════ */
    if (sceneMode === 'phase_cube') {
      const { axes, points, latest_beacon, prediction_beacon } = data.phase_cube
      const half = 6.0 // Cube spans [-6, +6] on all 3 axes

      const mapVal = (v: number, mn: number, mx: number) => {
        if (mx <= mn) return 0
        return ((v - mn) / (mx - mn)) * (half * 2) - half
      }
      const toVec = (sumV: number, spanV: number, acV: number) =>
        new THREE.Vector3(
          mapVal(sumV, axes.sum.min, axes.sum.max),
          mapVal(spanV, axes.span.min, axes.span.max),
          mapVal(acV, axes.ac.min, axes.ac.max),
        )

      // Outer wireframe cube + floor grid
      const outerGeo = new THREE.BoxGeometry(half * 2, half * 2, half * 2)
      const outerEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(outerGeo),
        new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.6 }),
      )
      group.add(outerEdges)

      const floorGrid = new THREE.GridHelper(half * 2, 12, 0x1e3a5f, 0x0f1c33)
      floorGrid.position.y = -half - 0.02
      group.add(floorGrid)

      // Axis labels
      const xLbl = makeTextSprite(`X: 和值 (${axes.sum.min}~${axes.sum.max})`, '#7dd3fc', 'rgba(8,18,38,0.88)', 26, 1.2)
      xLbl.position.set(0, -half - 0.8, half + 1.1)
      group.add(xLbl)

      const yLbl = makeTextSprite(`Y: 跨度 (${axes.span.min}~${axes.span.max})`, '#fde68a', 'rgba(8,18,38,0.88)', 26, 1.2)
      yLbl.position.set(-half - 1.6, 0, half + 0.6)
      group.add(yLbl)

      const zLbl = makeTextSprite(`Z: AC值 (${axes.ac.min}~${axes.ac.max})`, '#c4b5fd', 'rgba(8,18,38,0.88)', 26, 1.2)
      zLbl.position.set(half + 1.9, -half - 0.8, 0)
      group.add(zLbl)

      // Holographic P10 ~ P90 80% Core Zone Box
      if (showCoreBox) {
        const cMin = toVec(axes.sum.p10, axes.span.p10, axes.ac.p10)
        const cMax = toVec(axes.sum.p90, axes.span.p90, axes.ac.p90)
        const size = new THREE.Vector3(
          Math.max(0.4, cMax.x - cMin.x),
          Math.max(0.4, cMax.y - cMin.y),
          Math.max(0.4, cMax.z - cMin.z),
        )
        const center = cMin.clone().add(cMax).multiplyScalar(0.5)
        const coreGeo = new THREE.BoxGeometry(size.x, size.y, size.z)

        const coreFill = new THREE.Mesh(
          coreGeo,
          new THREE.MeshBasicMaterial({
            color: 0x06b6d4,
            transparent: true,
            opacity: 0.07,
            depthWrite: false,
          }),
        )
        coreFill.position.copy(center)
        group.add(coreFill)

        const coreWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(coreGeo),
          new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55 }),
        )
        coreWire.position.copy(center)
        group.add(coreWire)

        const coreTag = makeTextSprite(
          `核心常态区 (${data.phase_cube.core_coverage_pct}% 落入)`,
          '#67e8f9',
          'rgba(8, 30, 54, 0.88)',
          22,
          1.05,
        )
        coreTag.position.set(center.x, cMax.y + 0.65, center.z)
        group.add(coreTag)
      }

      // Historical draw scatter points
      const ptGeo = new THREE.SphereGeometry(0.18, 12, 12)
      const totalPts = Math.max(points.length - 1, 1)

      points.forEach((pt, idx) => {
        const pos = toVec(pt.sum_val, pt.span_val, pt.ac_val)
        const isLatest = latest_beacon?.draw_number === pt.draw_number
        const isSelected = selectedPhasePoint?.draw_number === pt.draw_number
        const recency = idx / totalPts // 0=oldest .. 1=newest

        let hex: number
        if (isLatest) {
          hex = 0xf43f5e
        } else if (isSelected) {
          hex = 0xfbbf24
        } else if (phaseColorBy === 'recency') {
          const c = new THREE.Color(0x334155).lerp(new THREE.Color(0x38bdf8), recency)
          hex = c.getHex()
        } else {
          // Odd/even balance coloring
          const oddRatio = pt.odd_count / data.front_pick
          if (Math.abs(oddRatio - 0.5) <= 0.17) hex = 0x10b981 // balanced
          else if (oddRatio > 0.5) hex = 0xf59e0b // odd heavy
          else hex = 0x818cf8 // even heavy
        }

        const scale = isLatest ? 2.1 : isSelected ? 1.9 : 0.75 + recency * 0.55
        const mat = new THREE.MeshStandardMaterial({
          color: hex,
          emissive: new THREE.Color(hex),
          emissiveIntensity: isLatest || isSelected ? 0.75 : 0.22,
          roughness: 0.3,
          transparent: !isLatest && !isSelected,
          opacity: isLatest || isSelected ? 1.0 : 0.35 + recency * 0.55,
        })
        const sphere = new THREE.Mesh(ptGeo, mat)
        sphere.position.copy(pos)
        sphere.scale.set(scale, scale, scale)
        sphere.userData = {
          kind: 'phase_point',
          point: pt,
          baseScale: sphere.scale.clone(),
          hoverBuilder: () => ({
            title: `第 ${pt.draw_number} 期 (${pt.draw_date})`,
            subtitle: pt.in_core ? '位于核心常态区' : '位于边缘偏态区',
            metrics: [
              { label: '前区开奖', value: pt.front.map((n) => String(n).padStart(2, '0')).join(' ') },
              { label: '和值 / 跨度 / AC', value: `${pt.sum_val} / ${pt.span_val} / ${pt.ac_val}`, accent: 'text-cyan-300' },
              { label: '奇偶 / 三区', value: `${pt.odd_even} · ${pt.zone_ratio}` },
            ],
          }),
        }
        group.add(sphere)
        pickablesRef.current.push(sphere)
      })

      // Last-5 draws comet trajectory line
      if (points.length >= 2) {
        const recent5 = points.slice(-5)
        const trailPts = recent5.map((p) => toVec(p.sum_val, p.span_val, p.ac_val))
        const trailGeo = new THREE.BufferGeometry().setFromPoints(trailPts)
        group.add(
          new THREE.Line(
            trailGeo,
            new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.85 }),
          ),
        )
      }

      // Helper to render a beacon diamond + vertical floor drop line
      const addBeacon = (
        vec: THREE.Vector3,
        colorHex: number,
        labelText: string,
        labelColor: string,
        hoverInfoObj: Omit<HoverInfo, 'x' | 'y'>,
      ) => {
        const dia = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.48, 0),
          new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: new THREE.Color(colorHex),
            emissiveIntensity: 0.72,
            roughness: 0.2,
            metalness: 0.4,
          }),
        )
        dia.position.copy(vec)
        dia.userData = {
          pulseType: 'diamond',
          baseY: vec.y,
          baseScale: dia.scale.clone(),
          hoverBuilder: () => hoverInfoObj,
        }
        group.add(dia)
        pulseObjectsRef.current.push(dia)
        pickablesRef.current.push(dia)

        // Drop line to cube floor
        const dropGeo = new THREE.BufferGeometry().setFromPoints([
          vec,
          new THREE.Vector3(vec.x, -half, vec.z),
        ])
        group.add(
          new THREE.Line(
            dropGeo,
            new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.6 }),
          ),
        )

        const lbl = makeTextSprite(labelText, labelColor, 'rgba(6, 12, 28, 0.9)', 24, 1.0)
        lbl.position.set(vec.x, vec.y + 0.95, vec.z)
        group.add(lbl)
      }

      // Pulsing ring on Latest Draw
      if (latest_beacon) {
        const lv = toVec(latest_beacon.sum_val, latest_beacon.span_val, latest_beacon.ac_val)
        const lRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.65, 0.045, 10, 32),
          new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.9 }),
        )
        lRing.position.copy(lv)
        lRing.userData = { pulseType: 'ring' }
        group.add(lRing)
        pulseObjectsRef.current.push(lRing)

        const lTag = makeTextSprite(`最新 ${latest_beacon.draw_number}`, '#fda4af', 'rgba(76, 5, 25, 0.88)', 22, 0.95)
        lTag.position.set(lv.x, lv.y + 0.9, lv.z)
        group.add(lTag)
      }

      // Live Fusion Prediction Beacon (Emerald Diamond)
      const pv = toVec(prediction_beacon.sum_val, prediction_beacon.span_val, prediction_beacon.ac_val)
      addBeacon(
        pv,
        0x10b981,
        `融合推演 ${prediction_beacon.target_issue}`,
        '#6ee7b7',
        {
          title: `下期融合推演信标 · 第 ${prediction_beacon.target_issue} 期`,
          subtitle: prediction_beacon.in_core ? '✅ 精准落入历史核心常态盒' : '⚠️ 位于核心盒边缘偏态区',
          metrics: [
            { label: '推演前区', value: prediction_beacon.front.map((n) => String(n).padStart(2, '0')).join(' ') },
            { label: '和值 / 跨度 / AC', value: `${prediction_beacon.sum_val} / ${prediction_beacon.span_val} / ${prediction_beacon.ac_val}`, accent: 'text-emerald-300' },
            { label: '奇偶 / 三区', value: `${prediction_beacon.odd_even} · ${prediction_beacon.zone_ratio}` },
          ],
        },
      )

      // Custom User Ticket Beacon (Golden Diamond)
      if (customBeacon) {
        const cv = toVec(customBeacon.sum_val, customBeacon.span_val, customBeacon.ac_val)
        addBeacon(
          cv,
          0xfbbf24,
          '我的自选验号',
          '#fde68a',
          {
            title: '自定义验号信标',
            subtitle: customBeacon.in_core ? '✅ 命中 80% 历史常态核心盒' : '⚠️ 偏离常态区间（属极端组合）',
            metrics: [
              { label: '自选前区', value: customBeacon.front.map((n) => String(n).padStart(2, '0')).join(' ') },
              { label: '和值 / 跨度 / AC', value: `${customBeacon.sum_val} / ${customBeacon.span_val} / ${customBeacon.ac_val}`, accent: 'text-amber-300' },
            ],
          },
        )
      }
    }
  }, [
    data,
    mode,
    sceneMode,
    terrainZone,
    terrainMetric,
    selectedTerrainNum,
    galaxyEdgeMode,
    galaxyEdgeLimit,
    selectedGalaxyNums,
    galaxyTripletThirds,
    phaseColorBy,
    showCoreBox,
    customBeacon,
    selectedPhasePoint,
  ])

  return (
    <div className="relative h-full w-full select-none overflow-hidden rounded-2xl bg-[#040712]">
      <div ref={mountRef} className="h-full w-full touch-none" />

      {/* Floating Precision Raycast Hover HUD */}
      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 w-60 rounded-xl border border-cyan-400/40 bg-slate-950/92 p-3 text-xs shadow-2xl backdrop-blur-md"
          style={{
            left: Math.min(hoverInfo.x + 16, (mountRef.current?.clientWidth || 700) - 252),
            top: Math.max(12, Math.min(hoverInfo.y - 12, (mountRef.current?.clientHeight || 500) - 160)),
          }}
        >
          <div className="font-bold text-white">{hoverInfo.title}</div>
          {hoverInfo.subtitle && (
            <div className="mt-0.5 text-[10px] text-cyan-300">{hoverInfo.subtitle}</div>
          )}
          <div className="mt-2 space-y-1 border-t border-slate-800 pt-1.5">
            {hoverInfo.metrics.map((m) => (
              <div key={m.label} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400">{m.label}</span>
                <span className={`font-mono font-semibold ${m.accent ?? 'text-slate-100'}`}>
                  {m.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
