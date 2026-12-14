/**
 * 活动详情页（规格 §15/§16/§17/§25/§26/§32）。
 *
 * 布局：标题区（名称/类型/开始时间/删除按钮）→ 一句话总结条（骑行类型 + 真实数据总结 + 质量档位，
 * UI-2）→ 核心指标精选 4~6 卡 + 「更多指标」折叠 → 质量评分 → 骑行洞察 → 成就 →
 * 轨迹着色切换 + 轨迹地图 → 数据曲线（多指标开关式：海拔/速度/心率/踏频/功率/温度
 * chip 切换叠加，默认海拔，悬停显示全部已开指标）+ 功率曲线 →
 * 训练区间区块（心率统计/折线图 + 心率/功率区间分布 + IF/TSS + 计算方式说明）。
 * 数据源：activityRepository.getById（摘要）+ getRecords（逐点），
 * 逐点数据按需加载，不参与列表查询。
 * 训练分析在渲染层调用纯函数（records ≤ 万级，性能可接受），
 * 依赖用户配置的 FTP/最大心率（规格 §26：无配置不伪造计算）。
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { ActivityRecord, TrackOffset } from '@/types/activity'
import type { CoordinateSystem } from '@/geo/coordinateSystem'
import type { ActivitySummary } from '@/storage/repositories/activityRepository'
import { DexieActivityRepository } from '@/storage/repositories/activityRepository'
import { db } from '@/storage/db'
import {
  getActivityRepository,
} from '@/storage/sourceActivityRepository'
import {
  selectAuthorVisible,
  selectEffectiveSource,
  useDataSourceStore,
} from '@/stores/dataSourceStore'
import { useActivityRepository } from '@/hooks/useActivityRepository'
import { DeferredMount } from '@/components/DeferredMount'
import {
  formatDate,
  formatDuration,
  formatElevation,
} from '@/utils/format'
import {
  formatDistanceByUnit,
  formatSpeedByUnit,
  getSettings,
  type DistanceUnit,
  type SettingsData,
  type TimeFormat,
  type UserProfile,
} from '@/features/settings/settings'
import { getEffectiveProfile } from '@/features/settings/effectiveProfile'
import { calculateNormalizedPower } from '@/features/analysis/normalizedPower'
import { calculateIntensityFactor, calculateTss } from '@/features/analysis/intensity'
import { buildGpx, buildGpxFileName, downloadGpx } from '@/features/activity/gpxExport'
import {
  buildVideoCaptionTexts,
  buildVideoFileName,
  downloadVideo,
  exportTrackReplayVideo,
  resolveVideoDuration,
  type TrackVideoExportResult,
} from '@/features/activity/trackVideoExport'
import { canCaptureTab, requestTabCaptureStream, startPageCapture } from '@/features/activity/pageCaptureExport'
import type { ReplayExportSession } from '@/map/TrackReplay'
import type { VideoCaptionData, VideoExportSettings } from '@/features/activity/videoExportSettings'
import { cleanTrackDrift } from '@/features/activity/trackCleanup'
import type { TrackFixPreview } from '@/features/activity/TrackFixPanel'
import '@/features/activity/TrackFixPanel.css'
import { COORDINATE_SYSTEM_LABELS, sourceProfileById } from '@/geo/sourceProfiles'
import SplitsSection from '@/features/activity/SplitsSection'
import SegmentsSection from '@/features/activity/SegmentsSection'
import SelectionSummary from '@/features/activity/SelectionSummary'
import { buildSelectionStats, type SelectionRange } from '@/features/activity/selectionStats'
import QualityScoreSection from '@/features/analysis/QualityScoreSection'
import { computeQualityScore } from '@/features/analysis/qualityScore'
import { buildSplits } from '@/features/activity/splits'
import { buildClimbs } from '@/features/activity/climbs'
import { buildRideInsights } from '@/features/insights/rideInsights'
import AiEnhanceBlock from '@/features/ai/AiEnhanceBlock'
import { insightEnhanceStreamParams, scoreExplainStreamParams } from '@/features/ai/aiService'
import type { AiInsightPerspective } from '@/features/ai/aiPrompts'

/** 洞察增强的视角轮换序列（重新生成时依次切换，驱动「换一版」差异） */
const INSIGHT_PERSPECTIVES: readonly AiInsightPerspective[] = ['pacing', 'body', 'history']
import RideInsightsSection from '@/features/insights/RideInsightsSection'
import { buildRecentBaseline } from '@/features/insights/recentBaseline'
import RideSummaryBanner from '@/features/insights/RideSummaryBanner'
import AiInsightSection from '@/features/ai/AiInsightSection'
import SimilarRidesSection from '@/features/activity/SimilarRidesSection'
import CompareSection from '@/features/activity/CompareSection'
import TrainingEffectSection from '@/features/activity/TrainingEffectSection'
import AchievementsSection from '@/features/activity/AchievementsSection'
import { detectAchievements } from '@/features/activity/achievements'
import ActivityMatchedSegments from '@/features/segments/ActivityMatchedSegments'
import { downsampleRecords } from '@/charts/downsample'
import {
  calculateHeartRateZones,
  calculatePowerZones,
  heartRateZoneRanges,
  powerZoneRanges,
  type ZoneDistribution,
  type ZoneRange,
} from '@/features/analysis/zones'
import type { DataSource } from '@/stores/dataSourceStore'
import ProfileSetupHint from '@/components/ProfileSetupHint'
import type { ColoringMode } from '@/map/routeColoring'
import { simplifyRoute } from '@/map/simplify'
import { DEFAULT_MAP_MODE, type MapMode } from '@/map/tileSources'
import { routePointAtTimestamp } from '@/charts/timeline'
import ActivityMap from '@/map/ActivityMap'
import ColoringLegend from '@/map/ColoringLegend'
import { ZONE_COLORS } from '@/theme/colors'
import HeartRateChart from '@/charts/HeartRateChart'
import MultiMetricChart from '@/charts/MultiMetricChart'
import PowerCurveChart from '@/charts/PowerCurveChart'
import { listCyclingSummaries } from '@/features/activity/cyclingScope'
import { isCyclingType, activityTypeLabel } from '@/types/activityType'
import '@/pages/ActivityDetailPage.css'

/** 本地库仓库（删除/重命名等写操作永远只进本地库） */
const localRepository = new DexieActivityRepository(db)

/** 轨迹抽稀阈值（米）：GPS 噪声级，保留骑行路线形状 */
const SIMPLIFY_TOLERANCE_METERS = 5

/** 无标题活动的默认名称 */
/** 默认活动名：日期 + 骑行（规格 §31） */

/** 删除确认文案 */
const DELETE_CONFIRM_TEXT = '确定删除这次骑行？删除后将从本地数据库中移除'

/** 无心率/功率数据时训练区间区块的说明文案（数据缺失 ≠ 配置缺失，分开提示） */
const NO_HEART_RATE_DATA_TEXT = '本次骑行没有心率数据'
const NO_POWER_DATA_TEXT = '本次骑行没有功率数据'

/** 轨迹着色模式选项（规格 §16） */
const COLORING_OPTIONS: ReadonlyArray<{ mode: 'none' | ColoringMode; label: string }> = [
  { mode: 'none', label: '默认' },
  { mode: 'speed', label: '速度' },
  { mode: 'heartRate', label: '心率' },
  { mode: 'power', label: '功率' },
  { mode: 'altitude', label: '海拔' },
]

/** 心率区间名称（Z1-Z5，经典 5 区间） */
const HEART_RATE_ZONE_NAMES: readonly string[] = ['恢复区', '耐力区', '有氧区', '阈值区', '无氧区']

/** 功率区间名称（Z1-Z5，按 FTP 百分比） */
const POWER_ZONE_NAMES: readonly string[] = ['恢复', '耐力', '有氧', '阈值', '冲刺']

// 只在用户主动操作时才打开的弹窗/面板按需加载：分享出图、建段框选、
// 视频导出等模块不必进入详情页首屏。它们都条件渲染，fallback 用 null 即可。
const VideoExportDialog = lazy(() => import('@/features/activity/VideoExportDialog'))
const VideoExportGuide = lazy(() => import('@/features/activity/VideoExportGuide'))
const TrackFixPanel = lazy(() => import('@/features/activity/TrackFixPanel'))
const ShareStudioModal = lazy(() => import('@/features/share/ShareStudioModal'))
const SegmentCreatorDialog = lazy(() => import('@/features/segments/SegmentCreatorDialog'))

/** 加载状态：加载中 / 不存在 / 就绪 / 出错 */
type LoadState = 'loading' | 'notFound' | 'ready' | 'error'

/**
 * 指标卡数据（缺失显示 '—'，不显示 0）。
 */
interface MetricItem {
  /** 指标名称 */
  label: string

  /** 展示值 */
  value: string
}

/**
 * 本地时区时间格式 'YYYY-MM-DD HH:mm'。
 *
 * @param iso ISO 8601 时间字符串
 * @returns 本地时区展示字符串，无效输入返回占位符
 */
/**
 * 本地时区时间格式 'YYYY-MM-DD HH:mm'（24h）或 'YYYY-MM-DD h:mm AM/PM'（12h）。
 *
 * @param iso ISO 8601 时间字符串
 * @param timeFormat 时间格式（缺省 24 小时制，规格 §27）
 * @returns 本地时区展示字符串，无效输入返回占位符
 */
function formatDateTime(iso: string, timeFormat: TimeFormat = '24h'): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const datePart = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  if (timeFormat === '12h') {
    const hours24 = date.getHours()
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
    const meridiem = hours24 < 12 ? 'AM' : 'PM'
    return `${datePart} ${hours12}:${pad(date.getMinutes())} ${meridiem}`
  }
  return `${datePart} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * 整数数值 + 单位展示（缺失返回占位符）。
 *
 * @param value 数值（可能缺失）
 * @param unit 单位
 * @returns 如 "150 bpm" / "—"
 */
function displayNumber(value: number | undefined, unit: string): string {
  if (value === undefined) {
    return '—'
  }
  return `${Math.round(value)} ${unit}`
}

/**
 * 指标卡（规格 §15；距离/速度按显示单位换算，规格 §27）。
 * 时长区分运动时长（计时）与总时长（含暂停），爬升/下降成对展示。
 *
 * @param activity 活动摘要
 * @param distanceUnit 距离显示单位
 * @returns 指标卡列表
 */
function buildMetrics(activity: ActivitySummary, distanceUnit: DistanceUnit): MetricItem[] {
  return [
    { label: '距离', value: formatDistanceByUnit(activity.distance, distanceUnit) },
    { label: '运动时长', value: formatDuration(activity.duration) },
    { label: '总时长', value: formatDuration(activity.elapsedTime) },
    { label: '爬升', value: formatElevation(activity.elevationGain) },
    // 下降用无符号整数米（「累计下降」标签已表方向，formatElevation 的 + 号会误导）
    { label: '累计下降', value: displayNumber(activity.elevationLoss, 'm') },
    { label: '平均速度', value: formatSpeedByUnit(activity.avgSpeed, distanceUnit) },
    { label: '平均心率', value: displayNumber(activity.avgHeartRate, 'bpm') },
    { label: '平均功率', value: displayNumber(activity.avgPower, 'W') },
    { label: '平均踏频', value: displayNumber(activity.avgCadence, 'rpm') },
    { label: '卡路里', value: displayNumber(activity.calories, '千卡') },
  ]
}

/** 核心指标固定项（UI-2：5 秒内回答骑多久/多远/多累） */
const CORE_METRIC_LABELS = ['距离', '运动时长', '爬升', '平均速度']

/** 动态指标候选（按优先级；值缺失即跳过） */
const DYNAMIC_METRIC_LABELS = ['标准化功率', '平均功率', '平均心率', '平均踏频']

/** 核心指标动态项上限（核心卡总数 = 4 固定 + 至多 2 动态） */
const MAX_DYNAMIC_METRICS = 2

/**
 * 核心指标精选（UI-2 / 评审 P0-01）：固定 4 项 + 按数据有无追加动态指标，
 * 其余归入「更多指标」折叠区。值缺失（'—'）的动态候选不入选。
 *
 * @param metrics 全量指标卡
 * @returns 核心 + 折叠两部分
 */
function selectMetrics(metrics: MetricItem[]): { coreMetrics: MetricItem[]; extraMetrics: MetricItem[] } {
  const byLabel = new Map(metrics.map((metric) => [metric.label, metric]))
  const coreLabels = new Set(CORE_METRIC_LABELS)
  for (const label of DYNAMIC_METRIC_LABELS) {
    if (coreLabels.size >= CORE_METRIC_LABELS.length + MAX_DYNAMIC_METRICS) {
      break
    }
    const metric = byLabel.get(label)
    if (metric !== undefined && metric.value !== '—') {
      coreLabels.add(label)
    }
  }
  return {
    coreMetrics: metrics.filter((metric) => coreLabels.has(metric.label)),
    extraMetrics: metrics.filter((metric) => !coreLabels.has(metric.label)),
  }
}

/**
 * 活动详情页面。
 */
function ActivityDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()

  const [activity, setActivity] = useState<ActivitySummary>()
  const [records, setRecords] = useState<ActivityRecord[]>([])
  // 已完成加载的「数据源:活动ID」键：与当前键比对派生 loading/ready 状态，
  // 避免在 effect 内同步 setState 触发级联渲染；切源后旧源数据不外漏
  const [loadedKey, setLoadedKey] = useState<string>()
  // 加载出错的键（切换活动或数据源后自动恢复）
  const [errorKey, setErrorKey] = useState<string>()
  const [deleting, setDeleting] = useState(false)
  // 重命名编辑态（规格 §31）：editing=编辑中，nameInput=输入值，saving=保存中
  const [editing, setEditing] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [saving, setSaving] = useState(false)
  /** 回放视频导出中标记 */
  const [exportingVideo, setExportingVideo] = useState(false)
  /** 导出选项面板开关（方案 B：先出面板再按参数生成） */
  const [videoDialogOpen, setVideoDialogOpen] = useState(false)
  /** 社媒分享素材弹窗（Share Studio：朋友圈/小红书出图） */
  const [shareOpen, setShareOpen] = useState(false)
  // 地图框选建段弹窗（二期）：点击轨迹两点截取任意路段
  const [segmentCreatorOpen, setSegmentCreatorOpen] = useState(false)
  /** 录制进度文案（「录制中 x/y 秒」，录制中在面板底部展示） */
  const [videoProgressLabel, setVideoProgressLabel] = useState<string>()
  /** 导出录制态：地图切成「黑底 + 居中竖屏画框」，供真实页面录制裁出成片 */
  const [videoExportStage, setVideoExportStage] = useState(false)
  /** 导出录制会话：交给回放组件自动按倍速开播，播完回报（见 TrackReplay） */
  const [replayExportSession, setReplayExportSession] = useState<ReplayExportSession>()
  /** 录制前的引导层（说明将发生什么 + 明确选择录真实页面或直接用内置绘制） */
  const [exportGuideOpen, setExportGuideOpen] = useState(false)
  /** 导出面板上次结果提示（如「录制已中断，已生成前 x 秒」） */
  const [videoExportNotice, setVideoExportNotice] = useState<string>()
  // 在线轨迹回放模式开关 + 地图显示模式（正常/卫星/卫星+路网）
  // 底图模式仅本页生效：初值恒为「正常」，切换不写入 localStorage（用户 2026-09-11 指定：
  // 卫星图容易看不清轨迹，不该被记住带到别的页面）
  const [replayMode, setReplayMode] = useState(false)
  const [mapMode, setMapMode] = useState<MapMode>(DEFAULT_MAP_MODE)
  // 轨迹纠偏：面板开关 + 预览参数（undefined = 无未保存的预览改动，地图按已保存标记渲染）
  const [fixPanelOpen, setFixPanelOpen] = useState(false)
  const [fixPreview, setFixPreview] = useState<TrackFixPreview>()
  // GPX 导出目标坐标系（默认 WGS-84 国际标准）
  const [exportSystem, setExportSystem] = useState<CoordinateSystem>('wgs84')
  // 用户设置（单位/时间格式等本地显示偏好；undefined = 尚未加载完成）
  const [settings, setSettings] = useState<SettingsData>()
  // 训练配置（随数据源：作者模式用快照 profile，本地模式用访客设置）
  const [profile, setProfile] = useState<UserProfile>()
  // 历史活动摘要（成就检测输入；undefined = 尚未加载完成）
  const [history, setHistory] = useState<ActivitySummary[]>()
  // 轨迹着色模式（规格 §16，默认单色）
  const [coloring, setColoring] = useState<'none' | ColoringMode>('none')
  // 共享时间轴悬停时间戳（Unix 秒；undefined = 未悬停，地图/图表/剖面统一联动）
  const [hoverTimestamp, setHoverTimestamp] = useState<number>()
  // 拖选区间（Unix 秒，闭区间；undefined = 无选区）。
  // 区间统计必须用完整密集 records（不是图表抽稀数据），详见 selectionStats
  const [selection, setSelection] = useState<SelectionRange>()
  // 深链兜底：当前源找不到该活动，但作者快照中存在（作者数据被隐藏的场景）
  const [authorPeekable, setAuthorPeekable] = useState(false)
  // 当前数据源（切换后重新加载；只读模式控制见渲染分支）
  const source = useDataSourceStore(selectEffectiveSource)
  // 当前数据源的活动仓库（随源联动的单例实例）
  const repository = useActivityRepository()
  // 当前加载键：数据源 + 活动 ID（切源视作换了活动）
  const loadKey = `${source}:${id}`

  // 加载摘要与逐点数据（切换活动 ID 或数据源时重新加载，旧请求通过 cancelled 丢弃）
  useEffect(() => {
    if (id === undefined) {
      return
    }
    const key = `${source}:${id}`
    let cancelled = false
    repository
      .getById(id)
      .then((summary) => {
        if (cancelled) {
          return
        }
        // 活动 ID / 数据源切换：新数据到达时丢弃上一个活动的选区，
        // 避免区间统计/地图高亮串数据（与本次加载结果同一批渲染）
        setSelection(undefined)
        if (summary === undefined) {
          // 当前源不存在该活动：清空旧状态，避免渲染上一个源/活动的数据
          setActivity(undefined)
          setRecords([])
          setLoadedKey(key)
          // 深链兜底：作者数据被隐藏时，探测该 ID 是否属于作者快照，
          // 命中则给出「仅本次查看」入口而非 404
          const dataSourceState = useDataSourceStore.getState()
          if (
            source === 'local' &&
            dataSourceState.authorAvailable &&
            !selectAuthorVisible(dataSourceState)
          ) {
            getActivityRepository('author')
              .getById(id)
              .then((authorSummary) => {
                if (!cancelled) {
                  setAuthorPeekable(authorSummary !== undefined)
                }
              })
              .catch(() => {
                if (!cancelled) {
                  setAuthorPeekable(false)
                }
              })
          } else {
            setAuthorPeekable(false)
          }
          return
        }
        setActivity(summary)
        setAuthorPeekable(false)
        return repository.getRecords(id).then((list) => {
          if (!cancelled) {
            setRecords(list)
            setLoadedKey(key)
          }
        })
      })
      .catch(() => {
        if (!cancelled) {
          setErrorKey(key)
        }
      })
    return () => {
      cancelled = true
    }
  }, [id, source, repository])

  // 离开详情页时清除临时查看状态：peek 仅限本次深链会话，不影响可见性设置
  useEffect(() => {
    return () => {
      useDataSourceStore.getState().setPeekAuthorData(false)
    }
  }, [])

  // 加载用户设置（单位/时间格式等本地显示偏好；组件挂载时读取一次）
  useEffect(() => {
    let cancelled = false
    getSettings().then((data) => {
      if (!cancelled) {
        setSettings(data)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // 加载训练配置（随数据源切换重新加载；失败回退空配置，训练区块显示引导）
  useEffect(() => {
    let cancelled = false
    getEffectiveProfile(source).then((data) => {
      if (!cancelled) {
        setProfile(data)
      }
    })
    return () => {
      cancelled = true
    }
  }, [source])

  // 加载历史活动摘要（成就检测输入；失败不阻断详情页，成就栏仅静默缺席）
  useEffect(() => {
    if (activity === undefined) {
      return
    }
    let cancelled = false
    listCyclingSummaries(repository)
      .then((summaries) => {
        if (!cancelled) {
          setHistory(summaries)
        }
      })
      .catch((err: unknown) => {
        console.error('Failed to load activity history', err)
      })
    return () => {
      cancelled = true
    }
  }, [activity, repository])

  // 轨迹纠偏（规格 §39）：GPS 漂移飞点清理，仅作用于展示层（地图/GPX），不落库
  const cleanedRecords = useMemo(() => cleanTrackDrift(records), [records])

  // 轨迹抽稀：逐点数据变化时重算（详情页仅此一处消费 records 全量）
  const routePoints = useMemo(
    () => simplifyRoute(cleanedRecords.cleaned, SIMPLIFY_TOLERANCE_METERS),
    [cleanedRecords],
  )

  // 共享时间轴悬停 → 地图联动圆点坐标（按 timestamp 匹配最近轨迹点）
  const hoverPoint = useMemo(
    () => routePointAtTimestamp(routePoints, hoverTimestamp),
    [hoverTimestamp, routePoints],
  )

  // 图表渲染抽稀（性能优化）：万级逐点等距降到 1000 内，SVG 节点数可控；
  // NP/区间/功率曲线/地图/GPX 等计算与导出仍用完整 records
  const chartRecords = useMemo(() => downsampleRecords(records), [records])

  // 区间统计：必须用完整密集 records（运动时长判定依赖相邻采样间隔，
  // 抽稀后的 chartRecords 会把正常骑行段误判为暂停）
  const selectionStats = useMemo(
    () => (selection === undefined ? undefined : buildSelectionStats(records, selection)),
    [records, selection],
  )

  // 训练分析（渲染层调用纯函数，规格 §26）：标准化功率 + 区间分布 + IF/TSS
  const normalizedPower = useMemo(() => calculateNormalizedPower(records), [records])
  const hasPowerData = useMemo(
    () => records.some((record) => record.power !== undefined),
    [records],
  )
  const hasHeartRateData = useMemo(
    () => records.some((record) => record.heartRate !== undefined),
    [records],
  )
  // 最小心率：摘要模型无此字段，从逐点记录取（缺失不计，全无数据为 undefined）
  const minHeartRate = useMemo(() => {
    let min = Infinity
    for (const record of records) {
      if (record.heartRate !== undefined && record.heartRate < min) {
        min = record.heartRate
      }
    }
    return min === Infinity ? undefined : min
  }, [records])

  // 用户配置（设置未加载完成时为 undefined）：IF/TSS/区间分布均依赖它们
  const ftp = profile?.ftp
  const maxHeartRate = profile?.maxHeartRate
  // 近期骑行基线（历史对比洞察输入）：history 未加载或样本不足时为 undefined
  const recentBaseline = useMemo(
    () => (history === undefined ? undefined : buildRecentBaseline(history, activity?.id)),
    [history, activity],
  )
  // 骑行洞察计算参数（对象引用稳定，避免逐次渲染重复计算；须位于条件早退之前）
  const insightsOptions = useMemo(
    () => ({ ftp, maxHeartRate, distanceUnit: settings?.units.distance ?? 'km', recentBaseline }),
    [ftp, maxHeartRate, settings, recentBaseline],
  )
  // 骑行质量综合分（总结条展示档位短语用；须位于条件早退之前）
  const qualityOverall = useMemo(() => computeQualityScore(records).overall, [records])
  // 骑行质量各分项（AI 评分解读输入；须位于条件早退之前）
  const qualitySubScores = useMemo(() => computeQualityScore(records).subScores, [records])
  // 洞察增强视角轮换计数（每次生成/重新生成递增）
  const insightVariantRef = useRef(0)
  // 本地洞察结论（AI 洞察增强输入；须位于条件早退之前）
  const localConclusions = useMemo(
    () => (activity === undefined ? [] : buildRideInsights(activity, records, insightsOptions)),
    [activity, records, insightsOptions],
  )
  // AI 富数据原料（v5）：分段 / 爬坡 / 近期基线——喂原料找模式，而非喂结论求润色
  const aiRichFacts = useMemo(() => {
    if (activity === undefined) {
      return { splits: [], climbs: [] }
    }
    const splits = buildSplits(records, 5000).map((split) => ({
      index: split.index,
      distanceKm: (split.endDistance - split.startDistance) / 1000,
      avgSpeedKmh: split.avgSpeed === undefined ? undefined : split.avgSpeed * 3.6,
      avgHeartRate: split.avgHeartRate,
    }))
    const climbs = buildClimbs(records)
      .slice(0, 5)
      .map((climb) => ({
        distanceKm: climb.distanceMeters / 1000,
        gainM: climb.elevationGain,
        avgGradePercent: climb.avgGradePercent,
      }))
    const recentBaselineText =
      recentBaseline === undefined
        ? undefined
        : `近 ${recentBaseline.sampleCount} 次骑行平均速度${
            recentBaseline.avgSpeed !== undefined ? ` ${(recentBaseline.avgSpeed * 3.6).toFixed(1)} km/h` : ''
          }${recentBaseline.avgPower !== undefined ? `，平均功率 ${Math.round(recentBaseline.avgPower)} W` : ''}`
    return {
      splits,
      climbs,
      recentBaselineText,
      activityAvgSpeedKmh: activity.avgSpeed === undefined ? undefined : activity.avgSpeed * 3.6,
    }
  }, [activity, records, recentBaseline])
  // 总结条参数（含质量分；对象引用稳定）
  const summaryOptions = useMemo(
    () => ({ ...insightsOptions, qualityScore: qualityOverall }),
    [insightsOptions, qualityOverall],
  )

  // 强度因子（IF）：FTP 存在且可算出 NP 时才有意义
  const intensityFactor = useMemo(() => {
    if (normalizedPower === undefined || ftp === undefined) {
      return undefined
    }
    return calculateIntensityFactor(normalizedPower, ftp)
  }, [normalizedPower, ftp])

  // 训练压力分数（TSS）：基于骑行计时时长与 IF
  const tss = useMemo(() => {
    if (activity === undefined || intensityFactor === undefined || ftp === undefined) {
      return undefined
    }
    return calculateTss(activity.duration, intensityFactor, ftp)
  }, [activity, intensityFactor, ftp])

  // 区间分布：对应配置缺失时函数返回 null（无依据不显示，规格 §26）
  const heartRateZones = useMemo(
    () => calculateHeartRateZones(records, maxHeartRate),
    [records, maxHeartRate],
  )
  const powerZones = useMemo(() => calculatePowerZones(records, ftp), [records, ftp])

  // 成就检测：与开始时间更早的历史活动比较纪录（首次骑行/无刷新为空数组）。
  // 成就口径是骑行专属（最长骑行/最大爬升等），故非骑行活动不参与检测——
  // 否则「跑步 5km 刷新最长骑行纪录」这类错误结论会直接展示给用户；
  // history 已在取数时按骑行口径过滤（见 cyclingScope）。
  const achievements = useMemo(
    () =>
      activity === undefined || !isCyclingType(activity.activityType)
        ? []
        : detectAchievements(activity, history ?? []),
    [activity, history],
  )

  /**
   * 删除活动（规格 §32）：确认后删除并跳回列表页。
   */
  async function handleDelete() {
    if (activity === undefined || deleting) {
      return
    }
    const confirmed = window.confirm(DELETE_CONFIRM_TEXT)
    if (!confirmed) {
      return
    }
    setDeleting(true)
    try {
      await localRepository.deleteActivity(activity.id)
      navigate('/activities')
    } catch {
      setDeleting(false)
    }
  }

  // 是否存在可导出的轨迹点（无坐标活动禁用导出，规格 §25 不伪造）
  const hasTrack = useMemo(
    () =>
      records.some((record) => record.latitude !== undefined && record.longitude !== undefined),
    [records],
  )

  /**
   * 导出 GPX：完整逐点轨迹 → GPX 1.1 文件下载。
   * 坐标按所选目标坐标系换算：WGS-84 国际标准（默认），GCJ-02 供国内平台；
   * 源为活动落库标记的坐标系，微调量一并生效（与地图显示一致）。
   */
  function handleExportGpx() {
    if (activity === undefined) {
      return
    }
    const trackName = activity.name || `${formatDate(activity.startTime)} 骑行`
    const gpx = buildGpx(trackName, cleanedRecords.cleaned, {
      from: activity.coordinateSystem ?? 'wgs84',
      to: exportSystem,
      trackOffset: activity.trackOffset,
    })
    if (gpx === undefined) {
      return
    }

    downloadGpx(buildGpxFileName(activity.fileName), gpx)
  }

  /**
   * 回放结束解析器：录制开播前登记，回放走到终态时由回放组件回调触发。
   * 用 ref 而非 state——它只是跨调用栈的握手，不参与渲染。
   */
  const replayEndedRef = useRef<(() => void) | null>(null)

  /** 引导层暂存的面板选项：点「开始录制」或「不用授权」时据此真正发起导出 */
  const pendingExportRef = useRef<VideoExportSettings | null>(null)

  /**
   * 「真实页面录制」路线：取标签页流 → 进录制舞台 → 回放自动开播 → 收尾取片。
   *
   * 录的是真实标签页（真实 Leaflet 渲染 + 真实控件 + 回放控制栏），观感与录屏工具一致。
   * 代价是需要用户授权共享当前标签页，故放在自绘路线之前、失败即回退。
   *
   * @param settings 面板选项（底图/比例/字幕开关）
   * @param durationSeconds 目标成片时长（秒，用于反推回放倍速）
   * @param captionData 字幕数据（里程/爬升/运动时长，取活动真实值）
   * @returns 成片；环境不支持、用户未授权或录制失败时 undefined（调用方回退自绘路线）
   */
  async function recordRealPage(
    settings: VideoExportSettings,
    durationSeconds: number,
    captionData: VideoCaptionData,
  ): Promise<TrackVideoExportResult | undefined> {
    // getDisplayMedia 必须由用户手势直接触发：这一行之前不能插入其他 await
    const stream = await requestTabCaptureStream()
    if (stream === undefined) {
      return undefined
    }
    // 底图选项：非「跟随当前」时先切过去，让瓦片尽早开始加载（录制前会等瓦片稳定）
    if (settings.mapMode !== 'follow' && settings.mapMode !== mapMode) {
      handleMapModeChange(settings.mapMode)
    }
    const wasReplayMode = replayMode
    setVideoExportStage(true)
    setVideoProgressLabel('正在准备录制…')
    // 倍速由目标时长反推（与录屏技能同一算法：运动时长 ÷ 目标秒数）
    const movingSeconds = activity?.duration ?? 0
    const speed = Math.max(1, Math.round(movingSeconds / Math.max(durationSeconds, 1)))
    const session = await startPageCapture(stream, {
      captions: buildVideoCaptionTexts({
        ...captionData,
        videoSeconds: durationSeconds,
        showHook: settings.hook,
        showDataLine: settings.dataLine,
        hookText: settings.hookText,
        dataLineText: settings.dataLineText,
      }),
      aspectRatio: settings.aspectRatio,
      maxSeconds: durationSeconds,
    })
    if (session === undefined) {
      setVideoExportStage(false)
      setVideoProgressLabel(undefined)
      return undefined
    }

    let result: TrackVideoExportResult | undefined
    let interrupted = false
    let guardId: ReturnType<typeof setTimeout> | undefined
    try {
      // 片头静止画面录完后开播：此时画面已是整条轨迹的全景
      await session.ready
      const ended = new Promise<void>((resolve) => {
        replayEndedRef.current = resolve
      })
      // 兜底：回放未走到终态（异常/被中断）也不能一直挂着（录制会话自身另有硬超时）
      guardId = setTimeout(
        () => replayEndedRef.current?.(),
        (durationSeconds + 5) * 1000,
      )
      setReplayMode(true)
      setReplayExportSession({ speed, onEnded: () => replayEndedRef.current?.() })
      // 等回放走到终态，或用户点浏览器「停止共享」触发中断——两者取先者，
      // 中断时立即收尾，避免页面空等回放终态而卡死
      await Promise.race([
        ended.then(() => undefined),
        session.interrupted.then(() => {
          interrupted = true
          return undefined
        }),
      ])
      setVideoProgressLabel('正在生成视频…')
      result = await session.finish()
    } finally {
      if (guardId !== undefined) {
        clearTimeout(guardId)
      }
      replayEndedRef.current = null
      setReplayExportSession(undefined)
      setReplayMode(wasReplayMode)
      setVideoExportStage(false)
      session.dispose()
      if (interrupted) {
        // 中途停止共享：告知用户只保留了已录制的部分
        setVideoExportNotice('录制已中断：已生成停止共享前录制到的画面。')
      }
    }
    return result
  }

  /**
   * 导出轨迹回放视频：优先录**真实页面**，不可用时回退 canvas 自绘。
   *
   * 两条路线的取舍：真实页面录制的观感与录屏工具一致（真实地图控件、回放控制栏），
   * 但需要用户授权共享当前标签页；自绘路线零依赖零授权、人人可用，
   * 代价是画不出真实控件与操作栏（这是此前的默认行为）。
   * 字幕两条路线同源（{@link buildVideoCaptionTexts}），取活动真实数据、缺失字段整行省略。
   *
   * @param settings 面板选项（比例/时长/底图/字幕）
   * @param useRealCapture 是否走真实页面录制（false = 强制自绘，来自引导层的「不用授权」选择）
   */
  async function handleExportVideo(settings: VideoExportSettings, useRealCapture = true) {
    if (activity === undefined || exportingVideo) {
      return
    }
    setExportingVideo(true)
    setVideoExportNotice(undefined)
    // 真正进入录制后收起引导层，让录制舞台露出来（进度改由舞台顶部状态条展示）
    setExportGuideOpen(false)
    try {
      // 标题缺失时的备用名（成片文件名与字幕共用）
      const fallbackTitle = `${formatDate(activity.startTime)} 骑行`
      const trackName = activity.name || fallbackTitle
      const durationSeconds = resolveVideoDuration(settings.duration, activity.distance)
      const captionData: VideoCaptionData = {
        distanceMeters: activity.distance,
        elevationGainMeters: activity.elevationGain,
        movingSeconds: activity.duration,
      }

      const recorded =
        useRealCapture ? await recordRealPage(settings, durationSeconds, captionData) : undefined
      const result =
        recorded ??
        (await exportTrackReplayVideo(cleanedRecords.cleaned, trackName, {
          durationSeconds,
          aspectRatio: settings.aspectRatio,
          mapMode: settings.mapMode,
          // 「跟随当前」= 本页正在显示的底图（底图模式不再记忆，故显式传入）
          currentMapMode: mapMode,
          coordinateSystem: activity.coordinateSystem,
          trackOffset: activity.trackOffset,
          captions: {
            ...captionData,
            hook: settings.hook,
            dataLine: settings.dataLine,
            hookText: settings.hookText,
            dataLineText: settings.dataLineText,
          },
          onProgress: (elapsed, total) => setVideoProgressLabel(`录制中 ${elapsed}/${total} 秒`),
        }))

      if (result !== undefined) {
        // 文件名直接用骑行记录标题（分享时一眼看出是哪次骑行），标题缺失回退「日期 + 骑行」
        downloadVideo(buildVideoFileName(trackName, result.extension, fallbackTitle), result.blob)
        setVideoDialogOpen(false)
        setExportGuideOpen(false)
      }
    } catch (err: unknown) {
      console.error('Failed to export track replay video', err)
      setVideoExportNotice('导出失败，请重试。')
    } finally {
      setExportingVideo(false)
      setVideoProgressLabel(undefined)
    }
  }

  /**
   * 导出面板「生成」回调：先收起面板，再决定是直接走真实录制还是先出引导层。
   *
   * 引导层的意义：屏幕共享是浏览器权限弹窗，用户若没留意说明会完全摸不着头脑，
   * 甚至误以为卡死。先出一页说清「将发生什么 + 两个明确选择」比小字提示可靠得多。
   *
   * @param settings 面板选项
   */
  function handleExportConfirm(settings: VideoExportSettings) {
    pendingExportRef.current = settings
    setExportGuideOpen(true)
    setVideoDialogOpen(false)
  }

  /**
   * 进入重命名编辑态：输入框预填当前自定义名。
   */
  function handleStartRename() {    setNameInput(activity?.name ?? '')
    setEditing(true)
  }

  /**
   * 保存重命名（规格 §31）：trim 后落库；空名视为清除自定义名，
   * 恢复「日期 骑行」兜底名（存储空串，展示按 falsy 兜底）。
   */
  async function handleSaveName() {
    if (activity === undefined || saving) {
      return
    }
    const trimmed = nameInput.trim()
    setSaving(true)
    try {
      await localRepository.updateName(activity.id, trimmed)
      setActivity({ ...activity, name: trimmed === '' ? undefined : trimmed })
      setEditing(false)
    } catch (err: unknown) {
      console.error('Failed to rename activity', err)
    } finally {
      setSaving(false)
    }
  }

  // 纠偏预览回调：面板选择 / 微调变化时更新预览参数，地图主轨迹实时重绘
  const handleFixPreview = useCallback((preview: TrackFixPreview) => {
    setFixPreview(preview)
  }, [])

  // 地图模式切换：只改本页状态，不写入 localStorage（刷新/换页回到「正常」）
  const handleMapModeChange = useCallback((mode: MapMode) => {
    setMapMode(mode)
  }, [])

  /**
   * 保存轨迹纠偏：只改坐标系 / 来源 / 微调三个标记，逐点原始坐标不动
   * （这是「任意次来回切换严格还原、零误差累积」的前提）。
   * 保存后清除预览并关闭面板；热力图等缓存因 scanKey 指纹变化自动失效重建。
   */
  async function handleFixSave(patch: {
    coordinateSystem: CoordinateSystem
    sourceApp?: string
    trackOffset?: TrackOffset
  }) {
    if (activity === undefined) {
      return
    }
    await localRepository.updateTrackSystem(activity.id, patch)
    // patch 中 undefined 的字段（如来源选「未知」）语义为清除，展开后覆盖旧值
    setActivity({ ...activity, ...patch })
    setFixPreview(undefined)
    setFixPanelOpen(false)
  }

  // 单位偏好（设置未加载完成时回退默认公制，规格 §27）
  const distanceUnit = settings?.units.distance ?? 'km'
  const timeFormat = settings?.units.timeFormat ?? '24h'

  // 提示态：缺 ID / 出错 / 加载中 / 不存在
  if (id === undefined || errorKey === loadKey) {
    return <DetailNotice state="error" />
  }
  if (loadedKey !== loadKey) {
    if (activity === undefined) {
      return <DetailNotice state="loading" />
    }
    // 摘要已到、逐点记录还在后台读取：先给标题与核心指标。
    // 10 万点活动的全量记录约 15.4MB，逐点读取完成前不再整页白屏；
    // 地图/图表等依赖逐点数据的区块等 loadedKey 对齐后一次性出现。
    const loadingMetrics = selectMetrics(buildMetrics(activity, distanceUnit)).coreMetrics
    return (
      <div className="activity-detail">
        <header className="activity-detail__header">
          <div>
            <h1 className="activity-detail__title">
              {activity.name || `${formatDate(activity.startTime)} 骑行`}
            </h1>
            <div className="activity-detail__meta">
              <span className="activity-detail__type">
                {activityTypeLabel(activity.activityType)}
              </span>
              <time className="activity-detail__time">
                {formatDateTime(activity.startTime, timeFormat)}
              </time>
            </div>
          </div>
        </header>
        <section className="activity-detail__stats" aria-label="核心指标">
          {loadingMetrics.map((metric) => (
            <div key={metric.label} className="activity-detail__stat-card">
              <div className="activity-detail__stat-value">{metric.value}</div>
              <div className="activity-detail__stat-label">{metric.label}</div>
            </div>
          ))}
        </section>
        <p className="activity-detail__records-loading" role="status">
          正在加载逐点数据…
        </p>
      </div>
    )
  }
  if (activity === undefined) {
    if (authorPeekable) {
      return <AuthorHiddenDeepLink onPeek={() => useDataSourceStore.getState().setPeekAuthorData(true)} />
    }
    return <DetailNotice state="notFound" />
  }

  // 未收录的类型统一显示「其他」，不把原始英文枚举值暴露给用户
  const typeLabel = activityTypeLabel(activity.activityType)
  // 来源标签展示「原始来自哪个软件」，与当前坐标系分列：纠偏只改坐标系，不动来源
  const sourceProfile = sourceProfileById(activity.sourceApp)
  const systemLabel = COORDINATE_SYSTEM_LABELS[activity.coordinateSystem ?? 'wgs84']
  // 全量指标：基础 10 卡（运动时长/总时长/累计下降等）+ 标准化功率（无功率数据/样本不足时显示 '—'）
  const allMetrics = [
    ...buildMetrics(activity, distanceUnit),
    { label: '标准化功率', value: displayNumber(normalizedPower, 'W') },
  ]
  // 核心指标精选（UI-2）：固定 4 项 + 按数据有无追加动态指标至多 2 项（缺失值 '—' 不入选）
  const { coreMetrics, extraMetrics } = selectMetrics(allMetrics)

  return (
    <div className="activity-detail">
      <header className="activity-detail__header">
        <div>
          {editing ? (
            <div className="activity-detail__rename">
              <input
                className="activity-detail__rename-input"
                value={nameInput}
                placeholder={`${formatDate(activity.startTime)} 骑行`}
                aria-label="活动名称"
                autoFocus
                onChange={(event) => setNameInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    void handleSaveName()
                  }
                  if (event.key === 'Escape') {
                    setEditing(false)
                  }
                }}
              />
              <button
                type="button"
                className="activity-detail__rename-save"
                onClick={() => void handleSaveName()}
                disabled={saving}
              >
                {saving ? '保存中…' : '保存'}
              </button>
              <button
                type="button"
                className="activity-detail__rename-cancel"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                取消
              </button>
            </div>
          ) : (
            <h1 className="activity-detail__title">
              {activity.name || `${formatDate(activity.startTime)} 骑行`}
              {/* 作者源只读：按钮保留可见但禁用，避免写操作入口凭空消失（规格外设计文档 §6.3） */}
              <button
                type="button"
                className="activity-detail__rename-trigger"
                aria-label="重命名"
                onClick={handleStartRename}
                disabled={source === 'author'}
                title={source === 'author' ? '作者数据为只读快照，切换到「我的数据」后可编辑' : undefined}
              >
                重命名
              </button>
            </h1>
          )}
          <div className="activity-detail__meta">
            <span className="activity-detail__type">{typeLabel}</span>
            {sourceProfile.id !== 'unknown' && (
              <span className="activity-detail__source" title={`轨迹坐标系：${systemLabel}`}>
                {sourceProfile.label}
              </span>
            )}
            <time className="activity-detail__time">{formatDateTime(activity.startTime, timeFormat)}</time>
          </div>
          {activity.description && <p className="activity-detail__description">{activity.description}</p>}
          {activity.note && <p className="activity-detail__note">{activity.note}</p>}
        </div>
        <div className="activity-detail__actions">
          <select
            className="activity-detail__export-system"
            aria-label="导出坐标系"
            value={exportSystem}
            onChange={(event) => setExportSystem(event.target.value as CoordinateSystem)}
          >
            <option value="wgs84">WGS-84（Strava / Garmin）</option>
            <option value="gcj02">GCJ-02（高德 / 国内平台）</option>
          </select>
          <button
            type="button"
            className="activity-detail__export"
            onClick={handleExportGpx}
            disabled={!hasTrack}
            title={hasTrack ? undefined : '该活动无轨迹坐标，无法导出'}
          >
            导出 GPX
          </button>
          <button
            type="button"
            className="activity-detail__export"
            onClick={() => setVideoDialogOpen(true)}
            disabled={!hasTrack}
            title={hasTrack ? '生成竖屏回放视频：录制真实地图画面（需授权共享当前标签页，不支持时自动改用内置绘制），可带中文字幕' : '该活动无轨迹坐标，无法导出'}
          >
            生成竖屏视频
          </button>
          <button
            type="button"
            className="activity-detail__export"
            onClick={() => setShareOpen(true)}
            title="生成朋友圈/小红书分享图文（本浏览器内绘制，不上传）"
          >
            分享
          </button>
          {/* 设为赛段（二期：弹窗框选任意路段）/ 删除活动：作者源只读时保留可见但禁用 */}
          <button
            type="button"
            className="activity-detail__export"
            onClick={() => setSegmentCreatorOpen(true)}
            disabled={source === 'author' || !hasTrack}
            title={
              source === 'author'
                ? '作者数据为只读快照，切换到「我的数据」后可创建赛段'
                : hasTrack
                  ? '在轨迹地图上截取任意路段创建赛段'
                  : '该活动无轨迹坐标，无法创建赛段'
            }
          >
            设为赛段
          </button>
          <button
            type="button"
            className="activity-detail__delete"
            onClick={handleDelete}
            disabled={source === 'author' || deleting}
            title={source === 'author' ? '作者数据为只读快照，切换到「我的数据」后可删除' : undefined}
          >
            {deleting ? '删除中…' : '删除活动'}
          </button>
        </div>
      </header>

      {/* 骑行解读（AI 接入 v1）：本地态 = 顶部总结条，AI 态 = 模型解读；未配置 AI 时只显示总结条 */}
      <AiInsightSection
        activity={activity}
        ftp={ftp}
        maxHeartRate={maxHeartRate}
        distanceUnit={distanceUnit}
        localNode={<RideSummaryBanner activity={activity} options={summaryOptions} />}
      />

      <section className="activity-detail__stats" aria-label="核心指标">
        {coreMetrics.map((metric) => (
          <div key={metric.label} className="activity-detail__stat-card">
            <div className="activity-detail__stat-value">{metric.value}</div>
            <div className="activity-detail__stat-label">{metric.label}</div>
          </div>
        ))}
      </section>

      {extraMetrics.length > 0 && (
        <details className="activity-detail__more">
          <summary>更多指标（{extraMetrics.length} 项）</summary>
          <div className="activity-detail__stats activity-detail__stats--extra">
            {extraMetrics.map((metric) => (
              <div key={metric.label} className="activity-detail__stat-card">
                <div className="activity-detail__stat-value">{metric.value}</div>
                <div className="activity-detail__stat-label">{metric.label}</div>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* 本次赛段（赛段重设计一期）：骑完即见经过的赛段与 vs 个人最好差值，
          无赛段或未穿越时整块不渲染 */}
      <ActivityMatchedSegments
        activityId={id}
        startTime={activity.startTime}
        records={records}
        source={source}
        activityName={activity.name}
      />

      {/* 评分缺数据时 AiEnhanceBlock 不包裹（无结论可增强，入口无意义） */}
      {qualitySubScores.some((item) => item.score !== undefined) && qualityOverall !== undefined ? (
        <AiEnhanceBlock
          title="数据质量"
          cacheKey={`score:${activity.id}`}
          buildParams={() => scoreExplainStreamParams(qualityOverall, qualitySubScores, activity, aiRichFacts)}
        >
          <QualityScoreSection records={records} />
        </AiEnhanceBlock>
      ) : (
        <QualityScoreSection records={records} />
      )}

      {localConclusions.length > 0 ? (
        <AiEnhanceBlock
          title="骑行洞察"
          cacheKey={`insights:${activity.id}`}
          buildParams={() => {
          const perspective = INSIGHT_PERSPECTIVES[insightVariantRef.current % INSIGHT_PERSPECTIVES.length]
          insightVariantRef.current += 1
          return insightEnhanceStreamParams(activity, localConclusions, aiRichFacts, perspective)
        }}
        >
          <RideInsightsSection
            activity={activity}
            records={records}
            options={insightsOptions}
            showTitle={false}
          />
        </AiEnhanceBlock>
      ) : (
        <RideInsightsSection activity={activity} records={records} options={insightsOptions} />
      )}

      <AchievementsSection achievements={achievements} distanceUnit={distanceUnit} />

      <section className="activity-detail__map">
        <div className="activity-detail__map-toolbar">
          <div className="activity-detail__coloring" role="group" aria-label="轨迹着色">
            {COLORING_OPTIONS.map((option) => (
              <button
                key={option.mode}
                type="button"
                className={
                  coloring === option.mode
                    ? 'activity-detail__coloring-btn activity-detail__coloring-btn--active'
                    : 'activity-detail__coloring-btn'
                }
                aria-pressed={coloring === option.mode}
                onClick={() => setColoring(option.mode)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={
              replayMode
                ? 'activity-detail__coloring-btn activity-detail__coloring-btn--replay activity-detail__coloring-btn--active'
                : 'activity-detail__coloring-btn activity-detail__coloring-btn--replay'
            }
            aria-pressed={replayMode}
            onClick={() => setReplayMode(!replayMode)}
            disabled={!hasTrack}
            title="在线播放轨迹：标记沿路线推进，可叠加地形图"
          >
            {replayMode ? '⏹ 关闭回放' : '▶ 在线回放'}
          </button>
          {source === 'local' && hasTrack && (
            <button
              type="button"
              className={
                fixPanelOpen
                  ? 'activity-detail__coloring-btn activity-detail__coloring-btn--active'
                  : 'activity-detail__coloring-btn'
              }
              aria-pressed={fixPanelOpen}
              onClick={() => {
                setFixPreview(undefined)
                setFixPanelOpen(!fixPanelOpen)
              }}
              title="轨迹位置不对？选择数据来源的坐标系进行纠偏（行者 / Keep 等国内 App 常见）"
            >
              轨迹纠偏
            </button>
          )}
        </div>
        {coloring !== 'none' && (
          <ColoringLegend mode={coloring} points={routePoints} distanceUnit={distanceUnit} />
        )}
        {cleanedRecords.removedCount > 0 && (
          <p className="activity-detail__drift-notice">
            已清理 {cleanedRecords.removedCount} 个 GPS 漂移点（仅影响轨迹展示与导出）
          </p>
        )}
        <ActivityMap
          points={routePoints}
          coloring={coloring}
          hoverPoint={hoverPoint}
          onHover={setHoverTimestamp}
          replayEnabled={replayMode}
          replayMotionSource={cleanedRecords.cleaned}
          replayExportSession={replayExportSession}
          exportStage={videoExportStage}
          exportProgressLabel={videoProgressLabel}
          mapMode={mapMode}
          onMapModeChange={handleMapModeChange}
          distanceUnit={distanceUnit}
          // 导出录制的舞台不显示区间高亮/取景（成片只录整条轨迹），静态分享视图同理不传
          selection={videoExportStage ? undefined : selection}
          coordinateSystem={fixPreview?.coordinateSystem ?? activity.coordinateSystem}
          trackOffset={fixPreview?.trackOffset ?? activity.trackOffset}
          compare={
            fixPreview !== undefined
              ? { coordinateSystem: activity.coordinateSystem, trackOffset: activity.trackOffset }
              : undefined
          }
        />
        {fixPanelOpen && (
          <Suspense fallback={null}>
            <TrackFixPanel
              sourceApp={activity.sourceApp}
              coordinateSystem={activity.coordinateSystem ?? 'wgs84'}
              trackOffset={activity.trackOffset}
              onPreviewChange={handleFixPreview}
              onSave={handleFixSave}
              onClose={() => {
                setFixPreview(undefined)
                setFixPanelOpen(false)
              }}
            />
          </Suspense>
        )}
      </section>

      <section className="activity-detail__charts" aria-label="活动图表">
        {/* 折叠线下的图表区块：视口外不挂载（共享时间轴在挂载后照常联动） */}
        <DeferredMount minHeight={420} placeholderLabel="数据曲线">
          <MultiMetricChart
            records={chartRecords}
            hoverTimestamp={hoverTimestamp}
            onHover={setHoverTimestamp}
            selection={selection}
            onSelectionChange={setSelection}
          />
          {/* 区间统计卡：拖选后出现在曲线与功率曲线之间，地图已同步高亮 */}
          {selectionStats !== undefined && (
            <SelectionSummary
              stats={selectionStats}
              distanceUnit={distanceUnit}
              onClear={() => setSelection(undefined)}
            />
          )}
          <PowerCurveChart records={records} />
        </DeferredMount>
      </section>

      {/* 地图以下的区块同样视口内才挂载：大数据量活动首屏只渲染摘要、洞察与地图，
          分段/赛段/相似路线/对比/训练区间等重计算区块滚动接近时再算，减少首屏卡顿 */}
      <DeferredMount minHeight={300} placeholderLabel="每 5 公里分段">
        <SplitsSection records={records} distanceUnit={distanceUnit} />
      </DeferredMount>

      <DeferredMount minHeight={360} placeholderLabel="匹配赛段">
        <SegmentsSection
          records={records}
          distanceUnit={distanceUnit}
          hoverTimestamp={hoverTimestamp}
          onHover={setHoverTimestamp}
        />
      </DeferredMount>

      <DeferredMount minHeight={300} placeholderLabel="相似骑行">
        <SimilarRidesSection
          activityId={id}
          currentDuration={activity.duration}
          distanceUnit={distanceUnit}
        />
      </DeferredMount>

      <DeferredMount minHeight={320} placeholderLabel="活动对比">
        <CompareSection activity={activity} records={records} distanceUnit={distanceUnit} />
      </DeferredMount>

      <DeferredMount minHeight={180} placeholderLabel="训练效果">
        <TrainingEffectSection
          aerobic={activity.aerobicTrainingEffect}
          anaerobic={activity.anaerobicTrainingEffect}
        />
      </DeferredMount>

      <DeferredMount minHeight={420} placeholderLabel="训练区间">
        <TrainingZonesSection
          heartRateZones={heartRateZones}
          powerZones={powerZones}
          hasHeartRateData={hasHeartRateData}
          hasPowerData={hasPowerData}
          intensityFactor={intensityFactor}
          tss={tss}
          avgHeartRate={activity.avgHeartRate}
          maxHeartRate={activity.maxHeartRate}
          minHeartRate={minHeartRate}
          heartRateRecords={chartRecords}
          heartRateBaseline={maxHeartRate}
          ftpBaseline={ftp}
          profileSource={source}
        />
      </DeferredMount>

      {/* 以下弹窗都只在用户点击后出现，组件本身按需下载 */}
      <Suspense fallback={null}>
        {/* 社媒分享素材弹窗：Canvas 本地出图，无网络请求（规格外延伸功能） */}
        {shareOpen && activity !== undefined && (
          <ShareStudioModal
            activity={activity}
            records={cleanedRecords.cleaned}
            distanceUnit={distanceUnit}
            ftp={ftp}
            maxHeartRate={maxHeartRate}
            onClose={() => setShareOpen(false)}
          />
        )}

        {/* 地图框选建段弹窗（二期）：截取任意路段，创建后跳转赛段页 */}
        {segmentCreatorOpen && activity !== undefined && (
          <SegmentCreatorDialog
            open
            onClose={() => setSegmentCreatorOpen(false)}
            activityName={activity.name || `${formatDate(activity.startTime)} 骑行`}
            coordinateSystem={activity.coordinateSystem}
            trackOffset={activity.trackOffset}
            records={records}
            startTime={activity.startTime}
            sourceActivityId={activity.id}
            activityRepository={repository}
            sourceIndex={0}
          />
        )}

        {/* 导出选项面板（方案 B）：录制期间保持打开并展示进度，禁止重复触发 */}
        {videoDialogOpen && (
          <VideoExportDialog
            exporting={exportingVideo}
            progressLabel={videoProgressLabel}
            notice={videoExportNotice}
            captionData={
              activity !== undefined
                ? {
                    distanceMeters: activity.distance,
                    elevationGainMeters: activity.elevationGain,
                    movingSeconds: activity.duration,
                  }
                : undefined
            }
            onClose={() => setVideoDialogOpen(false)}
            onConfirm={handleExportConfirm}
          />
        )}

        {/* 录制前引导层：说明将要发生什么，并给出「录真实页面 / 不用授权」两个明确选择 */}
        {exportGuideOpen && (
          <VideoExportGuide
            canCapture={canCaptureTab()}
            exporting={exportingVideo}
            progressLabel={videoProgressLabel}
            onClose={() => {
              setExportGuideOpen(false)
              pendingExportRef.current = null
            }}
            onRecord={() => {
              const settings = pendingExportRef.current
              if (settings !== null) {
                void handleExportVideo(settings, true)
              }
            }}
            onBuiltin={() => {
              const settings = pendingExportRef.current
              if (settings !== null) {
                void handleExportVideo(settings, false)
              }
            }}
          />
        )}
      </Suspense>
    </div>
  )
}

/**
 * 训练区间区块 props。
 */
interface TrainingZonesSectionProps {
  /** 心率区间分布（null = 最大心率未配置） */
  heartRateZones: ZoneDistribution[] | null

  /** 功率区间分布（null = FTP 未配置） */
  powerZones: ZoneDistribution[] | null

  /** 逐点数据是否含心率 */
  hasHeartRateData: boolean

  /** 逐点数据是否含功率 */
  hasPowerData: boolean

  /** 强度因子（FTP 缺失或 NP 不可算时为 undefined） */
  intensityFactor: number | undefined

  /** 训练压力分数（同上） */
  tss: number | undefined

  /** 平均心率（摘要字段，缺失为 undefined） */
  avgHeartRate: number | undefined

  /** 最大心率（摘要字段，缺失为 undefined） */
  maxHeartRate: number | undefined

  /** 最小心率（逐点计算，缺失为 undefined） */
  minHeartRate: number | undefined

  /** 心率折线图数据（抽稀后逐点记录） */
  heartRateRecords: ActivityRecord[]

  /** 心率区间基线（用户设置的最大心率 bpm）：换算各区间心率范围 */
  heartRateBaseline: number | undefined

  /** 功率区间基线（用户设置的 FTP W）：换算各区间功率范围 */
  ftpBaseline: number | undefined

  /** 当前数据源（配置缺失引导用：作者源改本地设置无效） */
  profileSource: DataSource
}

/**
 * 训练区间区块（规格 §26）：心率统计（平均/最大/最小）+ 心率折线图 +
 * 心率/功率区间分布条 + IF/TSS + 计算方式说明。
 * 仅当对应配置存在且数据含该指标时显示区间；否则按原因分别提示——
 * 配置缺失给「缺什么 + 去哪设置」，数据缺失说明本活动无该指标（无依据不伪造计算）。
 *
 * @param props 组件参数
 */
function TrainingZonesSection({
  heartRateZones,
  powerZones,
  hasHeartRateData,
  hasPowerData,
  intensityFactor,
  tss,
  avgHeartRate,
  maxHeartRate,
  minHeartRate,
  heartRateRecords,
  heartRateBaseline,
  ftpBaseline,
  profileSource,
}: TrainingZonesSectionProps) {
  const showHeartRate = heartRateZones !== null && hasHeartRateData
  const showPower = powerZones !== null && hasPowerData
  // 各区间的数值范围（心率 bpm / 功率 W）：基线缺失时为空，行内不显示范围
  const heartRateRanges = useMemo(() => heartRateZoneRanges(heartRateBaseline), [heartRateBaseline])
  const powerRanges = useMemo(() => powerZoneRanges(ftpBaseline), [ftpBaseline])

  // 心率统计行：摘要平均/最大 + 逐点最小，缺失显示 '—'
  const heartRateStats: ReadonlyArray<{ label: string; value: number | undefined }> = [
    { label: '平均心率', value: avgHeartRate },
    { label: '最大心率', value: maxHeartRate },
    { label: '最小心率', value: minHeartRate },
  ]

  // 区间划分基准（用户设置的最大心率 / FTP）：让各区间范围有据可依
  const baselineNote = [
    heartRateBaseline === undefined ? undefined : `最大心率 ${Math.round(heartRateBaseline)} bpm`,
    ftpBaseline === undefined ? undefined : `FTP ${Math.round(ftpBaseline)} W`,
  ]
    .filter((item): item is string => item !== undefined)
    .join(' · ')

  // 区间/指标均无可显示内容（配置缺失或数据无对应指标）时显示引导文案
  const metrics =
    intensityFactor !== undefined && tss !== undefined ? (
      <div className="activity-detail__zones-metrics">
        <span>强度因子（IF）{intensityFactor.toFixed(2)}</span>
        <span>训练压力分数（TSS）{Math.round(tss)}</span>
      </div>
    ) : null

  return (
    <section className="activity-detail__zones" aria-label="训练区间">
      <h2 className="activity-detail__zones-title">训练区间</h2>
      {baselineNote.length > 0 && (
        <p className="activity-detail__zones-note">区间划分基准：{baselineNote}</p>
      )}
      {hasHeartRateData && (
        <div className="activity-detail__hr-analysis">
          <div className="activity-detail__hr-stats">
            {heartRateStats.map((stat) => (
              <span key={stat.label}>
                {stat.label} {stat.value === undefined ? '—' : `${Math.round(stat.value)} bpm`}
              </span>
            ))}
          </div>
          <HeartRateChart records={heartRateRecords} />
        </div>
      )}
      {/* 心率/功率各自说明原因：配置缺失给引导（可修复），数据缺失说明本活动无该指标 */}
      {showHeartRate && heartRateZones !== null ? (
        <ZoneGroup
          title="心率区间"
          zones={heartRateZones}
          names={HEART_RATE_ZONE_NAMES}
          ranges={heartRateRanges}
          unit="bpm"
        />
      ) : hasHeartRateData ? (
        <ProfileSetupHint field="maxHeartRate" source={profileSource} />
      ) : (
        <p className="activity-detail__zones-guide">{NO_HEART_RATE_DATA_TEXT}</p>
      )}
      {showPower && powerZones !== null ? (
        <ZoneGroup
          title="功率区间"
          zones={powerZones}
          names={POWER_ZONE_NAMES}
          ranges={powerRanges}
          unit="W"
        />
      ) : hasPowerData ? (
        <ProfileSetupHint field="ftp" source={profileSource} />
      ) : (
        <p className="activity-detail__zones-guide">{NO_POWER_DATA_TEXT}</p>
      )}
      {metrics}
      <details className="activity-detail__zones-help">
        <summary>计算方式说明</summary>
        <ul>
          <li>心率区间：按最大心率百分比划分（&lt;60% / 60-70% / 70-80% / 80-90% / ≥90%），按逐点时间间隔累计各区时长</li>
          <li>功率区间：按 FTP 百分比划分（&lt;55% / 55-75% / 75-90% / 90-105% / ≥105%）</li>
          <li>
            每行右侧的数值范围由你设置的最大心率 / FTP 换算（如最大心率 190 bpm 时，Z4 阈值区为
            152–171 bpm）；恰好落在边界上的数据归入更高的区间
          </li>
          <li>标准化功率（NP）：30 秒滑动平均的四次方均值再开四次方，反映体感强度而非简单平均</li>
          <li>强度因子（IF）= NP ÷ FTP</li>
          <li>训练压力分数（TSS）= 时长（秒）× IF² × 100 ÷ 3600，以 IF=1 骑行 1 小时为 100 分</li>
        </ul>
      </details>
    </section>
  )
}

/**
 * 单个区间行的范围文案：开区间侧写作「<x」「≥x」（与区间划分的边界归属一致）。
 *
 * @param range 区间范围（缺失时返回空串）
 * @param unit 单位（bpm / W）
 */
function formatZoneRange(range: ZoneRange | undefined, unit: string): string {
  if (range === undefined) {
    return ''
  }
  if (range.min === undefined && range.max !== undefined) {
    return `<${range.max} ${unit}`
  }
  if (range.max === undefined && range.min !== undefined) {
    return `≥${range.min} ${unit}`
  }
  if (range.min !== undefined && range.max !== undefined) {
    return `${range.min}–${range.max} ${unit}`
  }
  return ''
}

/**
 * 单个指标（心率/功率）的区间分布组：标题 + 5 行分布条。
 * 每行显示区间名、数值范围、时长与占比，条宽按 percent 渲染。
 *
 * @param title 分组标题
 * @param zones 5 个区间分布（按 1-5 顺序）
 * @param names 区间名称（Z1-Z5）
 * @param ranges 各区间数值范围（基线缺失时为空数组，行内不显示范围）
 * @param unit 范围单位（bpm / W）
 */
function ZoneGroup({
  title,
  zones,
  names,
  ranges,
  unit,
}: {
  title: string
  zones: ZoneDistribution[]
  names: readonly string[]
  ranges: readonly ZoneRange[]
  unit: string
}) {
  return (
    <div className="activity-detail__zone-group">
      <h3 className="activity-detail__zone-group-title">{title}</h3>
      {zones.map((entry) => {
        const rangeText = formatZoneRange(
          ranges.find((item) => item.zone === entry.zone),
          unit,
        )
        return (
          <div key={entry.zone} className="zone-row">
            <span className="zone-row__label">
              Z{entry.zone} {names[entry.zone - 1]}
            </span>
            {rangeText.length > 0 && <span className="zone-row__range">{rangeText}</span>}
            <div className="zone-row__bar">
            <div
              className="zone-row__bar-fill"
              style={{
                width: `${Math.min(100, entry.percent)}%`,
                backgroundColor: ZONE_COLORS[entry.zone - 1],
              }}
            />
            </div>
            <span className="zone-row__time">{formatDuration(entry.seconds)}</span>
            <span className="zone-row__percent">{Math.round(entry.percent)}%</span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * 提示态视图（加载中 / 不存在 / 出错）。
 *
 * @param state 加载状态
 */
function DetailNotice({ state }: { state: LoadState }) {
  const message =
    state === 'loading'
      ? '加载中…'
      : state === 'notFound'
        ? '活动不存在或已删除'
        : '加载失败，请刷新重试'
  return <div className="activity-detail__notice">{message}</div>
}

/**
 * 作者活动深链兜底视图：作者数据被隐藏时打开作者活动链接，
 * 提示该记录属于作者示例数据，可仅本次临时查看（不改可见性设置，
 * 离开详情页自动恢复）。
 *
 * @param onPeek 进入临时查看回调
 */
function AuthorHiddenDeepLink({ onPeek }: { onPeek: () => void }) {
  return (
    <div className="activity-detail__notice">
      这条记录属于作者示例数据，当前已隐藏。
      <button type="button" className="activity-detail__peek-button" onClick={onPeek}>
        仅本次查看
      </button>
    </div>
  )
}

export default ActivityDetailPage



