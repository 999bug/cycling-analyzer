/**
 * 探索瓦片统计（按 zoom-14 标准 Web Mercator 瓦片计，独立纯函数实现）。
 *
 * 把轨迹点归入 zoom-14 的标准 Web Mercator 瓦片，统计：
 * - 已探索瓦片数（同一瓦片多次经过只计一次）；
 * - 最大 4 连通块（只统计「四邻完整」的内部格，再按上下左右连通）；
 * - 最大正方形（标准二维 DP，边长以瓦片计）。
 *
 * 尺度说明：zoom-14 瓦片在中纬度（约 30°~50°）一边约 1.5~2.4km，
 * 赤道附近约 2.4km；统计按 zoom-14 瓦片计，与底图当前缩放层级无关。
 * 纯函数模块，不依赖 React / Leaflet，可直接单测。
 */

/** 探索瓦片使用的 zoom 层级（社区口径） */
export const EXPLORER_ZOOM = 14

/** Web Mercator 可表示的纬度上限（再往两极会趋于无穷） */
export const MAX_LAT = 85.05112878

/** 每个 zoom 层级的瓦片数（2^zoom） */
const TILE_COUNT = 2 ** EXPLORER_ZOOM

/**
 * 瓦片坐标上限（含）：取 TILE_COUNT - 1e-9，保证 floor 后最大为 TILE_COUNT - 1。
 * 直接用 TILE_COUNT 会让经度 180° 落到下一行/越界。
 */
const MAX_TILE_COORD = TILE_COUNT - 1e-9

/** 纬度/经度合法范围（超出即视为脏数据过滤） */
const MAX_LATITUDE_DEGREES = 90
const MAX_LONGITUDE_DEGREES = 180

/** 跨瓦片补格的采样密度：每格 4 步，足以覆盖直线穿过的所有瓦片 */
const STEPS_PER_TILE = 4

/** 半世界瓦片数：相邻点经度跨反子午线（跨度 >= 该值）时不补格 */
const HALF_WORLD_TILES = TILE_COUNT / 2

/** 瓦片坐标（整数） */
export interface ExplorerTile {
  /** 列号（0..2^zoom-1，自西向东） */
  x: number

  /** 行号（0..2^zoom-1，自北向南） */
  y: number
}

/** 轨迹点（领域字段命名，与 ActivityRecord 的坐标字段一致） */
export interface ExplorerPoint {
  /** 纬度（十进制度） */
  latitude: number

  /** 经度（十进制度） */
  longitude: number
}

/** 最大正方形结果（x/y 为左上角瓦片，size 为边长，单位：瓦片） */
export interface ExplorerSquare extends ExplorerTile {
  /** 边长（瓦片数） */
  size: number
}

/** 探索瓦片汇总结果 */
export interface ExplorerBuildResult {
  /** 已探索的唯一瓦片数 */
  tileCount: number

  /** 最大 4 连通块大小（只计内部格） */
  clusterSize: number

  /** 最大正方形边长（瓦片）；无正方形时为 0（展示层显示 —） */
  squareSize: number

  /** 最大正方形（空集合时为 undefined） */
  square: ExplorerSquare | undefined

  /** 全部已探索瓦片（按 y、x 升序，去重） */
  tiles: ExplorerTile[]

  /** 最大连通块包含的瓦片（按 y、x 升序） */
  clusterTiles: ExplorerTile[]
}

/**
 * 经纬度 → 小数瓦片坐标（Web Mercator，y 向南增大）。
 *
 * 纬度钳制到 ±MAX_LAT（极区在 Web Mercator 中不可表示），
 * x/y 再夹到 [0, TILE_COUNT - 1e-9]，避免 180° 经线/极点越界。
 *
 * @param lng 经度（十进制度）
 * @param lat 纬度（十进制度）
 * @returns 小数瓦片坐标
 */
export function lonLatToTile(lng: number, lat: number): { x: number; y: number } {
  const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat))
  const latRad = (clampedLat * Math.PI) / 180
  const x = ((lng + 180) / 360) * TILE_COUNT
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * TILE_COUNT
  return {
    x: Math.max(0, Math.min(MAX_TILE_COORD, x)),
    y: Math.max(0, Math.min(MAX_TILE_COORD, y)),
  }
}

/**
 * 瓦片坐标 → 整数 key（y * TILE_COUNT + x）。
 *
 * 用数值 key 而非字符串，便于 Set/Map 快速查找；zoom-14 下最大 key
 * 约 2.68 亿，远小于 Number.MAX_SAFE_INTEGER。
 *
 * @param x 列号
 * @param y 行号
 * @returns 瓦片 key
 */
export function tileKey(x: number, y: number): number {
  return y * TILE_COUNT + x
}

/**
 * 瓦片 key → 瓦片坐标。
 *
 * @param key 瓦片 key
 * @returns 瓦片坐标
 */
export function keyToTile(key: number): ExplorerTile {
  return {
    x: key % TILE_COUNT,
    y: Math.floor(key / TILE_COUNT),
  }
}

/**
 * 瓦片 → 经纬度包围盒（WGS-84）。
 *
 * 用于在 Leaflet 上绘制矩形；边界为半开区间 [west, east) × [south, north)。
 *
 * @param tile 瓦片坐标
 * @returns 包围盒（度）
 */
export function tileBounds(tile: ExplorerTile): {
  north: number
  south: number
  west: number
  east: number
} {
  const west = (tile.x / TILE_COUNT) * 360 - 180
  const east = ((tile.x + 1) / TILE_COUNT) * 360 - 180
  const north = tileYToLatitude(tile.y)
  const south = tileYToLatitude(tile.y + 1)
  return { north, south, west, east }
}

/**
 * 瓦片行号 → 纬度（Web Mercator 反算）。
 *
 * @param y 行号（可为小数，用于瓦片边界）
 * @returns 纬度（十进制度）
 */
function tileYToLatitude(y: number): number {
  const n = Math.PI - (2 * Math.PI * y) / TILE_COUNT
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI
}

/**
 * 坐标是否可参与统计：有限值且落在合法经纬度范围内。
 *
 * @param point 轨迹点
 * @returns 是否有效
 */
function isValidPoint(point: ExplorerPoint): boolean {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= MAX_LATITUDE_DEGREES &&
    Math.abs(point.longitude) <= MAX_LONGITUDE_DEGREES
  )
}

/**
 * 把一条轨迹的瓦片加入目标集合（内部复用，避免每条轨迹各建一个 Set）。
 *
 * 相邻有效点跨度 > 1 格且未跨反子午线时，按直线补格（每格 4 步），
 * 避免 GPS 缺口/抽稀后的长直线漏掉中间瓦片。
 *
 * @param target 目标瓦片集合（会被修改）
 * @param points 轨迹点
 */
function addTrackTiles(target: Set<number>, points: readonly ExplorerPoint[]): void {
  let previous: { x: number; y: number } | null = null

  for (const point of points) {
    if (!isValidPoint(point)) {
      continue
    }
    const current = lonLatToTile(point.longitude, point.latitude)
    target.add(tileKey(Math.floor(current.x), Math.floor(current.y)))

    if (previous !== null) {
      const dx = current.x - previous.x
      const dy = current.y - previous.y
      // 瓦片距离取两轴跨度的较大值（切比雪夫距离）
      const distance = Math.max(Math.abs(dx), Math.abs(dy))
      // 跨度 >= 半个世界视为跨越反子午线：两点在东/西两端，直线补格会横穿全球
      if (distance > 1 && distance < HALF_WORLD_TILES) {
        const steps = Math.ceil(distance * STEPS_PER_TILE)
        for (let step = 1; step < steps; step += 1) {
          const ratio = step / steps
          const x = Math.floor(previous.x + dx * ratio)
          const y = Math.floor(previous.y + dy * ratio)
          target.add(tileKey(x, y))
        }
      }
    }
    previous = current
  }
}

/**
 * 一条轨迹覆盖的瓦片集合。
 *
 * @param points 轨迹点（按行进顺序）
 * @returns 唯一瓦片 key 集合
 */
export function tilesOfTrack(points: readonly ExplorerPoint[]): Set<number> {
  const tiles = new Set<number>()
  addTrackTiles(tiles, points)
  return tiles
}

/**
 * 判断瓦片是否存在于集合中（先做世界边界检查，避免 key 回绕到相邻行）。
 *
 * @param tiles 瓦片集合
 * @param x 列号
 * @param y 行号
 * @returns 是否存在
 */
function hasTile(tiles: ReadonlySet<number>, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= TILE_COUNT || y >= TILE_COUNT) {
    return false
  }
  return tiles.has(tileKey(x, y))
}

/**
 * 瓦片数组按 y、x 升序排序（确定性输出，测试与渲染都依赖固定顺序）。
 *
 * key = y * TILE_COUNT + x 本身即 y 主序、x 次序，直接按数值排序即可。
 *
 * @param tiles 瓦片数组
 * @returns 排序后的新数组
 */
function sortTiles(tiles: ExplorerTile[]): ExplorerTile[] {
  return tiles.sort((a, b) => tileKey(a.x, a.y) - tileKey(b.x, b.y))
}

/** 四邻方向（上下左右） */
const NEIGHBOR_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/**
 * 最大 4 连通块。
 *
 * 定义（社区口径）：只有「上下左右四邻都在已探索集合内」的格子才算内部格，
 * 边界格不参与连通块统计——这样连通块反映的是「被探索区域包住的核心区」，
 * 而不是一条路线的单格宽度。统计时只对内部格做 4 连通 BFS。
 *
 * 并列时取按 y、x 升序扫描到的第一个连通块，返回的瓦片也按 y、x 升序，
 * 保证同样输入永远得到同样输出。
 *
 * @param tiles 已探索瓦片 key 集合
 * @returns 最大连通块大小与瓦片列表；空集合返回 0 与空数组
 */
export function maxCluster(tiles: ReadonlySet<number>): {
  size: number
  tiles: ExplorerTile[]
} {
  if (tiles.size === 0) {
    return { size: 0, tiles: [] }
  }

  // 1) 筛出四邻完整的内部格
  const interiorKeys: number[] = []
  for (const key of tiles) {
    const { x, y } = keyToTile(key)
    if (
      hasTile(tiles, x - 1, y) &&
      hasTile(tiles, x + 1, y) &&
      hasTile(tiles, x, y - 1) &&
      hasTile(tiles, x, y + 1)
    ) {
      interiorKeys.push(key)
    }
  }
  if (interiorKeys.length === 0) {
    return { size: 0, tiles: [] }
  }
  // key 数值升序 = 按 y、x 升序（tileKey 的定义）
  interiorKeys.sort((a, b) => a - b)
  const interior = new Set(interiorKeys)

  // 2) 对内部格做 4 连通 BFS，保留最大块（严格大于才替换 → 并列取先扫描到的）
  const visited = new Set<number>()
  let bestSize = 0
  let bestTiles: ExplorerTile[] = []

  for (const start of interiorKeys) {
    if (visited.has(start)) {
      continue
    }
    const queue: number[] = [start]
    visited.add(start)
    const cluster: ExplorerTile[] = []

    for (let head = 0; head < queue.length; head += 1) {
      const key = queue[head]!
      const tile = keyToTile(key)
      cluster.push(tile)
      for (const [dx, dy] of NEIGHBOR_OFFSETS) {
        const neighborKey = tileKey(tile.x + dx, tile.y + dy)
        if (interior.has(neighborKey) && !visited.has(neighborKey)) {
          visited.add(neighborKey)
          queue.push(neighborKey)
        }
      }
    }

    if (cluster.length > bestSize) {
      bestSize = cluster.length
      bestTiles = cluster
    }
  }

  return { size: bestSize, tiles: sortTiles(bestTiles) }
}

/**
 * 最大正方形（全由已探索瓦片组成，与连通性无关）。
 *
 * 标准 DP：side[x,y] = 1 + min(side[x-1,y], side[x,y-1], side[x-1,y-1])。
 * 行与行之间若有空行（y 不连续），上一行 DP 值必须作废，否则会跨缺口
 * 拼出不存在的正方形。并列时取按 y、x 升序先遇到的结果。
 *
 * @param tiles 已探索瓦片 key 集合
 * @returns 最大正方形的左上角与边长；空集合返回 undefined
 */
export function maxSquare(tiles: ReadonlySet<number>): ExplorerSquare | undefined {
  if (tiles.size === 0) {
    return undefined
  }

  // 按行聚合列号：只遍历存在的瓦片，稀疏数据也不浪费内存
  const columnsByRow = new Map<number, number[]>()
  for (const key of tiles) {
    const { x, y } = keyToTile(key)
    const row = columnsByRow.get(y)
    if (row === undefined) {
      columnsByRow.set(y, [x])
    } else {
      row.push(x)
    }
  }
  const rows = [...columnsByRow.keys()].sort((a, b) => a - b)

  let best: ExplorerSquare | undefined
  let previous = new Map<number, number>()
  let previousRow = Number.NaN

  for (const y of rows) {
    // 行号不连续：中间整行为空，跨行依赖清零
    if (!Number.isNaN(previousRow) && y !== previousRow + 1) {
      previous = new Map()
    }
    const current = new Map<number, number>()
    const columns = columnsByRow.get(y)!
    columns.sort((a, b) => a - b)

    for (const x of columns) {
      const left = current.get(x - 1) ?? 0
      const up = previous.get(x) ?? 0
      const diagonal = previous.get(x - 1) ?? 0
      const side = 1 + Math.min(left, up, diagonal)
      current.set(x, side)
      if (best === undefined || side > best.size) {
        best = { x: x - side + 1, y: y - side + 1, size: side }
      }
    }

    previous = current
    previousRow = y
  }

  return best
}

/**
 * 汇总多条轨迹的探索瓦片、最大连通块与最大正方形。
 *
 * 同一瓦片多次经过只计一次；轨迹可以是不同活动，直接合并。
 *
 * @param tracks 轨迹列表（每条为按行进顺序的轨迹点）
 * @returns 汇总结果（tiles / clusterTiles 均按 y、x 升序）
 */
export function buildExplorer(
  tracks: readonly (readonly ExplorerPoint[])[],
): ExplorerBuildResult {
  const tileSet = new Set<number>()
  for (const track of tracks) {
    addTrackTiles(tileSet, track)
  }

  const cluster = maxCluster(tileSet)
  const square = maxSquare(tileSet)

  return {
    tileCount: tileSet.size,
    clusterSize: cluster.size,
    squareSize: square?.size ?? 0,
    square,
    tiles: sortTiles(Array.from(tileSet, (key) => keyToTile(key))),
    clusterTiles: cluster.tiles,
  }
}
