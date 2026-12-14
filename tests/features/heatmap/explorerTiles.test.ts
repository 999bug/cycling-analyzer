/**
 * 探索瓦片统计测试（zoom-14 Web Mercator）。
 *
 * 覆盖：经纬度→瓦片换算与边界钳制、脏坐标过滤、长直线补格与反子午线跳过、
 * 最大连通块（内部格定义 / 并列确定性 / 空集）、
 * 最大正方形（DP / 缺格 / 空行 / 并列）、多轨迹合并去重。
 */
import { describe, expect, it } from 'vitest'
import {
  EXPLORER_ZOOM,
  MAX_LAT,
  buildExplorer,
  keyToTile,
  lonLatToTile,
  maxCluster,
  maxSquare,
  tileBounds,
  tileKey,
  tilesOfTrack,
  type ExplorerPoint,
} from '@/features/heatmap/explorerTiles'

/** zoom-14 瓦片总数 */
const TILE_COUNT = 2 ** EXPLORER_ZOOM

/** 赤道处单块瓦片的经度跨度（度） */
const TILE_SPAN = 360 / TILE_COUNT

/**
 * 瓦片中心点（用于构造只覆盖指定瓦片的测试轨迹）。
 *
 * @param x 列号
 * @param y 行号
 * @returns 轨迹点
 */
function tileCenter(x: number, y: number): ExplorerPoint {
  const longitude = (x + 0.5) * TILE_SPAN - 180
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / TILE_COUNT
  const latitude = (Math.atan(Math.sinh(n)) * 180) / Math.PI
  return { latitude, longitude }
}

/**
 * 由 [x, y] 瓦片坐标构造 key 集合。
 *
 * @param tiles 瓦片坐标列表
 * @returns key 集合
 */
function tileSet(tiles: readonly [number, number][]): Set<number> {
  return new Set(tiles.map(([x, y]) => tileKey(x, y)))
}

/**
 * 构造 size×size 的实心瓦片块中心点（行优先）。
 *
 * @param baseX 起始列
 * @param baseY 起始行
 * @param size 边长
 * @returns 轨迹点列表
 */
function tileBlock(baseX: number, baseY: number, size: number): ExplorerPoint[] {
  const points: ExplorerPoint[] = []
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      points.push(tileCenter(baseX + x, baseY + y))
    }
  }
  return points
}

describe('lonLatToTile', () => {
  it('赤道与本初子午线交点落在世界中心瓦片（8192, 8192）', () => {
    expect(lonLatToTile(0, 0)).toEqual({ x: 8192, y: 8192 })
  })

  it('纬度钳制到 ±MAX_LAT，经度 180° 不越界', () => {
    expect(lonLatToTile(0, 90).y).toBeGreaterThanOrEqual(0)
    expect(lonLatToTile(0, 90).y).toBeLessThan(1e-6)
    expect(lonLatToTile(0, -90).y).toBeLessThanOrEqual(TILE_COUNT)
    // 180° 经线夹到 MAX_TILE_COORD，floor 后为最后一列
    expect(Math.floor(lonLatToTile(180, 0).x)).toBe(TILE_COUNT - 1)
    expect(lonLatToTile(-180, 0).x).toBe(0)
    expect(MAX_LAT).toBeCloseTo(85.05112878, 8)
  })

  it('南半球 y 更大（y 向南增大）', () => {
    expect(lonLatToTile(0, -45).y).toBeGreaterThan(lonLatToTile(0, 45).y)
  })

  it('tileBounds 给出可绘制的经纬度包围盒', () => {
    const bounds = tileBounds({ x: 8192, y: 8192 })
    expect(bounds.north).toBeCloseTo(0, 10)
    expect(bounds.west).toBeCloseTo(0, 10)
    expect(bounds.east).toBeCloseTo(TILE_SPAN, 10)
    expect(bounds.south).toBeLessThan(0)
  })
})

describe('tilesOfTrack', () => {
  it('相邻点跨多格时按直线补格（不遗漏中间瓦片）', () => {
    const tiles = tilesOfTrack([
      { latitude: 0, longitude: 0 },
      // 向东正好 3 个瓦片
      { latitude: 0, longitude: TILE_SPAN * 3 },
    ])
    expect(tiles.size).toBe(4)
    expect(tiles).toEqual(
      tileSet([
        [8192, 8192],
        [8193, 8192],
        [8194, 8192],
        [8195, 8192],
      ]),
    )
  })

  it('同一瓦片内的多点与重复经过只计一次', () => {
    const tiles = tilesOfTrack([
      { latitude: 0.001, longitude: 0.001 },
      { latitude: 0.002, longitude: 0.002 },
      { latitude: 0.001, longitude: 0.001 },
    ])
    expect(tiles.size).toBe(1)
  })

  it('反子午线两侧不补格（不横穿全球）', () => {
    const tiles = tilesOfTrack([
      { latitude: 0, longitude: 180 - TILE_SPAN / 2 },
      { latitude: 0, longitude: -180 + TILE_SPAN / 2 },
    ])
    expect(tiles).toEqual(
      tileSet([
        [TILE_COUNT - 1, 8192],
        [0, 8192],
      ]),
    )
  })

  it('过滤 NaN、Infinity 与超出经纬度范围的坐标', () => {
    const tiles = tilesOfTrack([
      { latitude: Number.NaN, longitude: 0 },
      { latitude: 0, longitude: Number.POSITIVE_INFINITY },
      { latitude: 91, longitude: 0 },
      { latitude: 0, longitude: 181 },
      { latitude: 0, longitude: 0 },
    ])
    expect(tiles.size).toBe(1)
    expect(tiles.has(tileKey(8192, 8192))).toBe(true)
  })

  it('不补格时相邻瓦片仍各自计入', () => {
    const tiles = tilesOfTrack([
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: TILE_SPAN * 0.75 },
    ])
    expect(tiles.size).toBe(1)
  })
})

describe('maxCluster', () => {
  it('空集合返回 0 与空数组', () => {
    expect(maxCluster(new Set())).toEqual({ size: 0, tiles: [] })
  })

  it('3×3 实心块只有中心格是内部格', () => {
    const cluster = maxCluster(tileSet(tileBlockCoords(100, 100, 3)))
    expect(cluster.size).toBe(1)
    expect(cluster.tiles).toEqual([{ x: 101, y: 101 }])
  })

  it('5×5 实心块的内部 3×3 连成 9 格', () => {
    const cluster = maxCluster(tileSet(tileBlockCoords(100, 100, 5)))
    expect(cluster.size).toBe(9)
    // 输出按 y、x 升序，首格为内部块左上角
    expect(cluster.tiles[0]).toEqual({ x: 101, y: 101 })
    expect(cluster.tiles.at(-1)).toEqual({ x: 103, y: 103 })
  })

  it('边界不完整（2×2）时没有内部格', () => {
    expect(maxCluster(tileSet(tileBlockCoords(100, 100, 2))).size).toBe(0)
  })

  it('多个连通块并列时取 y 更小的第一个（确定性）', () => {
    const tiles = tileSet([
      ...tileBlockCoords(100, 100, 5),
      ...tileBlockCoords(100, 200, 5),
    ])
    const cluster = maxCluster(tiles)
    expect(cluster.size).toBe(9)
    expect(cluster.tiles.every((tile) => tile.y >= 100 && tile.y <= 104)).toBe(true)
    expect(cluster.tiles[0]).toEqual({ x: 101, y: 101 })
  })

  it('内部格被空洞切掉时按剩余内部格重新连通', () => {
    // 7×7 实心块中心挖掉一格：原内部 5×5 中，空洞本身与四邻共 5 格不再是内部格，
    // 剩余 20 格绕环相连，仍是一整块
    const coords = tileBlockCoords(100, 100, 7).filter(([x, y]) => x !== 103 || y !== 103)
    const cluster = maxCluster(tileSet(coords))
    expect(cluster.size).toBe(20)
  })
})

describe('maxSquare', () => {
  it('空集合返回 undefined', () => {
    expect(maxSquare(new Set())).toBeUndefined()
  })

  it('3×3 实心块返回边长 3 与左上角', () => {
    expect(maxSquare(tileSet(tileBlockCoords(100, 100, 3)))).toEqual({
      x: 100,
      y: 100,
      size: 3,
    })
  })

  it('缺一格时最大正方形退为 2×2', () => {
    const coords = tileBlockCoords(100, 100, 3).filter(([x, y]) => x !== 100 || y !== 100)
    expect(maxSquare(tileSet(coords))).toEqual({ x: 101, y: 100, size: 2 })
  })

  it('中间整行为空时不会跨行拼出正方形', () => {
    const tiles = tileSet([
      ...tileBlockCoords(100, 100, 2),
      ...tileBlockCoords(100, 102, 2),
    ])
    expect(maxSquare(tiles)).toEqual({ x: 100, y: 100, size: 2 })
  })

  it('并列时按 y、x 升序取第一个（确定性）', () => {
    const tiles = tileSet([
      ...tileBlockCoords(100, 100, 2),
      ...tileBlockCoords(200, 100, 2),
    ])
    expect(maxSquare(tiles)).toEqual({ x: 100, y: 100, size: 2 })
  })
})

describe('buildExplorer', () => {
  it('多轨迹合并去重，并给出连通块与正方形', () => {
    const first = tileBlock(100, 100, 3)
    // 第二条轨迹重复同一 3×3 区域（验证去重），第三条只有一个远处瓦片
    const second = tileBlock(100, 100, 3)
    const result = buildExplorer([first, second, [tileCenter(110, 110)]])

    expect(result.tileCount).toBe(10)
    expect(result.clusterSize).toBe(1)
    expect(result.clusterTiles).toEqual([{ x: 101, y: 101 }])
    expect(result.square).toEqual({ x: 100, y: 100, size: 3 })
    expect(result.squareSize).toBe(3)
    expect(result.tiles).toHaveLength(10)
    // 输出按 y、x 升序
    expect(result.tiles[0]).toEqual({ x: 100, y: 100 })
    expect(result.tiles.at(-1)).toEqual({ x: 110, y: 110 })
  })

  it('空轨迹返回全 0 与 undefined 正方形', () => {
    expect(buildExplorer([])).toEqual({
      tileCount: 0,
      clusterSize: 0,
      squareSize: 0,
      square: undefined,
      tiles: [],
      clusterTiles: [],
    })
    expect(buildExplorer([[], []])).toEqual({
      tileCount: 0,
      clusterSize: 0,
      squareSize: 0,
      square: undefined,
      tiles: [],
      clusterTiles: [],
    })
  })

  it('keyToTile 与 tileKey 互为逆运算', () => {
    const key = tileKey(123, 456)
    expect(keyToTile(key)).toEqual({ x: 123, y: 456 })
  })
})

/**
 * 构造 size×size 实心块的瓦片坐标（与 tileBlock 的点坐标对应）。
 *
 * @param baseX 起始列
 * @param baseY 起始行
 * @param size 边长
 * @returns [x, y] 列表
 */
function tileBlockCoords(baseX: number, baseY: number, size: number): [number, number][] {
  const coords: [number, number][] = []
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      coords.push([baseX + x, baseY + y])
    }
  }
  return coords
}
