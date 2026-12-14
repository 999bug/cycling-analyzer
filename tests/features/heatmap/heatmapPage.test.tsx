/**
 * 骑行热力图页集成测试（规格 §39）。
 *
 * 通过 vi.mock 注入独立数据库实例 + fake-indexeddb：
 * 空库/无坐标活动 → 引导文案；含坐标活动 → 轨迹计数与地图渲染；
 * 仓库异常 → 错误文案；右下角底图模式切换 → 记忆写入 + 热力线按底图换色。
 */
import 'fake-indexeddb/auto'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/storage/db'
import { DexieActivityRepository } from '@/storage/repositories/activityRepository'
import { useDataSourceStore } from '@/stores/dataSourceStore'
import HeatmapPage from '@/pages/HeatmapPage'
import { TILE_FALLBACK_STORAGE_KEY } from '@/map/tileSources'
import { EXPLORER_ZOOM } from '@/features/heatmap/explorerTiles'
import type { Activity, ActivityRecord } from '@/types/activity'

// 页面使用全局 db 单例：mock 模块导出独立的测试数据库实例（文件内共享）
vi.mock('@/storage/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/storage/db')>()
  return { ...actual, db: new actual.CyclingDatabase() }
})

/** 测试数据库实例（vi.mock 注入，页面与测试共享） */
const testDb = db

/** 空态引导文案 */
const EMPTY_GUIDE = /还没有可展示的骑行轨迹/

beforeEach(async () => {
  // 清空各表而非删除数据库：vi.mock 共享单实例，delete() 后实例不可复用
  await testDb.activities.clear()
  // 逐点数据三种布局全部清理：v9 分片是当前主存储，blobs 与旧逐点行表是迁移残留，
  // 只清其一会让上一条用例的数据从兜底路径漏进来
  await testDb.activity_records.clear()
  await testDb.activity_blobs.clear()
  await testDb.activity_chunks.clear()
  await testDb.scan_cache.clear()
  // 数据源复位：默认有效源为本地
  localStorage.clear()
  // 瓦片源降级记忆（sessionStorage）复位，避免上一个用例的 OSM 降级串味
  sessionStorage.clear()
  useDataSourceStore.setState({ source: 'author', authorAvailable: false, authorName: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/**
 * 构造测试活动。
 *
 * @param id 活动 ID
 * @param records 逐点记录（可含坐标或不含）
 * @param overrides 需要覆盖的摘要字段（如 startTime：扫描缓存键含开始时间，换值可强制重扫）
 * @returns 活动（含逐点记录）
 */
function makeActivity(
  id: string,
  records: ActivityRecord[],
  overrides: Partial<Activity> = {},
): Activity {
  return {
    id,
    fileId: `file-${id}`,
    fileName: `${id}.fit`,
    fingerprint: `fp-${id}`,
    activityType: 'cycling',
    startTime: '2026-08-01T08:00:00.000Z',
    endTime: '2026-08-01T09:00:00.000Z',
    duration: 3600,
    elapsedTime: 3600,
    distance: 30000,
    elevationGain: 100,
    records,
    ...overrides,
  }
}

/**
 * 构造一条含坐标的轨迹记录列表。
 *
 * @param baseLat 基准纬度
 * @param baseLng 基准经度
 * @param count 点数
 */
function makeTrackRecords(baseLat: number, baseLng: number, count: number): ActivityRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: index * 10,
    latitude: baseLat + index * 0.001,
    longitude: baseLng + index * 0.001,
  }))
}

/** zoom-14 瓦片总数与赤道处单块瓦片的经度跨度 */
const EXPLORER_TILE_COUNT = 2 ** EXPLORER_ZOOM
const EXPLORER_TILE_SPAN = 360 / EXPLORER_TILE_COUNT

/**
 * 构造覆盖 size×size 瓦片块的蛇形轨迹（相邻点只跨 0/1 格，避免补格引入额外瓦片）。
 *
 * @param baseX 起始瓦片列
 * @param baseY 起始瓦片行
 * @param size 边长（瓦片）
 * @returns 轨迹记录
 */
function makeExplorerGridRecords(baseX: number, baseY: number, size: number): ActivityRecord[] {
  const records: ActivityRecord[] = []
  let timestamp = 0
  for (let row = 0; row < size; row += 1) {
    const columns = Array.from({ length: size }, (_, index) => index)
    if (row % 2 === 1) {
      columns.reverse()
    }
    for (const column of columns) {
      const x = baseX + column
      const y = baseY + row
      const longitude = (x + 0.5) * EXPLORER_TILE_SPAN - 180
      const n = Math.PI - (2 * Math.PI * (y + 0.5)) / EXPLORER_TILE_COUNT
      const latitude = (Math.atan(Math.sinh(n)) * 180) / Math.PI
      records.push({ timestamp, latitude, longitude })
      timestamp += 10
    }
  }
  return records
}

describe('骑行热力图页', () => {
  it('空库显示引导文案', async () => {
    render(<HeatmapPage />)

    expect(await screen.findByText(EMPTY_GUIDE)).toBeInTheDocument()
  })

  it('全部活动无坐标时显示引导文案', async () => {
    const repo = new DexieActivityRepository(testDb)
    await repo.addActivity(makeActivity('act-1', [{ timestamp: 0 }, { timestamp: 10 }]))
    render(<HeatmapPage />)

    expect(await screen.findByText(EMPTY_GUIDE)).toBeInTheDocument()
  })

  it('含坐标活动显示轨迹计数与地图（无坐标活动不计入）', async () => {
    const repo = new DexieActivityRepository(testDb)
    await repo.addActivity(makeActivity('act-1', makeTrackRecords(31.2, 121.5, 20)))
    await repo.addActivity(makeActivity('act-2', makeTrackRecords(30.6, 104.0, 15)))
    // 无坐标活动：不计入轨迹数
    await repo.addActivity(makeActivity('act-3', [{ timestamp: 0 }, { timestamp: 10 }]))
    const { container } = render(<HeatmapPage />)

    expect(await screen.findByText(/共 2 条轨迹/)).toBeInTheDocument()
    // 区域覆盖统计：两条轨迹分属不同城市，网格数 ≥ 2
    expect(screen.getByText(/已探索 \d+ 个 1km 网格（约 [\d.]+ km²）/)).toBeInTheDocument()
    // 探索瓦片统计：摘要追加 zoom-14 瓦片 / 最大连通块 / 最大正方形
    expect(screen.getByText(/zoom-14 瓦片 \d+ 个/)).toBeInTheDocument()
    expect(screen.getByText(/最大连通块 \d+ 块/)).toBeInTheDocument()
    expect(screen.getByText(/最大正方形 (\d+×\d+|—)/)).toBeInTheDocument()
    // Leaflet 地图容器已渲染
    expect(container.querySelector('.leaflet-container')).not.toBeNull()
    // 全屏查看按钮悬浮于地图右上角
    expect(screen.getByRole('button', { name: '全屏查看' })).toBeInTheDocument()
    // 探索格开关默认关闭（不持久化）
    expect(screen.getByRole('button', { name: '显示探索格' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('探索格开关：开启后叠加 zoom-14 瓦片矩形，关闭后移除', async () => {
    const repo = new DexieActivityRepository(testDb)
    // 3×3 瓦片块：最大正方形 3×3，内部格只有中心 1 格
    await repo.addActivity(
      makeActivity('act-explorer', makeExplorerGridRecords(8000, 8000, 3), {
        startTime: '2026-09-03T08:00:00.000Z',
        endTime: '2026-09-03T09:00:00.000Z',
      }),
    )
    const { container } = render(<HeatmapPage />)

    expect(await screen.findByText(/共 1 条轨迹/)).toBeInTheDocument()
    expect(screen.getByText(/zoom-14 瓦片 9 个/)).toBeInTheDocument()
    expect(screen.getByText(/最大连通块 1 块/)).toBeInTheDocument()
    expect(screen.getByText(/最大正方形 3×3/)).toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: '显示探索格' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(container.querySelector('path[stroke="#22c55e"]')).toBeNull()

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    // 图层以矩形 path 叠加（jsdom 无 Canvas 2D → 组件自动降级 SVG renderer）
    await waitFor(() => {
      expect(container.querySelector('path[stroke="#22c55e"]')).not.toBeNull()
    })

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => {
      expect(container.querySelector('path[stroke="#22c55e"]')).toBeNull()
    })
  })

  it('只有 1 个坐标点的轨迹不可绘制，显示引导文案', async () => {
    const repo = new DexieActivityRepository(testDb)
    await repo.addActivity(
      makeActivity('act-1', [{ timestamp: 0, latitude: 31.2, longitude: 121.5 }]),
    )
    render(<HeatmapPage />)

    expect(await screen.findByText(EMPTY_GUIDE)).toBeInTheDocument()
  })

  it('仓库异常时显示错误文案', async () => {
    vi.spyOn(DexieActivityRepository.prototype, 'listAllSummaries').mockRejectedValue(
      new Error('db down'),
    )
    render(<HeatmapPage />)

    expect(await screen.findByText('加载失败，请刷新重试')).toBeInTheDocument()
  })

  it('作者模式使用 CI 预计算轨迹（不经本地全量扫描）', async () => {
    // 本地库放一条含坐标活动：author 分支不应读到它
    const repo = new DexieActivityRepository(testDb)
    await repo.addActivity(makeActivity('local-1', makeTrackRecords(31.2, 121.5, 20)))

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('author-data/precomputed/tracks.json')) {
          return new Response(
            JSON.stringify({
              toleranceMeters: 10,
              tracks: [
                [
                  [40.0, 116.3],
                  [40.01, 116.31],
                ],
                [
                  [39.9, 116.4],
                  [39.91, 116.41],
                ],
              ],
            }),
            { status: 200 },
          )
        }
        return new Response('not found', { status: 404 })
      }),
    )
    useDataSourceStore.setState({ source: 'author', authorAvailable: true, authorName: 'Saul' })
    render(<HeatmapPage />)

    // 2 条作者轨迹（本地那条不计入）
    expect(await screen.findByText(/共 2 条轨迹/)).toBeInTheDocument()
  })

  it('右下角底图模式控件：切换卫星仅本页生效（不写记忆），热力线换亮紫加浓', async () => {
    const repo = new DexieActivityRepository(testDb)
    // 轨迹扫描缓存以「数量|总距离|开始时间|名称」为键（不含活动 ID）：换个开始时间，
    // 避免命中同文件其它用例写入的空轨迹缓存
    await repo.addActivity(
      makeActivity('act-satellite', makeTrackRecords(31.2, 121.5, 20), {
        startTime: '2026-09-01T08:00:00.000Z',
        endTime: '2026-09-01T09:00:00.000Z',
      }),
    )
    const { container } = render(<HeatmapPage />)

    expect(await screen.findByText(/共 1 条轨迹/)).toBeInTheDocument()
    // 默认「正常」：深紫 + 低透明度（浅色矢量瓦片上对比度高）
    expect(screen.getByRole('button', { name: '正常' })).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelector('path[stroke="#9333ea"]')).not.toBeNull()

    await userEvent.click(screen.getByRole('button', { name: '卫星' }))

    expect(screen.getByRole('button', { name: '卫星' })).toHaveAttribute('aria-pressed', 'true')
    // 2.62.0 起底图模式不持久化：切换只改本页状态，刷新回到「正常」
    expect(localStorage.getItem('cycling-map-mode')).toBeNull()
    // 卫星底图是暗色影像：热力线换亮紫并提高不透明度（0.45 → 0.7）
    expect(container.querySelector('path[stroke="#c084fc"]')).not.toBeNull()
    expect(container.querySelector('path[stroke-opacity="0.7"]')).not.toBeNull()
  })

  it('底图降级为 OSM 时右下角控件整组禁用', async () => {
    sessionStorage.setItem(TILE_FALLBACK_STORAGE_KEY, 'osm')
    const repo = new DexieActivityRepository(testDb)
    await repo.addActivity(
      makeActivity('act-osm-fallback', makeTrackRecords(31.2, 121.5, 20), {
        startTime: '2026-09-02T08:00:00.000Z',
        endTime: '2026-09-02T09:00:00.000Z',
      }),
    )
    render(<HeatmapPage />)

    expect(await screen.findByText(/共 1 条轨迹/)).toBeInTheDocument()
    for (const label of ['正常', '卫星', '卫星+路网']) {
      expect(screen.getByRole('button', { name: label })).toBeDisabled()
    }
  })
})
