/**
 * 骑行热力图页（规格 §39 P2）。
 *
 * 将全部活动的轨迹以低透明度折线叠加绘制，重合路段颜色自然加深，
 * 形成"热力"效果（无新依赖，纯 Leaflet Polyline 叠加）。
 * 轨迹抽稀复用 Douglas-Peucker（simplifyRoute），加载期间显示进度，
 * 无坐标数据时显示引导文案（不伪造）。
 * 支持右上角按钮全屏查看（mapFullscreen），缩放控件统一在右下角；
 * 右下角另有底图模式切换（正常 / 卫星 / 卫星+路网，MapModeSwitcher），记忆与详情页共用。
 *
 * 探索瓦片：按 zoom-14 Web Mercator 瓦片
 * 统计已探索瓦片数、最大 4 连通块与最大正方形；开启「显示探索格」后在地图上
 * 叠加半透明色块。统计与绘制相互独立：统计始终基于 WGS-84 原始轨迹，
 * 绘制时再按当前底图坐标系投影，保证与轨迹/底图对齐。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Polyline, useMap } from 'react-leaflet'
import { canvas, rectangle, svg, type Rectangle, type Renderer } from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { FallbackTileLayer } from '@/map/FallbackTileLayer'
import MapModeSwitcher from '@/map/MapModeSwitcher'
import { useMapMode } from '@/map/useMapMode'
import { simplifyRoute } from '@/map/simplify'
import {
  isGcjSource,
  loadStoredSourceIndex,
  mapSystem,
  storeSourceIndex,
} from '@/map/tileSources'
import { applyOffsetMeters, toWgs84, type CoordinateSystem } from '@/geo/coordinateSystem'
import { projectPoint } from '@/geo/projection'
import { buildGridCoverage } from '@/features/heatmap/gridCoverage'
import {
  buildExplorer,
  tileBounds,
  type ExplorerBuildResult,
  type ExplorerTile,
} from '@/features/heatmap/explorerTiles'
import { SCAN_CACHE_HEATMAP, loadScanCache, saveScanCache, summariesScanKey } from '@/storage/scanCache'
import {
  FullscreenSync,
  MapFullscreenButton,
  ZoomControlBottomRight,
} from '@/map/mapFullscreen'
import { useActivityRepository } from '@/hooks/useActivityRepository'
import { SectionBoundary } from '@/components/SectionBoundary'
import { selectEffectiveSource, useDataSourceStore } from '@/stores/dataSourceStore'
import { defaultSnapshotClient } from '@/storage/authorData/snapshotClient'
import { listCyclingSummaries } from '@/features/activity/cyclingScope'
import '@/pages/HeatmapPage.css'

/** 轨迹抽稀阈值（米）：热力图只看路线分布，允许更大的简化 */
const HEATMAP_SIMPLIFY_TOLERANCE_METERS = 10

/** 一条可绘制轨迹至少需要 2 个点 */
const MIN_TRACK_POINTS = 2

/** 热力线颜色（矢量底图：深紫，浅色瓦片上对比度高，与轨迹路线主蓝 #4f8cff 明显区分） */
const TRACK_COLOR = '#9333ea'

/** 热力线颜色（卫星底图：亮紫，暗色影像纹理上才看得清） */
const TRACK_COLOR_SATELLITE = '#c084fc'

/** 热力线宽（像素）：略粗保证远景缩放时可见 */
const TRACK_WEIGHT = 3

/** 热力线透明度（矢量底图 / 卫星底图；低透明度叠加，重合越多越深） */
const TRACK_OPACITY = 0.45
const TRACK_OPACITY_SATELLITE = 0.7

/** 探索格颜色：绿色在浅色矢量底图与暗色卫星影像上都可读 */
const EXPLORER_COLOR = '#22c55e'

/** 探索格填充透明度：足够分辨范围，又不盖住底图路网与热力线 */
const EXPLORER_FILL_OPACITY = 0.12

/** 探索格边框透明度 / 线宽 */
const EXPLORER_BORDER_OPACITY = 0.35
const EXPLORER_BORDER_WEIGHT = 1

/** 最大正方形高亮轮廓：更亮更粗，便于在密集色块中认出 */
const EXPLORER_EMPHASIS_OPACITY = 0.9
const EXPLORER_EMPHASIS_WEIGHT = 2

/**
 * 绘制降级阈值：超过该瓦片数时不再逐格画矩形，只画最大连通块与最大正方形的
 * 外包矩形，避免一次创建上万个 Leaflet Path 卡死页面。统计数字不受影响。
 */
const EXPLORER_RENDER_LIMIT = 5000

/** 探索格专用地图 pane：z-index 低于 overlayPane(400)，色块压在轨迹线下方 */
const EXPLORER_PANE = 'heatmap-explorer-pane'

/** 探索格 pane 的 z-index（tilePane 200 < 350 < overlayPane 400） */
const EXPLORER_PANE_Z_INDEX = 350

/** 经纬度元组（Leaflet 坐标） */
type LatLng = [number, number]

/**
 * 轨迹扫描模块级缓存（性能优化）：key = summariesScanKey。
 * 全量轨迹加载+抽稀成本高，活动集合指纹不变时直接复用（离开再回来秒开）。
 */
let trackScanCache: { key: string; tracks: LatLng[][] } | null = null

/** 加载状态：loading / empty（无轨迹）/ ready / error */
type LoadState = 'loading' | 'empty' | 'ready' | 'error'

/**
 * 自动适配视野子组件：把所有轨迹点纳入地图视野。
 *
 * @param tracks 轨迹列表（每条为经纬度元组数组）
 */
function FitAllBounds({ tracks }: { tracks: LatLng[][] }) {
  const map = useMap()
  useEffect(() => {
    const all = tracks.flat()
    if (all.length >= MIN_TRACK_POINTS) {
      map.fitBounds(all, { padding: [24, 24] })
    }
  }, [map, tracks])
  return null
}

/**
 * 当前环境是否支持 Canvas 2D（jsdom 等无 canvas 实现的环境返回 false）。
 * 不支持时降级到 SVG renderer，绘制结果一致、只是瓦片数多时性能差一些。
 */
function supportsCanvasRendering(): boolean {
  // jsdom 只有 getContext 的空实现（调用会打印 Not implemented），
  // CanvasRenderingContext2D 不存在即可判定为不支持，直接降级
  if (typeof CanvasRenderingContext2D === 'undefined') {
    return false
  }
  try {
    return document.createElement('canvas').getContext('2d') !== null
  } catch {
    return false
  }
}

/**
 * 创建探索格专用 renderer（优先 Canvas：上万个矩形只产生一个 canvas 节点）。
 */
function createExplorerRenderer(): Renderer {
  return supportsCanvasRendering()
    ? canvas({ padding: 0.5, pane: EXPLORER_PANE })
    : svg({ padding: 0.5, pane: EXPLORER_PANE })
}

/**
 * 求一批瓦片的外包矩形（瓦片坐标）。
 *
 * @param tiles 瓦片列表
 * @returns 外包矩形；空列表返回 undefined
 */
function tileListBounds(
  tiles: readonly ExplorerTile[],
): { minX: number; minY: number; maxX: number; maxY: number } | undefined {
  if (tiles.length === 0) {
    return undefined
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const tile of tiles) {
    minX = Math.min(minX, tile.x)
    minY = Math.min(minY, tile.y)
    maxX = Math.max(maxX, tile.x)
    maxY = Math.max(maxY, tile.y)
  }
  return { minX, minY, maxX, maxY }
}

/** 探索格图层参数 */
interface ExplorerLayerProps {
  /** 是否显示 */
  enabled: boolean

  /** 探索瓦片汇总结果（useMemo 稳定引用） */
  explorer: ExplorerBuildResult

  /** 绘制坐标系：null = WGS-84，否则投影到对应底图坐标系 */
  projectTo: CoordinateSystem | null
}

/**
 * 探索格图层（MapContainer 子组件）。
 *
 * 性能约定：
 * - 用单个 Canvas renderer 承载全部矩形，不为每个瓦片创建 react-leaflet 组件；
 * - 矩形 interactive: false，不参与命中测试；
 * - 瓦片超过 EXPLORER_RENDER_LIMIT 时降级为「最大连通块 + 最大正方形」两个
 *   外包矩形（统计数字仍来自完整集合），避免上万个 Path 卡死页面；
 * - 开关关闭 / 组件卸载时移除全部矩形与 renderer。
 *
 * @param props 图层参数
 */
function ExplorerLayer({ enabled, explorer, projectTo }: ExplorerLayerProps) {
  const map = useMap()

  useEffect(() => {
    if (!enabled || explorer.tileCount === 0) {
      return undefined
    }

    // 专用 pane：压在轨迹线（overlayPane，z-index 400）下方
    if (map.getPane(EXPLORER_PANE) === undefined) {
      const pane = map.createPane(EXPLORER_PANE)
      pane.style.zIndex = String(EXPLORER_PANE_Z_INDEX)
      pane.style.pointerEvents = 'none'
    }

    const renderer = createExplorerRenderer()
    const layers: Rectangle[] = []

    // 瓦片边界是 WGS-84；底图为 GCJ-02 时逐角投影，保证色块与轨迹/底图对齐
    const toDisplay = (latitude: number, longitude: number) =>
      projectTo === null
        ? { latitude, longitude }
        : projectPoint({ latitude, longitude }, { to: projectTo })

    /**
     * 添加一个瓦片矩形（可跨多格，用于正方形/连通块外包框）。
     *
     * @param minX 左列
     * @param minY 上行
     * @param maxX 右列
     * @param maxY 下行
     * @param options fill = 是否填充；emphasized = 是否用高亮描边
     */
    const addArea = (
      minX: number,
      minY: number,
      maxX: number,
      maxY: number,
      options: { fill: boolean; emphasized: boolean },
    ) => {
      const topLeft = tileBounds({ x: minX, y: minY })
      const bottomRight = tileBounds({ x: maxX, y: maxY })
      const northWest = toDisplay(topLeft.north, topLeft.west)
      const southEast = toDisplay(bottomRight.south, bottomRight.east)
      const layer = rectangle(
        [
          [northWest.latitude, northWest.longitude],
          [southEast.latitude, southEast.longitude],
        ],
        {
          renderer,
          pane: EXPLORER_PANE,
          interactive: false,
          bubblingMouseEvents: false,
          color: EXPLORER_COLOR,
          weight: options.emphasized ? EXPLORER_EMPHASIS_WEIGHT : EXPLORER_BORDER_WEIGHT,
          opacity: options.emphasized ? EXPLORER_EMPHASIS_OPACITY : EXPLORER_BORDER_OPACITY,
          fill: options.fill,
          fillColor: EXPLORER_COLOR,
          fillOpacity: EXPLORER_FILL_OPACITY,
        },
      )
      layer.addTo(map)
      layers.push(layer)
    }

    if (explorer.tileCount > EXPLORER_RENDER_LIMIT) {
      // 降级：只画外包轮廓（最大连通块可能为空，此时只画正方形）
      const cluster = tileListBounds(explorer.clusterTiles)
      if (cluster !== undefined) {
        addArea(cluster.minX, cluster.minY, cluster.maxX, cluster.maxY, {
          fill: false,
          emphasized: false,
        })
      }
      if (explorer.square !== undefined) {
        const square = explorer.square
        addArea(square.x, square.y, square.x + square.size - 1, square.y + square.size - 1, {
          fill: false,
          emphasized: true,
        })
      }
    } else {
      for (const tile of explorer.tiles) {
        addArea(tile.x, tile.y, tile.x, tile.y, { fill: true, emphasized: false })
      }
      // 最大正方形额外描一圈高亮边，便于在密集色块中定位
      if (explorer.square !== undefined) {
        const square = explorer.square
        addArea(square.x, square.y, square.x + square.size - 1, square.y + square.size - 1, {
          fill: false,
          emphasized: true,
        })
      }
    }

    return () => {
      for (const layer of layers) {
        map.removeLayer(layer)
      }
      if (map.hasLayer(renderer)) {
        map.removeLayer(renderer)
      }
    }
  }, [map, enabled, explorer, projectTo])

  return null
}

/**
 * 骑行热力图页面。
 */
function HeatmapPage() {
  const [state, setState] = useState<LoadState>('loading')
  const [tracks, setTracks] = useState<LatLng[][]>([])
  // 当前瓦片源索引：默认高德；本会话已降级过则直接使用 OSM
  const [sourceIndex, setSourceIndex] = useState(() => loadStoredSourceIndex())
  // 底图模式（正常 / 卫星 / 卫星+路网）：与详情页共用同一份记忆
  const [mapMode, setMapMode] = useMapMode()
  // 是否叠加探索格图层（不持久化，进页默认关闭）
  const [showExplorer, setShowExplorer] = useState(false)
  // 全屏包裹层引用：全屏按钮对包裹层调用 Fullscreen API
  const wrapperRef = useRef<HTMLDivElement>(null)
  // 当前数据源的活动仓库（源切换 → 实例变化 → 重新加载）
  const repository = useActivityRepository()
  // 当前数据源（作者源轨迹为 CI 预计算产物，分支见下）
  const source = useDataSourceStore(selectEffectiveSource)

  // 加载全部活动轨迹：摘要列表 → 逐活动加载逐点 → 抽稀取坐标
  useEffect(() => {
    let cancelled = false

    /**
     * 汇总全部活动的抽稀轨迹（无坐标的活动自动剔除）。
     * 命中模块级缓存时跳过全量扫描（性能优化）。
     */
    async function loadTracks() {
      if (source === 'author') {
        // 作者源：CI 预计算抽稀轨迹（免全量逐点下载，约 25MB → 百 KB 级）
        const file = await defaultSnapshotClient.getTracks()
        if (!cancelled) {
          setTracks(file.tracks)
          setState(file.tracks.length > 0 ? 'ready' : 'empty')
        }
        return
      }

      const summaries = await listCyclingSummaries(repository)
      const scanKey = summariesScanKey(summaries)
      // 两级缓存：内存（同会话二次进入零开销）→ IndexedDB 持久化（刷新后免重扫）
      if (trackScanCache !== null && trackScanCache.key === scanKey) {
        if (!cancelled) {
          setTracks(trackScanCache.tracks)
          setState(trackScanCache.tracks.length > 0 ? 'ready' : 'empty')
        }
        return
      }
      const persisted = await loadScanCache<LatLng[][]>(SCAN_CACHE_HEATMAP, scanKey)
      if (persisted !== null) {
        trackScanCache = { key: scanKey, tracks: persisted }
        if (!cancelled) {
          setTracks(persisted)
          setState(persisted.length > 0 ? 'ready' : 'empty')
        }
        return
      }

      // 分批流式读取：一次只驻留一批活动的原始逐点数据，抽稀完立即丢弃。
      // 旧写法一次 bulkGet 全部活动的逐点（实测 500 活动 × 2000 点 = 154MB 峰值），
      // 抽稀后的轨迹仍要全量保留（渲染需要），但原始记录不必
      const summaryById = new Map(summaries.map((summary) => [summary.id, summary]))
      const loaded: LatLng[][] = []
      await repository.iterateRecordBatches(
        summaries.map((summary) => summary.id),
        (batch) => {
          if (cancelled) {
            return false
          }
          for (const [activityId, records] of batch) {
            const summary = summaryById.get(activityId)
            if (summary === undefined) {
              continue
            }
            const points = simplifyRoute(records, HEATMAP_SIMPLIFY_TOLERANCE_METERS)
            if (points.length < MIN_TRACK_POINTS) {
              continue
            }
            // 先按各活动自身坐标系归一化到 WGS-84（含手动微调）再缓存：不同来源的
            // 活动可能用不同坐标系（行者 GCJ-02 / Garmin WGS-84），统一口径后叠加才不会互相错位
            loaded.push(
              points.map((point) => {
                const normalized = toWgs84(point, summary.coordinateSystem ?? 'wgs84')
                const shifted = applyOffsetMeters(
                  normalized,
                  summary.trackOffset?.northMeters ?? 0,
                  summary.trackOffset?.eastMeters ?? 0,
                )
                return [shifted.latitude, shifted.longitude] as LatLng
              }),
            )
          }
        },
      )
      if (cancelled) {
        return
      }
      trackScanCache = { key: scanKey, tracks: loaded }
      // 抽稀产物持久化：刷新后首次进入免重扫（写入失败不阻塞展示）
      void saveScanCache(SCAN_CACHE_HEATMAP, scanKey, loaded)
      if (!cancelled) {
        setTracks(loaded)
        setState(loaded.length > 0 ? 'ready' : 'empty')
      }
    }

    loadTracks().catch((error: unknown) => {
      if (!cancelled) {
        setState('error')
      }
      console.error('Failed to load heatmap tracks', error)
    })
    return () => {
      cancelled = true
    }
  }, [repository, source])

  // 降级回调：切换 OSM 源并记忆（单向，本会话内刷新页面仍直接使用降级源）
  const handleFallback = useCallback(() => {
    setSourceIndex(1)
    storeSourceIndex(1)
  }, [])

  // 当前底图坐标系（高德 GCJ-02 / OSM WGS-84）
  const baseSystem = mapSystem(sourceIndex)

  // 展示轨迹：缓存中的轨迹已统一为 WGS-84，渲染前投影到底图坐标系；
  // 转换仅作用于渲染，缓存中的 WGS-84 元组保持不变
  const displayTracks = useMemo(() => {
    if (baseSystem === 'wgs84') {
      return tracks
    }
    return tracks.map((track) =>
      track.map(([lat, lng]) => {
        const point = projectPoint({ longitude: lng, latitude: lat }, { to: baseSystem })
        return [point.latitude, point.longitude] as LatLng
      }),
    )
  }, [tracks, baseSystem])

  // 区域覆盖统计（0.01° ≈ 1km 网格，骑过即覆盖，重复不计）
  const coverage = useMemo(() => buildGridCoverage(tracks), [tracks])

  // 探索瓦片统计：基于已过滤的 WGS-84 骑行轨迹（tracks 已由 listCyclingSummaries 过滤）。
  // Leaflet 元组是 [lat, lng]，这里转成领域字段命名后交给纯函数模块。
  const explorer = useMemo(
    () =>
      buildExplorer(
        tracks.map((track) =>
          track.map(([latitude, longitude]) => ({ latitude, longitude })),
        ),
      ),
    [tracks],
  )

  // 无正方形时显示 —（缺失 ≠ 0，不伪造 0×0）
  const squareLabel =
    explorer.square === undefined ? '—' : `${explorer.square.size}×${explorer.square.size}`

  // 卫星底图是暗色影像：热力线需换亮紫并提高不透明度，否则 45% 的深紫几乎看不出
  const isSatellite = mapMode !== 'normal'

  return (
    <div className="heatmap-page">
      <h1>骑行热力图</h1>
      {state === 'loading' && <p className="heatmap-page__notice">轨迹加载中…</p>}
      {state === 'error' && <p className="heatmap-page__notice">加载失败，请刷新重试</p>}
      {state === 'empty' && (
        <p className="heatmap-page__notice">还没有可展示的骑行轨迹，先导入含 GPS 的骑行数据</p>
      )}
      {state === 'ready' && (
        <>
          <p className="heatmap-page__summary">
            共 {tracks.length} 条轨迹，已探索 {coverage.cellCount} 个 1km 网格（约{' '}
            {coverage.areaKm2} km²）；zoom-14 瓦片 {explorer.tileCount} 个，最大连通块{' '}
            {explorer.clusterSize} 块，最大正方形 {squareLabel}，骑得越多的路段颜色越深
          </p>
          {/* 探索格开关放在地图上方的小工具条里，避免与全屏/底图/缩放控件相互遮挡 */}
          <div className="heatmap-page__toolbar">
            <button
              type="button"
              className="heatmap-page__explorer-toggle"
              aria-pressed={showExplorer}
              title={showExplorer ? '隐藏探索格图层' : '在地图上叠加 zoom-14 探索瓦片'}
              onClick={() => setShowExplorer((value) => !value)}
            >
              显示探索格
            </button>
            {showExplorer && explorer.tileCount > EXPLORER_RENDER_LIMIT && (
              <span className="heatmap-page__explorer-hint">
                探索瓦片超过 {EXPLORER_RENDER_LIMIT} 个，已降级为只显示最大连通块与最大正方形范围
              </span>
            )}
          </div>
          {/* 地图区块独立兜底：Leaflet 渲染/瓦片异常只降级这块，页面标题与摘要仍在 */}
          <SectionBoundary scope="热力图地图" title="地图渲染失败" description="轨迹数据已加载，但地图组件出错。重试通常可恢复。">
            <div className="heatmap-page__map-wrapper map-fullscreen-wrapper" ref={wrapperRef}>
              <MapContainer className="heatmap-page__map" center={tracks[0][0]} zoom={12} scrollWheelZoom>
                <FallbackTileLayer
                  sourceIndex={sourceIndex}
                  mapMode={mapMode}
                  onFallback={handleFallback}
                />
                {displayTracks.map((track, index) => (
                  <Polyline
                    key={index}
                    positions={track}
                    pathOptions={{
                      color: isSatellite ? TRACK_COLOR_SATELLITE : TRACK_COLOR,
                      weight: TRACK_WEIGHT,
                      opacity: isSatellite ? TRACK_OPACITY_SATELLITE : TRACK_OPACITY,
                    }}
                  />
                ))}
                <ExplorerLayer
                  enabled={showExplorer}
                  explorer={explorer}
                  projectTo={baseSystem === 'wgs84' ? null : baseSystem}
                />
                <FitAllBounds tracks={displayTracks} />
                <FullscreenSync />
                <ZoomControlBottomRight />
              </MapContainer>
              <MapFullscreenButton targetRef={wrapperRef} />
              <MapModeSwitcher
                value={mapMode}
                onChange={setMapMode}
                enabled={isGcjSource(sourceIndex)}
              />
            </div>
          </SectionBoundary>
        </>
      )}
    </div>
  )
}

export default HeatmapPage
