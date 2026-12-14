/**
 * 活动轨迹地图测试（全屏查看 + 起终点标识 + 尺寸变化重新适配视野 + 底图模式角标）。
 *
 * - 渲染全屏按钮、起点圆点与终点黑白格旗标；
 * - 点击全屏按钮对包裹层调用 requestFullscreen（jsdom 未实现 Fullscreen API，补 stub）；
 * - 着色模式下仍渲染地图；
 * - 容器尺寸变化（全屏进出/窗口缩放）重新 fitBounds，用户手动操作后不再强行拉回；
 * - 底图模式角标只在非回放态出现（回放态由控制条内的紧凑版负责）。
 */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Map as LeafletMap } from 'leaflet'
import ActivityMap from '@/map/ActivityMap'
import { TILE_FALLBACK_STORAGE_KEY } from '@/map/tileSources'
import type { RoutePoint } from '@/types/activity'

// jsdom 未实现 Fullscreen API：补 stub（文件级，每个测试文件独立 jsdom 环境）
const requestFullscreenStub = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
Element.prototype.requestFullscreen = requestFullscreenStub

/** 构造两个坐标点（满足最小可绘制轨迹） */
const TWO_POINTS: RoutePoint[] = [
  { timestamp: 0, latitude: 31.2, longitude: 121.5 },
  { timestamp: 10, latitude: 31.201, longitude: 121.501 },
]

describe('活动轨迹地图', () => {
  it('渲染全屏按钮与起终点标识（终点为黑白格旗标）', () => {
    const { container } = render(<ActivityMap points={TWO_POINTS} />)

    expect(screen.getByRole('button', { name: '全屏查看' })).toBeInTheDocument()
    // 终点黑白格旗标（divIcon）
    expect(container.querySelector('.activity-map__finish-marker')).not.toBeNull()
  })

  it('点击全屏按钮对包裹层调用 requestFullscreen', async () => {
    requestFullscreenStub.mockClear()
    const { container } = render(<ActivityMap points={TWO_POINTS} />)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: '全屏查看' }))

    expect(requestFullscreenStub).toHaveBeenCalledTimes(1)
    // 调用对象为全屏包裹层（地图外层 div）
    expect(requestFullscreenStub.mock.contexts[0]).toBe(
      container.querySelector('.map-fullscreen-wrapper'),
    )
  })

  it('轨迹点不足时显示占位提示，不渲染全屏按钮', () => {
    render(<ActivityMap points={[{ timestamp: 0, latitude: 31.2, longitude: 121.5 }]} />)

    expect(screen.getByText('该活动没有坐标轨迹')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '全屏查看' })).toBeNull()
  })

  it('传入 hoverPoint 时渲染悬停圆点（爬坡剖面联动）', () => {
    const { container } = render(
      <ActivityMap
        points={TWO_POINTS}
        hoverPoint={{ latitude: 31.2, longitude: 121.5 }}
      />,
    )

    // react-leaflet CircleMarker 以 circle 元素输出，取 radius=7 的悬停圆点
    const hoverCircles = Array.from(container.querySelectorAll('.leaflet-overlay-pane circle'))
    const hoverCircle = hoverCircles.find((circle) => circle.getAttribute('r') === '7')
    expect(hoverCircle).not.toBeNull()
  })

  it('不传 hoverPoint 时不渲染悬停圆点', () => {
    const { container } = render(<ActivityMap points={TWO_POINTS} />)

    const hoverCircles = Array.from(container.querySelectorAll('.leaflet-overlay-pane circle'))
    expect(hoverCircles.some((circle) => circle.getAttribute('r') === '7')).toBe(false)
  })
})

describe('区间选区高亮与视野适配', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** 五点轨迹（每 10 秒一点），供区间截取 */
  const FIVE_POINTS: RoutePoint[] = [0, 1, 2, 3, 4].map((index) => ({
    timestamp: index * 10,
    latitude: 31.2 + index * 0.001,
    longitude: 121.5 + index * 0.001,
  }))

  it('传入 selection 时在轨迹之上渲染琥珀色高亮折线', () => {
    const { container } = render(
      <ActivityMap points={FIVE_POINTS} selection={{ startTimestamp: 10, endTimestamp: 30 }} />,
    )

    const highlight = Array.from(
      container.querySelectorAll('.leaflet-overlay-pane path'),
    ).find((path) => path.getAttribute('stroke') === '#f59e0b')
    expect(highlight).not.toBeUndefined()
    expect(highlight).toHaveAttribute('stroke-width', '6')
    expect(highlight).toHaveAttribute('stroke-opacity', '0.9')
  })

  it('新区间变化时 fitBounds 到该段（padding 32 / animate true），清除时不重置视野', () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    const { rerender } = render(<ActivityMap points={FIVE_POINTS} />)

    rerender(<ActivityMap points={FIVE_POINTS} selection={{ startTimestamp: 10, endTimestamp: 30 }} />)

    const fitCall = fitBounds.mock.calls.find(
      ([, options]) => (options as { animate?: boolean } | undefined)?.animate === true,
    )
    expect(fitCall).toBeDefined()
    // 闭区间 10~30 覆盖 t=10/20/30 三个点
    expect(fitCall![0]).toHaveLength(3)
    expect(fitCall![1]).toEqual(expect.objectContaining({ padding: [32, 32], animate: true }))

    const callsAfterSelect = fitBounds.mock.calls.length
    rerender(<ActivityMap points={FIVE_POINTS} />)
    expect(fitBounds.mock.calls.length).toBe(callsAfterSelect)
  })

  it('区间内不足 2 点时不高亮也不适配视野', () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    const { container } = render(
      <ActivityMap points={FIVE_POINTS} selection={{ startTimestamp: 10, endTimestamp: 15 }} />,
    )

    expect(
      Array.from(container.querySelectorAll('.leaflet-overlay-pane path')).some(
        (path) => path.getAttribute('stroke') === '#f59e0b',
      ),
    ).toBe(false)
    expect(
      fitBounds.mock.calls.some(
        ([, options]) => (options as { animate?: boolean } | undefined)?.animate === true,
      ),
    ).toBe(false)
  })
})

describe('尺寸变化时重新适配视野', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('容器 resize（全屏进出/窗口缩放）后重新 fitBounds', () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    render(<ActivityMap points={TWO_POINTS} />)

    // MapContainer 的 bounds 属性也会触发一次，取渲染后的基线
    const baseline = fitBounds.mock.calls.length
    expect(baseline).toBeGreaterThan(0)
    // 从 fitBounds 的 this 上取到地图实例（jsdom 无真实尺寸，无法经 DOM 触发 resize）
    const map = fitBounds.mock.contexts[0] as LeafletMap

    act(() => {
      map.fire('resize', { oldSize: undefined, newSize: undefined })
    })

    expect(fitBounds.mock.calls.length).toBe(baseline + 1)
  })

  it('用户手动拖拽过地图后，尺寸变化不再强行适配（不打断用户）', () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    render(<ActivityMap points={TWO_POINTS} />)
    const map = fitBounds.mock.contexts[0] as LeafletMap
    const baseline = fitBounds.mock.calls.length

    act(() => {
      map.fire('dragstart')
      map.fire('resize', { oldSize: undefined, newSize: undefined })
    })

    expect(fitBounds.mock.calls.length).toBe(baseline)
  })

  it('切换轨迹后重置用户操作标记，尺寸变化重新适配', () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    const { rerender } = render(<ActivityMap points={TWO_POINTS} />)
    const map = fitBounds.mock.contexts[0] as LeafletMap

    act(() => {
      map.fire('dragstart')
    })

    // 换一条轨迹（新的坐标数组）→ 重新适配并把用户操作标记清零
    const nextPoints: RoutePoint[] = [
      { timestamp: 0, latitude: 30.1, longitude: 120.1 },
      { timestamp: 10, latitude: 30.2, longitude: 120.2 },
    ]
    rerender(<ActivityMap points={nextPoints} />)
    const baseline = fitBounds.mock.calls.length

    act(() => {
      map.fire('resize', { oldSize: undefined, newSize: undefined })
    })

    expect(fitBounds.mock.calls.length).toBe(baseline + 1)
  })

  it('导出录制态：包裹层挂舞台类、地图容器挂录制画框类', () => {
    const { container, rerender } = render(<ActivityMap points={TWO_POINTS} />)
    expect(container.querySelector('.map-export-stage')).toBeNull()
    expect(container.querySelector('.map-export-frame')).toBeNull()

    rerender(<ActivityMap points={TWO_POINTS} exportStage />)
    expect(container.querySelector('.map-export-stage')).not.toBeNull()
    expect(container.querySelector('.map-export-frame')).not.toBeNull()
  })

  it('导出录制态忽略用户操作标记：拖过地图后尺寸变化仍重新适配', () => {
    const fitBounds = vi.spyOn(LeafletMap.prototype, 'fitBounds')
    const { rerender } = render(<ActivityMap points={TWO_POINTS} />)
    const map = fitBounds.mock.contexts[0] as LeafletMap

    // 用户先拖过地图（正常态下此后不再自动适配）
    act(() => {
      map.fire('dragstart')
    })
    act(() => {
      map.fire('resize', { oldSize: undefined, newSize: undefined })
    })
    expect(fitBounds.mock.calls.length).toBe(1)

    // 进入录制态：必须无条件重新适配，否则成片取景会停在用户拖拽的位置
    rerender(<ActivityMap points={TWO_POINTS} exportStage />)
    const baseline = fitBounds.mock.calls.length
    act(() => {
      map.fire('resize', { oldSize: undefined, newSize: undefined })
    })

    expect(fitBounds.mock.calls.length).toBe(baseline + 1)
  })
})

describe('底图模式角标（非回放态入口）', () => {
  afterEach(() => {
    sessionStorage.clear()
  })

  it('非回放态渲染三段模式角标，当前项为「正常」', () => {
    const { container } = render(<ActivityMap points={TWO_POINTS} />)

    expect(container.querySelector('.map-mode-switcher')).not.toBeNull()
    expect(screen.getByRole('button', { name: '正常' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '卫星' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: '卫星+路网' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('点击模式按钮回调父级（角标自身不持状态）', async () => {
    const onMapModeChange = vi.fn()
    render(<ActivityMap points={TWO_POINTS} onMapModeChange={onMapModeChange} />)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: '卫星' }))

    expect(onMapModeChange).toHaveBeenCalledWith('satellite')
  })

  it('受控模式：mapMode 为卫星时对应段为当前项', () => {
    render(<ActivityMap points={TWO_POINTS} mapMode="satellite" />)

    expect(screen.getByRole('button', { name: '卫星' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '正常' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('回放态隐藏角标（改由回放控制条内的紧凑版负责，避免重复堆叠）', () => {
    const { container, rerender } = render(<ActivityMap points={TWO_POINTS} />)
    expect(container.querySelector('.map-mode-switcher')).not.toBeNull()

    rerender(<ActivityMap points={TWO_POINTS} replayEnabled />)

    expect(container.querySelector('.map-mode-switcher')).toBeNull()
  })

  it('底图降级为 OSM 时三段整体禁用', () => {
    sessionStorage.setItem(TILE_FALLBACK_STORAGE_KEY, 'osm')

    render(<ActivityMap points={TWO_POINTS} />)

    expect(screen.getByRole('button', { name: '正常' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '卫星' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '卫星+路网' })).toBeDisabled()
  })
})
