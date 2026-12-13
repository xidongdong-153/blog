import { clamp, createBackdropSeed, createRandom, smoothstep } from './backdrop-noise'

interface Point {
  x: number
  y: number
}

type CrackKind = 'ray' | 'branch' | 'bridge' | 'trail'

interface CrackPolyline {
  points: Point[]
  cumLengths: Float64Array
  totalLength: number
  baseWidth: number
  phase: number
  kind: CrackKind
  angle: number
  startReveal: number
  targetReveal: number
  currentReveal: number
  animStartMs: number
  animDurationMs: number
  healScale: number
  healJitter: number
  parentRayIndex: number
  attachArcRatio: number
  bridgeRayAIndex: number
  bridgeRayBIndex: number
  bridgeRatioA: number
  bridgeRatioB: number
  healDustStage: 0 | 1 | 2
}

interface SpallFacet {
  vertices: Point[]
  depth: number
  centerDist: number
  appearStartMs: number
  appearDurationMs: number
  progress: number
  healScale: number
}

interface FractureSite {
  id: number
  x: number
  y: number
  hits: number
  lastHitMs: number
  holdMs: number
  healMs: number
  healOverrideStartMs: number | null
  healProgress: number
  pitRadius: number
  baseAngle: number
  rays: CrackPolyline[]
  branches: CrackPolyline[]
  bridges: CrackPolyline[]
  spalls: SpallFacet[]
  tear?: { startedAt: number; strength: number }
}

interface ShockTick {
  angle: number
  innerScale: number
  outerScale: number
  width: number
}

interface ImpactShockwave {
  x: number
  y: number
  startMs: number
  durationMs: number
  startRadius: number
  endRadius: number
  intensity: number
  ringRadii: Float64Array
  ticks: ShockTick[]
}

interface ImpactParticle {
  x: number
  y: number
  vx: number
  vy: number
  gravity: number
  drag: number
  size: number
  alpha: number
  age: number
  life: number
  kind: 'mist' | 'grain' | 'chip'
  tone: 0 | 1 | 2
  phase: number
  angle: number
  spin: number
  chipRadii?: Float64Array
  chipAngles?: Float64Array
}

interface TremorState {
  startMs: number
  durationMs: number
  amplitude: number
  freqX: number
  freqY: number
  phaseX: number
  phaseY: number
  offsetX: number
  offsetY: number
}

export interface RockImpactStepResult {
  /** 是否仍有未落定的裂纹伸展、微震、冲击波、粒子或正在愈合的站点，需继续下一帧 RAF。 */
  needsNextFrame: boolean
  /** 若无需继续 RAF，距离最早一个站点开始愈合的延迟毫秒数；无站点时为 null。 */
  nextWakeDelayMs: number | null
  /** 背景裂纹层是否发生变化（伸展、微震、愈合或清理），需要重绘背景画布。 */
  cracksDirty: boolean
  /** 瞬态冲击与落灰层是否仍有需要渲染或刚清空的变化。 */
  hasActiveEffects: boolean
}

export interface RockImpactEngine {
  /** 在屏幕视口坐标 (x, y) 处敲击一次岩石；同处连敲会逐步深化裂纹并震落积灰。 */
  strike: (x: number, y: number, now: number) => void
  /** 长按时从敲击点向周围续裂，拖动时按路程追加主缝与侧枝，松手后从末端向起点愈合。 */
  beginTear: (x: number, y: number, now: number) => void
  pullTear: (x: number, y: number, now: number) => void
  endTear: (now: number) => void
  /** 推进裂纹生长、微震、冲击波、粒子与由外向内愈合计时。 */
  step: (dtSeconds: number, now: number) => RockImpactStepResult
  /** 在背景画布绘制所有现存裂纹、微凿痕与石面起伏。 */
  renderCracks: (canvas: HTMLCanvasElement, dark: boolean, width: number, height: number, dpr: number) => void
  /** 在前景瞬态画布绘制敲击冲击波、迸发碎石屑与下落石粉。 */
  renderEffects: (canvas: HTMLCanvasElement, dark: boolean, width: number, height: number, dpr: number) => void
  /** 当前是否仍有可见或残留的裂纹站点。 */
  hasCracks: () => boolean
  /** 立即清空所有裂纹、冲击波与粒子。 */
  clear: () => void
  /** 释放离屏贴图与内存状态。 */
  dispose: () => void
}

type ParticleRgb = readonly [number, number, number]

const VEIN_STRENGTH = 0.3
const MAX_CANVAS_PIXELS = 3_000_000
const MAX_SITES = 10
const MAX_PARTICLES = 260
const EVICT_HEAL_MS = 1600
const MAX_RAYS_PER_SITE = 9
const MAX_BRANCHES_PER_SITE = 16
const MAX_BRIDGES_PER_SITE = 12
const MAX_SPALLS_PER_SITE = 7
const TRAIL_STEP = 16
const MAX_TRAIL_POINTS = 1025

// 与 rock-texture.ts 保持完全一致的矿物粉尘色板
const LIGHT_PARTICLE_RGB: readonly [ParticleRgb, ParticleRgb, ParticleRgb] = [
  [104, 100, 88],
  [125, 120, 107],
  [152, 147, 132],
]
const DARK_PARTICLE_RGB: readonly [ParticleRgb, ParticleRgb, ParticleRgb] = [
  [163, 183, 166],
  [133, 153, 138],
  [100, 118, 105],
]

const INITIAL_SAMPLE_CAPACITY = 256
let sampleBufX = new Float64Array(INITIAL_SAMPLE_CAPACITY)
let sampleBufY = new Float64Array(INITIAL_SAMPLE_CAPACITY)
let sampleBufT = new Float64Array(INITIAL_SAMPLE_CAPACITY)

function ensureSampleCapacity(needed: number) {
  if (needed <= sampleBufX.length) return
  const nextSize = Math.max(needed, sampleBufX.length * 2)
  sampleBufX = new Float64Array(nextSize)
  sampleBufY = new Float64Array(nextSize)
  sampleBufT = new Float64Array(nextSize)
}

function computeCanvasMetrics(width: number, height: number, rawDpr: number) {
  const safeDpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1
  const clampedDpr = Math.min(
    Math.max(1, safeDpr),
    2,
    4096 / Math.max(1, width),
    4096 / Math.max(1, height),
    Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height)),
  )
  return {
    dpr: clampedDpr,
    canvasWidth: Math.max(1, Math.floor(width * clampedDpr)),
    canvasHeight: Math.max(1, Math.floor(height * clampedDpr)),
  }
}

function syncCanvasSize(
  canvas: HTMLCanvasElement,
  canvasWidth: number,
  canvasHeight: number,
): CanvasRenderingContext2D | null {
  if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
    canvas.width = canvasWidth
    canvas.height = canvasHeight
  }
  return canvas.getContext('2d')
}

function createDustSprite([r, g, b]: ParticleRgb, soft: boolean): HTMLCanvasElement {
  const size = soft ? 24 : 10
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half)
  if (soft) {
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`)
    grad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, 0.52)`)
    grad.addColorStop(0.62, `rgba(${r}, ${g}, ${b}, 0.14)`)
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
  } else {
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`)
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.65)`)
    grad.addColorStop(0.8, `rgba(${r}, ${g}, ${b}, 0.14)`)
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  return canvas
}

function fractureLine(start: Point, end: Point, amplitude: number, depth: number, random: () => number): Point[] {
  const points: Point[] = [start]
  const split = (a: Point, b: Point, level: number, spread: number) => {
    if (level <= 0) {
      points.push(b)
      return
    }
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = Math.hypot(dx, dy) || 1
    const fraction = 0.36 + random() * 0.28
    const offset = (random() - 0.5) * spread
    const middle: Point = {
      x: a.x + dx * fraction - (dy / length) * offset,
      y: a.y + dy * fraction + (dx / length) * offset,
    }
    split(a, middle, level - 1, spread * 0.52)
    split(middle, b, level - 1, spread * 0.52)
  }
  split(start, end, depth, amplitude)
  return points
}

function computeArcLengths(points: Point[]): { cumLengths: Float64Array; totalLength: number } {
  const cumLengths = new Float64Array(points.length)
  let total = 0
  cumLengths[0] = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    cumLengths[i] = total
  }
  return { cumLengths, totalLength: Math.max(1e-3, total) }
}

function arcRatioToIndexT(cumLengths: Float64Array, totalLength: number, s: number): number {
  if (s <= 0) return 0
  if (s >= 1) return 1
  const lastIdx = cumLengths.length - 1
  if (lastIdx <= 0) return s
  const target = s * totalLength
  let lo = 0
  let hi = lastIdx
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cumLengths[mid] < target) lo = mid
    else hi = mid
  }
  const segLen = cumLengths[hi] - cumLengths[lo]
  const frac = segLen > 1e-6 ? clamp((target - cumLengths[lo]) / segLen, 0, 1) : 0
  return (lo + frac) / lastIdx
}

function samplePointAt(points: Point[], t: number): { x: number; y: number; nx: number; ny: number } {
  const n = points.length - 1
  if (n <= 0) {
    const p = points[0] ?? { x: 0, y: 0 }
    return { x: p.x, y: p.y, nx: 0, ny: 1 }
  }
  const exact = clamp(t, 0, 1) * n
  const idx = Math.min(n - 1, Math.floor(exact))
  const frac = exact - idx
  const p0 = points[idx]
  const p1 = points[idx + 1]
  const dx = p1.x - p0.x
  const dy = p1.y - p0.y
  const len = Math.hypot(dx, dy)
  return {
    x: p0.x + dx * frac,
    y: p0.y + dy * frac,
    nx: len > 1e-6 ? -dy / len : 0,
    ny: len > 1e-6 ? dx / len : 1,
  }
}

function sampleSubPath(points: Point[], endT: number): number {
  const n = points.length - 1
  if (n <= 0 || endT <= 1e-4) return 0

  ensureSampleCapacity(points.length + 2)
  if (endT >= 1) {
    const count = points.length
    for (let i = 0; i < count; i++) {
      sampleBufX[i] = points[i].x
      sampleBufY[i] = points[i].y
      sampleBufT[i] = i / n
    }
    return count
  }

  const endExact = clamp(endT, 0, 1) * n
  if (endExact <= 1e-4) return 0

  let count = 0
  const lastInterior = Math.floor(endExact)
  for (let i = 0; i <= lastInterior && count < sampleBufX.length - 1; i++) {
    sampleBufX[count] = points[i].x
    sampleBufY[count] = points[i].y
    sampleBufT[count] = i / n
    count++
  }

  const frac = endExact - lastInterior
  if (frac > 1e-4 && lastInterior < n && count < sampleBufX.length) {
    const p0 = points[lastInterior]
    const p1 = points[lastInterior + 1]
    sampleBufX[count] = p0.x + (p1.x - p0.x) * frac
    sampleBufY[count] = p0.y + (p1.y - p0.y) * frac
    sampleBufT[count] = endT
    count++
  }
  return count
}

const SNAP_EXPONENT = 2.45

function evalSnapCurve(u: number): number {
  if (u <= 0) return 0
  if (u >= 1) return 1
  return 1 - (1 - u) ** SNAP_EXPONENT
}

function computeHoldDurationMs(hits: number): number {
  return clamp(4500 + (hits - 1) * 1450, 4500, 11000)
}

function computeHealDurationMs(hits: number): number {
  return clamp(2000 + (hits - 1) * 300, 2000, 3200)
}

function phaseToJitter(phase: number): number {
  // 将随机 phase 映射到 [-0.05, 0.05] 错峰区间，避免射线齐步回缩
  return (((phase * 1.37) % 1) - 0.5) * 0.1
}

function pickWidestGapAngle(rays: CrackPolyline[], baseAngle: number, random: () => number): number {
  if (rays.length === 0) return baseAngle + (random() - 0.5) * 0.4
  const sorted = rays.map((r) => ((r.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b)
  let bestGap = -1
  let bestMid = baseAngle
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]
    const next = i === sorted.length - 1 ? sorted[0] + Math.PI * 2 : sorted[i + 1]
    const gap = next - cur
    if (gap > bestGap) {
      bestGap = gap
      bestMid = cur + gap * (0.38 + random() * 0.24)
    }
  }
  return bestMid
}

function createRayCrack(
  site: FractureSite,
  angle: number,
  targetReveal: number,
  now: number,
  random: () => number,
): CrackPolyline {
  const totalDist = 95 + random() * 70
  const startOffset = 2 + random() * 3
  const start: Point = {
    x: site.x + Math.cos(angle) * startOffset,
    y: site.y + Math.sin(angle) * startOffset,
  }
  const end: Point = {
    x: site.x + Math.cos(angle) * totalDist,
    y: site.y + Math.sin(angle) * totalDist,
  }
  const points = fractureLine(start, end, 22 + random() * 20, 6, random)
  return createMainCrack('ray', points, angle, targetReveal, now, random)
}

function createMainCrack(
  kind: 'ray' | 'trail',
  points: Point[],
  angle: number,
  targetReveal: number,
  now: number,
  random: () => number,
): CrackPolyline {
  const { cumLengths, totalLength } = computeArcLengths(points)
  const phase = random() * 9
  return {
    points,
    cumLengths,
    totalLength,
    baseWidth: kind === 'trail' ? 2.55 : 0.75 + random() * 0.55,
    phase,
    kind,
    angle,
    startReveal: 0,
    targetReveal,
    currentReveal: kind === 'trail' ? 1 : 0,
    animStartMs: now,
    animDurationMs: 110 + random() * 60,
    healScale: 1,
    healJitter: phaseToJitter(phase),
    parentRayIndex: -1,
    attachArcRatio: 0,
    bridgeRayAIndex: -1,
    bridgeRayBIndex: -1,
    bridgeRatioA: 0,
    bridgeRatioB: 0,
    healDustStage: 0,
  }
}

function createBranchCrack(
  parent: CrackPolyline,
  parentRayIndex: number,
  rawAttachRatio: number,
  sideSign: number,
  now: number,
  random: () => number,
): CrackPolyline {
  const isTrail = parent.kind === 'trail'
  const attachArcRatio = isTrail
    ? rawAttachRatio
    : clamp(rawAttachRatio, 0.12, Math.max(0.14, parent.targetReveal * 0.85))
  const t = arcRatioToIndexT(parent.cumLengths, parent.totalLength, attachArcRatio)
  const origin = samplePointAt(parent.points, t)
  const tangentAngle = isTrail ? Math.atan2(-origin.nx, origin.ny) : Math.atan2(origin.ny, -origin.nx)
  const branchAngle = tangentAngle + sideSign * (0.42 + random() * 0.56)
  const length = 26 + random() * 44
  const end: Point = {
    x: origin.x + Math.cos(branchAngle) * length,
    y: origin.y + Math.sin(branchAngle) * length,
  }
  const points = fractureLine(
    { x: origin.x, y: origin.y },
    end,
    length * (isTrail ? 0.36 : 0.28),
    isTrail ? 4 : 5,
    random,
  )
  const { cumLengths, totalLength } = computeArcLengths(points)
  const phase = random() * 9
  return {
    points,
    cumLengths,
    totalLength,
    baseWidth: clamp(parent.baseWidth * (0.32 + random() * 0.24), 0.26, 0.65),
    phase,
    kind: 'branch',
    angle: branchAngle,
    startReveal: 0,
    targetReveal: 0.82 + random() * 0.18,
    currentReveal: 0,
    animStartMs: now + random() * 32,
    animDurationMs: 120 + random() * 75,
    healScale: 1,
    healJitter: phaseToJitter(phase),
    parentRayIndex,
    attachArcRatio,
    bridgeRayAIndex: -1,
    bridgeRayBIndex: -1,
    bridgeRatioA: 0,
    bridgeRatioB: 0,
    healDustStage: 0,
  }
}

function createBridgeCrack(
  rayA: CrackPolyline,
  bridgeRayAIndex: number,
  rayB: CrackPolyline,
  bridgeRayBIndex: number,
  ringRatio: number,
  now: number,
  random: () => number,
): CrackPolyline {
  const bridgeRatioA = clamp(ringRatio + (random() - 0.5) * 0.12, 0.16, Math.max(0.18, rayA.targetReveal * 0.85))
  const bridgeRatioB = clamp(ringRatio + (random() - 0.5) * 0.12, 0.16, Math.max(0.18, rayB.targetReveal * 0.85))
  const ptA = samplePointAt(rayA.points, arcRatioToIndexT(rayA.cumLengths, rayA.totalLength, bridgeRatioA))
  const ptB = samplePointAt(rayB.points, arcRatioToIndexT(rayB.cumLengths, rayB.totalLength, bridgeRatioB))
  const dist = Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y)
  const points = fractureLine({ x: ptA.x, y: ptA.y }, { x: ptB.x, y: ptB.y }, Math.min(24, dist * 0.24), 4, random)
  const { cumLengths, totalLength } = computeArcLengths(points)
  const phase = random() * 9
  return {
    points,
    cumLengths,
    totalLength,
    baseWidth: 0.34 + random() * 0.26,
    phase,
    kind: 'bridge',
    angle: Math.atan2(ptB.y - ptA.y, ptB.x - ptA.x),
    startReveal: 0,
    targetReveal: 1,
    currentReveal: 0,
    animStartMs: now + 18 + random() * 38,
    animDurationMs: 105 + random() * 75,
    healScale: 1,
    healJitter: phaseToJitter(phase),
    parentRayIndex: -1,
    attachArcRatio: 0,
    bridgeRayAIndex,
    bridgeRayBIndex,
    bridgeRatioA,
    bridgeRatioB,
    healDustStage: 0,
  }
}

function createSpallFacet(
  site: FractureSite,
  minRadius: number,
  maxRadius: number,
  now: number,
  random: () => number,
): SpallFacet {
  const centerAngle = random() * Math.PI * 2
  const centerDist = minRadius + random() * (maxRadius - minRadius)
  const cx = site.x + Math.cos(centerAngle) * centerDist
  const cy = site.y + Math.sin(centerAngle) * centerDist
  const sides = random() < 0.45 ? 3 : random() < 0.78 ? 4 : 5
  const rx = 5 + random() * 8
  const ry = 4 + random() * 6.5
  const vertices: Point[] = []
  for (let i = 0; i < sides; i++) {
    const a = centerAngle + (i / sides) * Math.PI * 2 + (random() - 0.5) * 0.45
    const rScale = 0.68 + random() * 0.56
    vertices.push({
      x: cx + Math.cos(a) * rx * rScale,
      y: cy + Math.sin(a) * ry * rScale,
    })
  }
  return {
    vertices,
    depth: 0.65 + random() * 0.45,
    centerDist,
    appearStartMs: now,
    appearDurationMs: 120 + random() * 60,
    progress: 0,
    healScale: 1,
  }
}

function computeTipGrowthScale(
  progress: number,
  distFromTip: number,
  maxTipSpan: number,
  tipRate: number,
  openSpan: number,
): number {
  if (progress >= 1) return 1
  const tipSpan = Math.min(maxTipSpan, progress * tipRate)
  const settleBlend = progress <= 0.78 ? 0 : (progress - 0.78) / 0.22
  const rawTip = tipSpan > 0 ? Math.min(1, (distFromTip / tipSpan) ** 0.55) : 1
  const rawOpen = 0.55 + 0.45 * Math.min(1, distFromTip / openSpan)
  const rawScale = rawTip * rawOpen
  return rawScale + (1 - rawScale) * settleBlend
}

function fillCrackPolygon(
  ctx: CanvasRenderingContext2D,
  crack: CrackPolyline,
  visibleReveal: number,
  count: number,
  endT: number,
  widthScale: number,
  offsetX: number,
  offsetY: number,
  color: string,
  alpha: number,
  isHighlight: boolean,
) {
  if (count < 2 || alpha <= 0.002) return
  const spanDx = sampleBufX[count - 1] - sampleBufX[0]
  const spanDy = sampleBufY[count - 1] - sampleBufY[0]
  const spanLen = Math.hypot(spanDx, spanDy)
  const fallbackNx = spanLen > 1e-6 ? -spanDy / spanLen : 0
  const fallbackNy = spanLen > 1e-6 ? spanDx / spanLen : 1
  const healing = crack.healScale < 0.999
  const settling = healing || visibleReveal < crack.targetReveal - 1e-4
  const localGrowth = healing
    ? clamp(crack.healScale, 0, 1)
    : crack.targetReveal > 1e-4
      ? clamp(crack.currentReveal / crack.targetReveal, 0, 1)
      : 1

  // 愈合阶段：暗缝先收窄合拢，受光微棱略慢一拍抚平
  const healWidthFactor = healing
    ? isHighlight
      ? 0.45 + 0.55 * crack.healScale ** 0.5
      : 0.28 + 0.72 * crack.healScale ** 0.65
    : 1
  const healAlphaFactor = healing ? crack.healScale ** (isHighlight ? 0.42 : 0.65) : 1

  ctx.beginPath()
  for (let side = 0; side < 2; side++) {
    for (let j = 0; j < count; j++) {
      const i = side ? count - 1 - j : j
      const prevIdx = Math.max(0, i - 1)
      const nextIdx = Math.min(count - 1, i + 1)
      const dx = sampleBufX[nextIdx] - sampleBufX[prevIdx]
      const dy = sampleBufY[nextIdx] - sampleBufY[prevIdx]
      const length = Math.hypot(dx, dy)
      const nx = length > 1e-6 ? -dy / length : fallbackNx
      const ny = length > 1e-6 ? dx / length : fallbackNy

      const t = sampleBufT[i]
      const localRatio = endT > 1e-4 ? clamp(t / endT, 0, 1) : 1
      let taper = 1
      if (crack.kind === 'trail') {
        // 仅在当前裂尖收细，已经画出的部分不随轨迹加长而重新变形。
        taper = 0.25 + 0.75 * Math.min(1, (count - 1 - i) / 5)
      } else if (crack.kind === 'bridge') {
        taper = Math.sin(localRatio * Math.PI) ** 0.55
      } else if (crack.kind === 'branch') {
        taper = (1 - localRatio * 0.94) ** 0.65
      } else {
        taper = (1 - localRatio * 0.9) ** 0.65
      }

      const growthScale = settling ? computeTipGrowthScale(localGrowth, Math.max(0, endT - t), 0.1, 0.35, 0.18) : 1
      const wave = crack.kind === 'trail' ? sampleBufX[i] * 0.16 + sampleBufY[i] * 0.22 : t * 42
      const grain = crack.kind === 'trail' ? sampleBufY[i] * 0.47 - sampleBufX[i] * 0.59 : t * 137
      const variation = 0.65 + 0.2 * Math.sin(wave + crack.phase) + 0.15 * Math.sin(grain + crack.phase * 2)
      const halfWidth = crack.baseWidth * taper * variation * growthScale * widthScale * healWidthFactor
      const normal = (side ? -1 : 1) * halfWidth
      const x = sampleBufX[i] + nx * normal + offsetX
      const y = sampleBufY[i] + ny * normal + offsetY
      if (side === 0 && j === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.globalAlpha = alpha * healAlphaFactor * VEIN_STRENGTH
  ctx.fill()
}

/**
 * 创建全站敲击与拖裂岩石的 Canvas 引擎。
 * 裂纹细度、明暗双通道描边与矿物粉尘色板严格对齐全站岩石细纹（rock-texture.ts）；
 * 同一处多次敲击会沿分形折线逐步延伸、长出分支与环向横裂并伴随敲击应力与落灰，
 * 停留结束后从外圈横裂与分叉向主脉及击打中心逐层「由外到内」收拢愈合至无痕，
 * 静止停留时停止动画循环并由调用方以单次定时器唤醒愈合，保持静置零耗电。
 */
export function createRockImpactEngine(seed = createBackdropSeed()): RockImpactEngine {
  const rand = createRandom(seed + 4219)
  const particleRand = createRandom(seed + 9871)
  const sites: FractureSite[] = []
  const shockwaves: ImpactShockwave[] = []
  const particles: ImpactParticle[] = []
  const lightMistSprites = LIGHT_PARTICLE_RGB.map((rgb) => createDustSprite(rgb, true))
  const lightGrainSprites = LIGHT_PARTICLE_RGB.map((rgb) => createDustSprite(rgb, false))
  const darkMistSprites = DARK_PARTICLE_RGB.map((rgb) => createDustSprite(rgb, true))
  const darkGrainSprites = DARK_PARTICLE_RGB.map((rgb) => createDustSprite(rgb, false))

  let nextSiteId = 1
  let disposed = false
  let cracksDirty = false
  let effectsActivePrev = false
  let activeTear: { site: FractureSite; line: CrackPolyline; nextFork: number; side: number } | null = null
  const tremor: TremorState = {
    startMs: 0,
    durationMs: 0,
    amplitude: 0,
    freqX: 62,
    freqY: 79,
    phaseX: 0,
    phaseY: 0,
    offsetX: 0,
    offsetY: 0,
  }

  const pushParticle = (particle: ImpactParticle) => {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift()
    }
    particles.push(particle)
  }

  const spawnMist = (x: number, y: number, speedScale: number) => {
    const angle = particleRand() * Math.PI * 2
    const speed = (14 + particleRand() * 34) * speedScale
    const toneRoll = particleRand()
    const tone: 0 | 1 | 2 = toneRoll < 0.35 ? 0 : toneRoll < 0.72 ? 1 : 2
    pushParticle({
      x: x + (particleRand() - 0.5) * 8,
      y: y + (particleRand() - 0.5) * 6,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.55 - 12 - particleRand() * 14,
      gravity: 16 + particleRand() * 22,
      drag: 3.4,
      size: 4.5 + particleRand() * 5.2,
      alpha: 0.08 + particleRand() * 0.07,
      age: 0,
      life: 0.75 + particleRand() * 0.6,
      kind: 'mist',
      tone,
      phase: particleRand() * Math.PI * 2,
      angle: 0,
      spin: 0,
    })
  }

  const spawnGrain = (x: number, y: number, burstSpeed: number) => {
    const angle = particleRand() * Math.PI * 2
    const speed = (10 + particleRand() * 48) * burstSpeed
    const toneRoll = particleRand()
    const tone: 0 | 1 | 2 = toneRoll < 0.35 ? 0 : toneRoll < 0.72 ? 1 : 2
    pushParticle({
      x: x + (particleRand() - 0.5) * 6,
      y: y + (particleRand() - 0.5) * 6,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.6 - 16 - particleRand() * 24,
      gravity: 65 + particleRand() * 70,
      drag: 2.2,
      size: 0.95 + particleRand() * 1.15,
      alpha: 0.22 + particleRand() * 0.2,
      age: 0,
      life: 0.65 + particleRand() * 0.6,
      kind: 'grain',
      tone,
      phase: particleRand() * Math.PI * 2,
      angle: 0,
      spin: 0,
    })
  }

  const spawnHealDust = (x: number, y: number) => {
    const isMist = particleRand() < 0.45
    const toneRoll = particleRand()
    const tone: 0 | 1 | 2 = toneRoll < 0.35 ? 0 : toneRoll < 0.72 ? 1 : 2
    pushParticle({
      x: x + (particleRand() - 0.5) * 4,
      y: y + (particleRand() - 0.5) * 4,
      vx: (particleRand() - 0.5) * 10,
      vy: -6 - particleRand() * 10,
      gravity: isMist ? 6 + particleRand() * 8 : 26 + particleRand() * 22,
      drag: 3.6,
      size: isMist ? 3.2 + particleRand() * 2.8 : 0.75 + particleRand() * 0.7,
      alpha: isMist ? 0.045 + particleRand() * 0.04 : 0.1 + particleRand() * 0.08,
      age: 0,
      life: 0.55 + particleRand() * 0.45,
      kind: isMist ? 'mist' : 'grain',
      tone,
      phase: particleRand() * Math.PI * 2,
      angle: 0,
      spin: 0,
    })
  }

  const spawnChip = (x: number, y: number, impulse: number) => {
    const angle = -Math.PI / 2 + (particleRand() - 0.5) * Math.PI * 1.45
    const speed = (38 + particleRand() * 92) * impulse
    const sides = particleRand() < 0.45 ? 3 : particleRand() < 0.8 ? 4 : 5
    const chipRadii = new Float64Array(sides)
    const chipAngles = new Float64Array(sides)
    const chipScale = activeTear ? 1.35 : 1
    const baseSize = (1.1 + particleRand()) * chipScale
    for (let i = 0; i < sides; i++) {
      chipAngles[i] = (i / sides) * Math.PI * 2 + (particleRand() - 0.5) * 0.35
      chipRadii[i] = baseSize * (0.62 + particleRand() * 0.65)
    }
    const toneRoll = particleRand()
    const tone: 0 | 1 | 2 = toneRoll < 0.4 ? 0 : toneRoll < 0.78 ? 1 : 2
    pushParticle({
      x: x + (particleRand() - 0.5) * 6,
      y: y + (particleRand() - 0.5) * 4,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 18,
      gravity: 190 + particleRand() * 130,
      drag: 1.15,
      size: baseSize,
      alpha: (0.36 + particleRand() * 0.16) * chipScale,
      age: 0,
      life: 0.5 + particleRand() * 0.45,
      kind: 'chip',
      tone,
      phase: particleRand() * Math.PI * 2,
      angle: particleRand() * Math.PI * 2,
      spin: (particleRand() - 0.5) * 14,
      chipRadii,
      chipAngles,
    })
  }

  const spawnCrackDust = (site: FractureSite, count: number) => {
    const pool = [...site.rays, ...site.branches, ...site.bridges].filter((c) => c.currentReveal * c.healScale > 0.05)
    if (pool.length === 0) return
    for (let i = 0; i < count; i++) {
      const crack = pool[Math.floor(particleRand() * pool.length)]
      const endT = arcRatioToIndexT(crack.cumLengths, crack.totalLength, crack.currentReveal * crack.healScale)
      const t = endT * (0.12 + particleRand() * 0.88)
      const pt = samplePointAt(crack.points, t)
      if (particleRand() < 0.25) {
        spawnMist(pt.x, pt.y, 0.42)
      } else {
        spawnGrain(pt.x, pt.y, 0.38)
      }
    }
  }

  const pushShockwave = (x: number, y: number, intensity: number, now: number) => {
    const ringCount = 18
    const ringRadii = new Float64Array(ringCount)
    for (let i = 0; i < ringCount; i++) {
      ringRadii[i] = 0.86 + rand() * 0.28
    }
    const tickCount = 4 + Math.floor(rand() * 4)
    const ticks: ShockTick[] = []
    for (let i = 0; i < tickCount; i++) {
      ticks.push({
        angle: (i / tickCount) * Math.PI * 2 + (rand() - 0.5) * 0.5,
        innerScale: 0.48 + rand() * 0.22,
        outerScale: 0.92 + rand() * 0.28,
        width: 0.65 + rand() * 0.4,
      })
    }
    shockwaves.push({
      x,
      y,
      startMs: now,
      durationMs: 185 + rand() * 55,
      startRadius: 4 + intensity * 1.5,
      endRadius: 24 + intensity * 10,
      intensity,
      ringRadii,
      ticks,
    })
  }

  const triggerTremor = (amplitude: number, now: number) => {
    tremor.startMs = now
    tremor.durationMs = 105 + rand() * 28
    tremor.amplitude = amplitude
    tremor.freqX = 56 + rand() * 24
    tremor.freqY = 68 + rand() * 28
    tremor.phaseX = rand() * Math.PI * 2
    tremor.phaseY = rand() * Math.PI * 2
  }

  const extendCrackTarget = (crack: CrackPolyline, nextTarget: number, now: number, durationMs: number) => {
    const clampedTarget = clamp(nextTarget, crack.targetReveal, 1)
    if (clampedTarget <= crack.targetReveal + 1e-4) return
    crack.startReveal = crack.currentReveal
    crack.targetReveal = clampedTarget
    crack.animStartMs = now
    crack.animDurationMs = durationMs
  }

  const consolidateHealingSite = (site: FractureSite) => {
    if (site.healProgress <= 0) return
    const pitFactor = 1 - smoothstep(0.74, 1, site.healProgress)
    site.pitRadius = Math.max(1.8, site.pitRadius * (0.35 + 0.65 * pitFactor))

    const freezeList = (list: CrackPolyline[]) => {
      for (const crack of list) {
        crack.currentReveal = crack.currentReveal * crack.healScale
        crack.startReveal = crack.currentReveal
        crack.targetReveal = crack.currentReveal
        crack.healScale = 1
        crack.healDustStage = 0
      }
    }

    freezeList(site.rays)
    freezeList(site.branches)
    freezeList(site.bridges)

    site.branches = site.branches.filter((b) => b.currentReveal > 0.02)
    site.bridges = site.bridges.filter((b) => b.currentReveal > 0.02)
    site.spalls = site.spalls.filter((s) => s.healScale > 0.05)
    for (const spall of site.spalls) {
      spall.progress = clamp(spall.progress * spall.healScale, 0, 1)
      spall.healScale = 1
    }
    site.healProgress = 0
  }

  const findClusterSite = (x: number, y: number): FractureSite | null => {
    let best: FractureSite | null = null
    let bestDist = Infinity
    for (const site of sites) {
      if (site.tear || site.healOverrideStartMs !== null || site.healProgress >= 0.7) continue
      const radius = 72 + Math.min(24, site.hits * 4)
      const dist = Math.hypot(x - site.x, y - site.y)
      if (dist <= radius && dist < bestDist) {
        best = site
        bestDist = dist
      }
    }
    return best
  }

  const getSortedRayEntries = (rays: CrackPolyline[]) =>
    rays.map((ray, index) => ({ ray, index })).sort((a, b) => a.ray.angle - b.ray.angle)

  const createSite = (x: number, y: number, now: number) => {
    if (sites.length >= MAX_SITES) {
      let oldest = sites[0]
      for (const candidate of sites) {
        if (candidate.lastHitMs < oldest.lastHitMs) oldest = candidate
      }
      if (oldest && oldest.healOverrideStartMs === null) {
        oldest.healOverrideStartMs = now
      }
    }

    const baseAngle = rand() * Math.PI * 2
    const site: FractureSite = {
      id: nextSiteId++,
      x,
      y,
      hits: 1,
      lastHitMs: now,
      holdMs: computeHoldDurationMs(1),
      healMs: computeHealDurationMs(1),
      healOverrideStartMs: null,
      healProgress: 0,
      pitRadius: 2.2 + rand() * 0.8,
      baseAngle,
      rays: [],
      branches: [],
      bridges: [],
      spalls: [],
    }

    // Hit 1：4 条不规则分布主细纹（即刻可见 30%–38%）
    const rayCount = 4
    for (let i = 0; i < rayCount; i++) {
      const angle = baseAngle + (i / rayCount) * Math.PI * 2 + (rand() - 0.5) * 0.42
      site.rays.push(createRayCrack(site, angle, 0.3 + rand() * 0.08, now, rand))
    }
    sites.push(site)
    return site
  }

  return {
    strike(x: number, y: number, now: number) {
      if (disposed || !Number.isFinite(x) || !Number.isFinite(y)) return
      const existing = findClusterSite(x, y)

      if (!existing) {
        createSite(x, y, now)

        pushShockwave(x, y, 0.9, now)
        triggerTremor(1.3, now)
        for (let i = 0; i < 3; i++) spawnMist(x, y, 0.75)
        for (let i = 0; i < 10; i++) spawnGrain(x, y, 0.85)
        for (let i = 0; i < 3; i++) spawnChip(x, y, 0.82)
        cracksDirty = true
        return
      }

      // 若在愈合途中重新敲击，先将各层当前回缩长度固化为新基准再向外续裂
      consolidateHealingSite(existing)

      existing.hits += 1
      existing.lastHitMs = now
      existing.holdMs = computeHoldDurationMs(existing.hits)
      existing.healMs = computeHealDurationMs(existing.hits)
      existing.healOverrideStartMs = null
      existing.x += (x - existing.x) * 0.1
      existing.y += (y - existing.y) * 0.1

      const hits = existing.hits
      const intensity = clamp(0.95 + hits * 0.18, 1, 1.85)

      if (hits === 2) {
        existing.pitRadius = Math.max(existing.pitRadius, 3.0 + rand() * 0.9)
        for (const ray of existing.rays) {
          extendCrackTarget(ray, 0.54 + rand() * 0.1, now, 130 + rand() * 50)
        }
        const newRays = 1 + (rand() < 0.5 ? 1 : 0)
        for (let i = 0; i < newRays && existing.rays.length < MAX_RAYS_PER_SITE; i++) {
          const angle = pickWidestGapAngle(existing.rays, existing.baseAngle, rand)
          existing.rays.push(createRayCrack(existing, angle, 0.44 + rand() * 0.12, now, rand))
        }
        const branchCount = 3 + (rand() < 0.45 ? 1 : 0)
        for (let i = 0; i < branchCount && existing.branches.length < MAX_BRANCHES_PER_SITE; i++) {
          const parentIdx = Math.floor(rand() * existing.rays.length)
          const parent = existing.rays[parentIdx]
          existing.branches.push(
            createBranchCrack(parent, parentIdx, 0.24 + rand() * 0.28, rand() < 0.5 ? -1 : 1, now, rand),
          )
        }
        if (existing.spalls.length < MAX_SPALLS_PER_SITE) {
          existing.spalls.push(createSpallFacet(existing, 2, 7, now, rand))
        }

        triggerTremor(1.75, now)
        for (let i = 0; i < 4; i++) spawnMist(x, y, 0.9)
        for (let i = 0; i < 14; i++) spawnGrain(x, y, 1)
        for (let i = 0; i < 5; i++) spawnChip(x, y, 0.95)
        spawnCrackDust(existing, 10)
      } else if (hits === 3) {
        existing.pitRadius = Math.max(existing.pitRadius, 3.8 + rand() * 1.0)
        for (const ray of existing.rays) {
          extendCrackTarget(ray, 0.74 + rand() * 0.1, now, 135 + rand() * 55)
        }
        while (existing.rays.length < 7) {
          const angle = pickWidestGapAngle(existing.rays, existing.baseAngle, rand)
          existing.rays.push(createRayCrack(existing, angle, 0.62 + rand() * 0.14, now, rand))
        }
        const branchCount = 3 + (rand() < 0.5 ? 1 : 0)
        for (let i = 0; i < branchCount && existing.branches.length < MAX_BRANCHES_PER_SITE; i++) {
          const parentIdx = Math.floor(rand() * existing.rays.length)
          const parent = existing.rays[parentIdx]
          existing.branches.push(
            createBranchCrack(parent, parentIdx, 0.35 + rand() * 0.38, rand() < 0.5 ? -1 : 1, now, rand),
          )
        }
        const sortedRays = getSortedRayEntries(existing.rays)
        const bridgeCount = 2 + (rand() < 0.45 ? 1 : 0)
        for (let i = 0; i < bridgeCount && existing.bridges.length < MAX_BRIDGES_PER_SITE; i++) {
          const idx = Math.floor(rand() * sortedRays.length)
          const entryA = sortedRays[idx]
          const entryB = sortedRays[(idx + 1) % sortedRays.length]
          existing.bridges.push(
            createBridgeCrack(entryA.ray, entryA.index, entryB.ray, entryB.index, 0.28 + rand() * 0.22, now, rand),
          )
        }
        for (let i = 0; i < 2 && existing.spalls.length < MAX_SPALLS_PER_SITE; i++) {
          existing.spalls.push(createSpallFacet(existing, 4, 12, now, rand))
        }

        triggerTremor(2.2, now)
        for (let i = 0; i < 5; i++) spawnMist(x, y, 1.05)
        for (let i = 0; i < 18; i++) spawnGrain(x, y, 1.15)
        for (let i = 0; i < 7; i++) spawnChip(x, y, 1.1)
        spawnCrackDust(existing, 16)
      } else if (hits === 4) {
        existing.pitRadius = Math.max(existing.pitRadius, 4.5 + rand() * 1.0)
        for (const ray of existing.rays) {
          extendCrackTarget(ray, 0.9 + rand() * 0.06, now, 145 + rand() * 55)
        }
        if (existing.rays.length < 8) {
          const angle = pickWidestGapAngle(existing.rays, existing.baseAngle, rand)
          existing.rays.push(createRayCrack(existing, angle, 0.8 + rand() * 0.14, now, rand))
        }
        for (let i = 0; i < 3 && existing.branches.length < MAX_BRANCHES_PER_SITE; i++) {
          const parentIdx = Math.floor(rand() * existing.rays.length)
          const parent = existing.rays[parentIdx]
          existing.branches.push(
            createBranchCrack(parent, parentIdx, 0.55 + rand() * 0.3, rand() < 0.5 ? -1 : 1, now, rand),
          )
        }
        const sortedRays = getSortedRayEntries(existing.rays)
        for (let i = 0; i < 3 && existing.bridges.length < MAX_BRIDGES_PER_SITE; i++) {
          const idx = Math.floor(rand() * sortedRays.length)
          const entryA = sortedRays[idx]
          const entryB = sortedRays[(idx + 1) % sortedRays.length]
          existing.bridges.push(
            createBridgeCrack(entryA.ray, entryA.index, entryB.ray, entryB.index, 0.5 + rand() * 0.24, now, rand),
          )
        }
        for (let i = 0; i < 2 && existing.spalls.length < MAX_SPALLS_PER_SITE; i++) {
          existing.spalls.push(createSpallFacet(existing, 6, 17, now, rand))
        }

        triggerTremor(2.65, now)
        for (let i = 0; i < 6; i++) spawnMist(x, y, 1.15)
        for (let i = 0; i < 22; i++) spawnGrain(x, y, 1.25)
        for (let i = 0; i < 9; i++) spawnChip(x, y, 1.2)
        spawnCrackDust(existing, 22)
      } else {
        existing.pitRadius = Math.min(5.8, existing.pitRadius + 0.25)
        for (const ray of existing.rays) {
          extendCrackTarget(ray, 1, now, 130 + rand() * 60)
        }
        if (existing.rays.length < MAX_RAYS_PER_SITE && rand() < 0.65) {
          const angle = pickWidestGapAngle(existing.rays, existing.baseAngle, rand)
          existing.rays.push(createRayCrack(existing, angle, 0.92 + rand() * 0.08, now, rand))
        }
        if (existing.branches.length < MAX_BRANCHES_PER_SITE) {
          const parentIdx = Math.floor(rand() * existing.rays.length)
          const parent = existing.rays[parentIdx]
          existing.branches.push(
            createBranchCrack(parent, parentIdx, 0.4 + rand() * 0.45, rand() < 0.5 ? -1 : 1, now, rand),
          )
        }
        if (existing.bridges.length < MAX_BRIDGES_PER_SITE) {
          const sortedRays = getSortedRayEntries(existing.rays)
          const idx = Math.floor(rand() * sortedRays.length)
          const entryA = sortedRays[idx]
          const entryB = sortedRays[(idx + 1) % sortedRays.length]
          existing.bridges.push(
            createBridgeCrack(entryA.ray, entryA.index, entryB.ray, entryB.index, 0.38 + rand() * 0.4, now, rand),
          )
        }
        if (existing.spalls.length < MAX_SPALLS_PER_SITE) {
          existing.spalls.push(createSpallFacet(existing, 4, 20, now, rand))
        }

        triggerTremor(3.0, now)
        for (let i = 0; i < 7; i++) spawnMist(x, y, 1.25)
        for (let i = 0; i < 24; i++) spawnGrain(x, y, 1.35)
        for (let i = 0; i < 10; i++) spawnChip(x, y, 1.32)
        spawnCrackDust(existing, 28)
      }

      pushShockwave(x, y, intensity, now)
      cracksDirty = true
    },

    beginTear(x, y, now) {
      if (disposed || activeTear) return
      const hit = findClusterSite(x, y)
      // 连击会合并附近的敲击点，拖裂则要从鼠标实际按下处开始。
      const site = hit && Math.hypot(hit.x - x, hit.y - y) < 12 ? hit : createSite(x, y, now)
      site.tear = { startedAt: now, strength: 0 }
      if (site.rays.length < MAX_RAYS_PER_SITE) {
        const angle = pickWidestGapAngle(site.rays, site.baseAngle, rand)
        site.rays.push(createRayCrack(site, angle, 0, now, rand))
      }
      for (const [index, ray] of site.rays.entries()) {
        extendCrackTarget(ray, 0.9 + rand() * 0.1, now, 900 + rand() * 760)
        const side = rand() < 0.5 ? -1 : 1
        for (const ratio of [0.3 + rand() * 0.14, 0.56 + rand() * 0.18]) {
          if (site.branches.length >= MAX_BRANCHES_PER_SITE) break
          const branch = createBranchCrack(ray, index, ratio, ratio < 0.5 ? side : -side, now, rand)
          // 反解主裂纹的伸展曲线，保证裂尖抵达分叉口时才长出侧枝。
          const fraction = clamp(
            (branch.attachArcRatio - ray.currentReveal) / Math.max(0.001, ray.targetReveal - ray.currentReveal),
            0,
            1,
          )
          branch.animStartMs += ray.animDurationMs * (1 - (1 - fraction) ** (1 / SNAP_EXPONENT))
          branch.animDurationMs = 280 + rand() * 360
          site.branches.push(branch)
        }
      }
      const line = createMainCrack('trail', [{ x, y }], 0, 1, now, rand)
      site.rays.push(line)
      activeTear = { site, line, nextFork: 20 + rand() * 16, side: rand() < 0.5 ? -1 : 1 }
      for (let i = 0; i < 5; i++) spawnChip(x, y, 1.25)
      spawnMist(x, y, 1)
      cracksDirty = true
    },

    pullTear(x, y, now) {
      if (!activeTear) return
      const { site, line } = activeTear
      const points = line.points
      const start = points[points.length - 1]
      const dx = x - start.x
      const dy = y - start.y
      const distance = Math.hypot(dx, dy)
      if (distance < 10) return

      // 疏密取决于移动距离，快速扫过时补齐中间的折线和飞屑。
      const steps = Math.min(Math.ceil(distance / TRAIL_STEP), Math.floor(MAX_TRAIL_POINTS / 4))
      for (let i = 1; i <= steps; i++) {
        const offset = (rand() - 0.5) * 8
        const end = {
          x: start.x + dx * (i / steps) - (dy / distance) * offset,
          y: start.y + dy * (i / steps) + (dx / distance) * offset,
        }
        const segment = fractureLine(points[points.length - 1], end, (distance / steps) * 0.52, 2, rand)
        points.push(...segment.slice(1))
        spawnChip(end.x, end.y, 1.1 + particleRand() * 0.6)
        spawnGrain(end.x, end.y, 1.4)
        if (particleRand() < 0.35) spawnMist(end.x, end.y, 0.85)
      }

      // 轨迹有长度上限。延长或裁掉最早的段落时，按弧长保持已有分叉的着生点不动。
      const oldLength = line.totalLength
      const { cumLengths, totalLength } = computeArcLengths(points)
      const trim = Math.max(0, points.length - MAX_TRAIL_POINTS)
      const removed = cumLengths[trim]
      if (trim) {
        points.splice(0, trim)
        for (let i = trim; i < cumLengths.length; i++) cumLengths[i] -= removed
      }
      line.cumLengths = cumLengths.subarray(trim)
      line.totalLength = totalLength - removed
      const parentIndex = site.rays.length - 1
      for (let i = site.branches.length - 1; i >= 0; i--) {
        const branch = site.branches[i]
        if (branch.parentRayIndex !== parentIndex) continue
        const distanceAlong = branch.attachArcRatio * oldLength - removed
        if (distanceAlong <= 0) site.branches.splice(i, 1)
        else branch.attachArcRatio = distanceAlong / line.totalLength
      }
      activeTear.nextFork -= removed
      while (activeTear.nextFork <= line.totalLength) {
        const ratio = activeTear.nextFork / line.totalLength
        const branch = createBranchCrack(line, parentIndex, ratio, activeTear.side, now, rand)
        site.branches.push(branch)
        activeTear.side = rand() < 0.78 ? -activeTear.side : activeTear.side
        activeTear.nextFork += 36 + rand() * 48
      }
      cracksDirty = true
    },

    endTear(now) {
      if (!activeTear) return
      const { site } = activeTear
      activeTear = null
      site.healOverrideStartMs = now
      // 松开后停止向外扩展，不再冒出尚未萌发的侧枝。
      for (const ray of site.rays) ray.targetReveal = ray.currentReveal
      site.branches = site.branches.filter((branch) => branch.animStartMs <= now)
      cracksDirty = true
    },

    step(dtSeconds: number, now: number): RockImpactStepResult {
      if (disposed) {
        return { needsNextFrame: false, nextWakeDelayMs: null, cracksDirty: false, hasActiveEffects: false }
      }

      const safeDt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(0.1, dtSeconds) : 0
      let animatingCracks = false
      let healingSites = false
      let earliestHealDelayMs: number | null = null

      if (tremor.durationMs > 0) {
        const elapsed = now - tremor.startMs
        if (elapsed >= tremor.durationMs) {
          tremor.durationMs = 0
          tremor.offsetX = 0
          tremor.offsetY = 0
          cracksDirty = true
        } else {
          const ratio = clamp(elapsed / tremor.durationMs, 0, 1)
          const env = (1 - ratio) ** 2
          const tSec = elapsed / 1000
          tremor.offsetX = Math.sin(tSec * tremor.freqX + tremor.phaseX) * tremor.amplitude * env
          tremor.offsetY = Math.cos(tSec * tremor.freqY + tremor.phaseY) * tremor.amplitude * env
          cracksDirty = true
        }
      }

      for (let i = sites.length - 1; i >= 0; i--) {
        const site = sites[i]
        if (site.tear && site.tear.strength < 1) {
          site.tear.strength = smoothstep(0, 160, now - site.tear.startedAt)
          if (site.tear.strength < 1) animatingCracks = true
          cracksDirty = true
        }
        const updateCrackList = (list: CrackPolyline[]) => {
          for (const crack of list) {
            if (crack.currentReveal >= crack.targetReveal - 1e-4) continue
            if (now <= crack.animStartMs) {
              animatingCracks = true
              continue
            }
            const u = clamp((now - crack.animStartMs) / Math.max(1, crack.animDurationMs), 0, 1)
            const nextReveal = crack.startReveal + (crack.targetReveal - crack.startReveal) * evalSnapCurve(u)
            if (Math.abs(nextReveal - crack.currentReveal) > 1e-4) {
              if (activeTear?.site === site) {
                const spacing = crack.kind === 'ray' ? 22 : 34
                const length = crack.totalLength / spacing
                if (Math.floor(nextReveal * length) > Math.floor(crack.currentReveal * length)) {
                  const tip = samplePointAt(
                    crack.points,
                    arcRatioToIndexT(crack.cumLengths, crack.totalLength, nextReveal),
                  )
                  spawnChip(tip.x, tip.y, 1.15)
                  spawnGrain(tip.x, tip.y, 1.2)
                }
              }
              crack.currentReveal = nextReveal
              cracksDirty = true
            }
            if (u < 1) {
              animatingCracks = true
            } else {
              crack.currentReveal = crack.targetReveal
              cracksDirty = true
            }
          }
        }

        updateCrackList(site.rays)
        updateCrackList(site.branches)
        updateCrackList(site.bridges)

        for (const spall of site.spalls) {
          if (spall.progress >= 1) continue
          const u = clamp((now - spall.appearStartMs) / Math.max(1, spall.appearDurationMs), 0, 1)
          const nextProg = evalSnapCurve(u)
          if (Math.abs(nextProg - spall.progress) > 1e-4) {
            spall.progress = nextProg
            cracksDirty = true
          }
          if (u < 1) animatingCracks = true
        }

        // 按住期间保留裂痕，生长与飞屑落定后休眠，由下一次移动或松手唤醒。
        if (activeTear?.site === site) continue
        const healStartMs = site.healOverrideStartMs ?? site.lastHitMs + site.holdMs
        if (now >= healStartMs) {
          const effectiveHealMs = site.healOverrideStartMs !== null ? Math.min(site.healMs, EVICT_HEAL_MS) : site.healMs
          const healElapsed = now - healStartMs
          if (healElapsed >= effectiveHealMs) {
            sites.splice(i, 1)
            cracksDirty = true
            continue
          }

          const healProgress = clamp(healElapsed / effectiveHealMs, 0, 1)
          if (Math.abs(healProgress - site.healProgress) > 1e-4) {
            site.healProgress = healProgress
            cracksDirty = true
          }

          // 1. 主射线由外端尖部平滑回缩至中心，途中轻散极微石粉
          for (const ray of site.rays) {
            const rayStart = clamp(0.05 + ray.healJitter, 0.02, 0.14)
            const rayEnd = clamp(0.88 + ray.healJitter * 0.6, 0.8, 0.94)
            const nextHealScale = 1 - smoothstep(rayStart, rayEnd, healProgress)
            if (Math.abs(nextHealScale - ray.healScale) > 1e-4) {
              ray.healScale = nextHealScale
              cracksDirty = true
            }
            if (
              (ray.healDustStage === 0 && nextHealScale <= 0.72) ||
              (ray.healDustStage === 1 && nextHealScale <= 0.35)
            ) {
              ray.healDustStage = ray.healDustStage === 0 ? 1 : 2
              const tipReveal = ray.currentReveal * nextHealScale
              if (tipReveal > 0.04) {
                const tipT = arcRatioToIndexT(ray.cumLengths, ray.totalLength, tipReveal)
                const pt = samplePointAt(ray.points, tipT)
                spawnHealDust(pt.x, pt.y)
              }
            }
          }

          // 2. 分叉锚定母射线：母裂回缩经过分叉口前分叉先收拢归零，绝不悬空断枝
          for (const branch of site.branches) {
            const parent = site.rays[branch.parentRayIndex]
            let nextHealScale: number
            if (!parent || (!site.tear && parent.currentReveal <= branch.attachArcRatio + 0.04)) {
              nextHealScale = 1 - smoothstep(0, 0.25, healProgress)
            } else {
              const parentVisible = parent.currentReveal * parent.healScale
              const branchZoneStart = Math.min(
                parent.currentReveal,
                branch.attachArcRatio + Math.max(0.16, (parent.currentReveal - branch.attachArcRatio) * 0.85),
              )
              nextHealScale = smoothstep(branch.attachArcRatio, branchZoneStart, parentVisible)
            }
            if (Math.abs(nextHealScale - branch.healScale) > 1e-4) {
              branch.healScale = nextHealScale
              cracksDirty = true
            }
          }

          // 3. 环向横裂锚定两端主射线余量：外圈先于内圈合拢，确保两端主裂回缩前已先行愈合
          for (const bridge of site.bridges) {
            const rayA = site.rays[bridge.bridgeRayAIndex]
            const rayB = site.rays[bridge.bridgeRayBIndex]
            let nextHealScale: number
            if (!rayA || !rayB) {
              nextHealScale = 1 - smoothstep(0, 0.25, healProgress)
            } else {
              const maxMargin = Math.min(
                rayA.currentReveal - bridge.bridgeRatioA,
                rayB.currentReveal - bridge.bridgeRatioB,
              )
              if (maxMargin <= 0.04) {
                nextHealScale = 1 - smoothstep(0, 0.22, healProgress)
              } else {
                const rayAVisible = rayA.currentReveal * rayA.healScale
                const rayBVisible = rayB.currentReveal * rayB.healScale
                const minMargin = Math.min(rayAVisible - bridge.bridgeRatioA, rayBVisible - bridge.bridgeRatioB)
                const lower = Math.min(0.02, maxMargin * 0.25)
                const upper = Math.min(0.22, maxMargin)
                nextHealScale = smoothstep(lower, upper, minMargin)
              }
            }
            if (Math.abs(nextHealScale - bridge.healScale) > 1e-4) {
              bridge.healScale = nextHealScale
              cracksDirty = true
            }
          }

          // 4. 石面起伏按距中心远近由外向内平复
          for (const spall of site.spalls) {
            const distFactor = clamp(spall.centerDist / 22, 0, 1)
            const spallStart = 0.48 + (1 - distFactor) * 0.14
            const spallEnd = spallStart + 0.28
            const nextHealScale = 1 - smoothstep(spallStart, spallEnd, healProgress)
            if (Math.abs(nextHealScale - spall.healScale) > 1e-4) {
              spall.healScale = nextHealScale
              cracksDirty = true
            }
          }

          healingSites = true
        } else {
          if (site.healProgress !== 0) {
            site.healProgress = 0
            cracksDirty = true
          }
          const remainingMs = Math.max(16, healStartMs - now)
          earliestHealDelayMs = earliestHealDelayMs === null ? remainingMs : Math.min(earliestHealDelayMs, remainingMs)
        }
      }

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        if (now - shockwaves[i].startMs >= shockwaves[i].durationMs) {
          shockwaves.splice(i, 1)
        }
      }

      if (safeDt > 0) {
        const maxBottom = typeof window !== 'undefined' ? window.innerHeight + 36 : 2400
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i]
          p.age += safeDt
          if (p.age >= p.life) {
            particles.splice(i, 1)
            continue
          }
          const damp = Math.exp(-p.drag * safeDt)
          p.vx *= damp
          p.vy = p.vy * damp + p.gravity * safeDt
          const sway = p.kind === 'mist' ? Math.sin(p.age * 4.2 + p.phase) * 9 * safeDt : 0
          p.x += p.vx * safeDt + sway
          p.y += p.vy * safeDt
          p.angle += p.spin * safeDt
          if (p.y > maxBottom) {
            particles.splice(i, 1)
          }
        }
      }

      const hasEffectsNow = shockwaves.length > 0 || particles.length > 0
      const hasActiveEffects = hasEffectsNow || effectsActivePrev
      effectsActivePrev = hasEffectsNow

      const needsNextFrame = tremor.durationMs > 0 || animatingCracks || healingSites || hasEffectsNow
      const resultCracksDirty = cracksDirty
      cracksDirty = false

      return {
        needsNextFrame,
        nextWakeDelayMs: needsNextFrame ? null : earliestHealDelayMs,
        cracksDirty: resultCracksDirty,
        hasActiveEffects,
      }
    },

    renderCracks(canvas: HTMLCanvasElement, dark: boolean, width: number, height: number, rawDpr: number) {
      if (disposed || width <= 0 || height <= 0) return
      const { dpr, canvasWidth, canvasHeight } = computeCanvasMetrics(width, height, rawDpr)
      const ctx = syncCanvasSize(canvas, canvasWidth, canvasHeight)
      if (!ctx) return

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, canvasWidth, canvasHeight)
      if (sites.length === 0) return

      ctx.setTransform(dpr, 0, 0, dpr, tremor.offsetX * dpr, tremor.offsetY * dpr)

      // 严格沿用 rock-texture.ts 的双主题色值与基础不透明度
      const highlightColor = dark ? '#95aa98' : '#fffef7'
      const highlightAlphaBase = dark ? 0.14 : 0.16
      const creviceColor = dark ? '#101a14' : '#6e6b60'
      const creviceAlphaBase = dark ? 0.4 : 0.6175

      for (const site of sites) {
        const pressure = site.tear?.strength ?? 0
        const depthBoost = dark
          ? clamp(1.0 + (site.hits - 1) * 0.055, 1.0, 1.22)
          : clamp(0.95 + (site.hits - 1) * 0.06, 0.95, 1.18)

        // 1. 极轻石面起伏暗示（愈合阶段由外向内平复）
        for (const spall of site.spalls) {
          const spallFactor = spall.progress * spall.healScale
          if (spallFactor <= 0.02 || spall.vertices.length < 3) continue
          ctx.beginPath()
          ctx.moveTo(spall.vertices[0].x, spall.vertices[0].y)
          for (let i = 1; i < spall.vertices.length; i++) {
            ctx.lineTo(spall.vertices[i].x, spall.vertices[i].y)
          }
          ctx.closePath()
          ctx.fillStyle = creviceColor
          ctx.globalAlpha = (dark ? 0.09 : 0.032) * spall.depth * spallFactor
          ctx.fill()

          ctx.lineWidth = 0.6
          ctx.strokeStyle = highlightColor
          ctx.globalAlpha = (dark ? 0.045 : 0.06) * spallFactor
          ctx.stroke()
        }

        // 2. 双通道岩石细纹（按当前愈合比例截断路径并收窄缝隙）
        const renderCrackList = (list: CrackPolyline[], widthBoost: number, alphaScale: number) => {
          for (const crack of list) {
            const visibleReveal = crack.currentReveal * crack.healScale
            if (visibleReveal <= 0.008) continue
            const endT = arcRatioToIndexT(crack.cumLengths, crack.totalLength, visibleReveal)
            const count = sampleSubPath(crack.points, endT)
            if (count < 2) continue

            fillCrackPolygon(
              ctx,
              crack,
              visibleReveal,
              count,
              endT,
              0.82 * widthBoost,
              0.34 + 0.32 * pressure,
              0.238 + 0.4 * pressure,
              highlightColor,
              highlightAlphaBase * alphaScale * (1 + (dark ? 8 : 2.5) * pressure),
              true,
            )
            fillCrackPolygon(
              ctx,
              crack,
              visibleReveal,
              count,
              endT,
              0.62 * widthBoost,
              0,
              0,
              creviceColor,
              creviceAlphaBase * alphaScale * (1 + (dark ? 4.5 : 1.9) * pressure),
              false,
            )
          }
        }

        renderCrackList(site.bridges, 0.9, depthBoost * 0.88)
        renderCrackList(site.branches, 0.95 + 1.45 * pressure, depthBoost * 0.94)
        renderCrackList(site.rays, clamp(1 + (site.hits - 1) * 0.04, 1, 1.15) + pressure * 0.54, depthBoost)

        // 3. 压轴愈合：待周围细纹均已收回中心后，中心微凿痕再平滑收缩抚平
        const pitFactor = site.healProgress > 0 ? 1 - smoothstep(0.74, 1, site.healProgress) : 1
        if (pitFactor > 0.01) {
          const effectivePitRadius = (site.pitRadius + 2.2 * pressure) * (0.35 + 0.65 * pitFactor)
          const pitGrad = ctx.createRadialGradient(
            site.x - effectivePitRadius * 0.2,
            site.y - effectivePitRadius * 0.2,
            0,
            site.x,
            site.y,
            effectivePitRadius,
          )
          if (dark) {
            pitGrad.addColorStop(0, `rgba(16, 26, 20, ${0.22 * pitFactor})`)
            pitGrad.addColorStop(0.65, `rgba(16, 26, 20, ${0.09 * pitFactor})`)
            pitGrad.addColorStop(1, 'rgba(16, 26, 20, 0)')
          } else {
            pitGrad.addColorStop(0, `rgba(110, 107, 96, ${0.13 * pitFactor})`)
            pitGrad.addColorStop(0.65, `rgba(110, 107, 96, ${0.05 * pitFactor})`)
            pitGrad.addColorStop(1, 'rgba(110, 107, 96, 0)')
          }
          ctx.globalAlpha = 1
          ctx.fillStyle = pitGrad
          ctx.beginPath()
          ctx.arc(site.x, site.y, effectivePitRadius, 0, Math.PI * 2)
          ctx.fill()

          ctx.beginPath()
          ctx.arc(site.x + 0.34, site.y + 0.24, effectivePitRadius * 0.78, 0.15, Math.PI * 0.95)
          ctx.strokeStyle = highlightColor
          ctx.lineWidth = 0.6
          ctx.globalAlpha = (dark ? 0.07 : 0.09) * pitFactor
          ctx.stroke()
        }
      }

      // 4. 与 rock-texture.ts 保持一致的中央阅读区柔和淡化，保证裂纹融于背景而不抢阅读重心
      ctx.globalAlpha = 1
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'destination-out'
      const fade = ctx.createRadialGradient(width * 0.45, height * 0.43, 0, width * 0.45, height * 0.43, width * 0.66)
      fade.addColorStop(0, `rgba(0, 0, 0, ${dark ? 0.2 : 0.24})`)
      fade.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = fade
      ctx.fillRect(0, 0, width, height)
      ctx.globalCompositeOperation = 'source-over'
    },

    renderEffects(canvas: HTMLCanvasElement, dark: boolean, width: number, height: number, rawDpr: number) {
      if (disposed || width <= 0 || height <= 0) return
      const { dpr, canvasWidth, canvasHeight } = computeCanvasMetrics(width, height, rawDpr)
      const ctx = syncCanvasSize(canvas, canvasWidth, canvasHeight)
      if (!ctx) return

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvasWidth, canvasHeight)
      if (shockwaves.length === 0 && particles.length === 0) return

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const now = performance.now()

      // 1. 瞬态敲击应力环与放射刻痕（克制对比）
      for (const sw of shockwaves) {
        const u = clamp((now - sw.startMs) / sw.durationMs, 0, 1)
        const eased = 1 - (1 - u) ** 2.6
        const alpha = (1 - u) ** 1.65
        if (alpha <= 0.01) continue

        const radius = sw.startRadius + (sw.endRadius - sw.startRadius) * eased
        const ringCount = sw.ringRadii.length

        if (u < 0.45) {
          const flashAlpha = (1 - u / 0.45) ** 1.5 * (dark ? 0.14 : 0.12)
          const flashR = 8 + sw.intensity * 5
          const grad = ctx.createRadialGradient(sw.x, sw.y, 0, sw.x, sw.y, flashR)
          grad.addColorStop(0, dark ? `rgba(149, 170, 152, ${flashAlpha})` : `rgba(255, 254, 247, ${flashAlpha})`)
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
          ctx.globalAlpha = 1
          ctx.fillStyle = grad
          ctx.beginPath()
          ctx.arc(sw.x, sw.y, flashR, 0, Math.PI * 2)
          ctx.fill()
        }

        ctx.beginPath()
        for (let i = 0; i < ringCount; i++) {
          const a = (i / ringCount) * Math.PI * 2
          const r = radius * sw.ringRadii[i]
          const px = sw.x + Math.cos(a) * r
          const py = sw.y + Math.sin(a) * r
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.closePath()
        ctx.strokeStyle = dark ? '#95aa98' : '#6e6b60'
        ctx.lineWidth = Math.max(0.5, (1.05 - u * 0.5) * Math.min(1.15, sw.intensity))
        ctx.globalAlpha = (dark ? 0.18 : 0.15) * alpha
        ctx.stroke()

        ctx.strokeStyle = dark ? '#95aa98' : '#6e6b60'
        for (const tick of sw.ticks) {
          const r0 = radius * tick.innerScale
          const r1 = radius * tick.outerScale
          ctx.beginPath()
          ctx.moveTo(sw.x + Math.cos(tick.angle) * r0, sw.y + Math.sin(tick.angle) * r0)
          ctx.lineTo(sw.x + Math.cos(tick.angle) * r1, sw.y + Math.sin(tick.angle) * r1)
          ctx.lineWidth = tick.width * (1 - u * 0.4)
          ctx.globalAlpha = (dark ? 0.2 : 0.17) * alpha
          ctx.stroke()
        }
      }

      // 2. 落灰微雾、石粉颗粒与细碎石屑
      const mistSprites = dark ? darkMistSprites : lightMistSprites
      const grainSprites = dark ? darkGrainSprites : lightGrainSprites
      const chipColors = dark ? ['#55675b', '#6c8072', '#859a8b'] : ['#7c786c', '#928d7f', '#a8a393']
      const chipEdge = dark ? '#95aa98' : '#fffef7'

      for (const p of particles) {
        const lr = clamp(p.age / p.life, 0, 1)
        const envelope = Math.min(1, lr / 0.08) * (1 - lr) ** 1.65
        const alpha = p.alpha * envelope
        if (alpha <= 0.005) continue

        if (p.kind === 'chip' && p.chipRadii && p.chipAngles) {
          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(p.angle)
          ctx.beginPath()
          const sides = p.chipRadii.length
          for (let i = 0; i < sides; i++) {
            const px = Math.cos(p.chipAngles[i]) * p.chipRadii[i]
            const py = Math.sin(p.chipAngles[i]) * p.chipRadii[i]
            if (i === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.closePath()
          ctx.fillStyle = chipColors[p.tone]
          ctx.globalAlpha = alpha
          ctx.fill()

          ctx.strokeStyle = chipEdge
          ctx.lineWidth = 0.45
          ctx.globalAlpha = alpha * 0.18
          ctx.stroke()
          ctx.restore()
          continue
        }

        const sprite = p.kind === 'mist' ? mistSprites[p.tone] : grainSprites[p.tone]
        if (sprite.width <= 0 || sprite.height <= 0) continue
        const radius = p.kind === 'mist' ? p.size * (0.8 + 0.85 * lr) : p.size
        ctx.globalAlpha = alpha
        ctx.drawImage(sprite, p.x - radius, p.y - radius, radius * 2, radius * 2)
      }
    },

    hasCracks() {
      return sites.length > 0
    },

    clear() {
      activeTear = null
      sites.length = 0
      shockwaves.length = 0
      particles.length = 0
      tremor.durationMs = 0
      tremor.offsetX = 0
      tremor.offsetY = 0
      cracksDirty = false
      effectsActivePrev = false
    },

    dispose() {
      if (disposed) return
      disposed = true
      activeTear = null
      sites.length = 0
      shockwaves.length = 0
      particles.length = 0
      for (const sprite of [...lightMistSprites, ...lightGrainSprites, ...darkMistSprites, ...darkGrainSprites]) {
        sprite.width = sprite.height = 0
      }
    },
  }
}
