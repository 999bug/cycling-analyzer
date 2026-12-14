/**
 * 区间统计（详情页「拖选区间 → 区间指标卡 + 地图高亮/缩放」）。
 *
 * 输入必须是**未抽稀的密集逐点记录**（详情页传完整 `records`，不是图表用的
 * `chartRecords`）：运动时长判定依赖相邻采样间隔，抽稀后的采样间隔可达分钟级，
 * 会把正常骑行段误判成暂停（见 `@/features/activity/movingTime` 的口径说明）；
 * 累计距离与海拔的边界精度同样依赖密集采样。
 *
 * 口径说明：
 * - 区间按 timestamp **闭区间** [start, end] 取记录（含端点），开始/结束顺序
 *   在内部归一化；区间内不足 2 条记录视为无效（undefined），不伪造统计。
 * - 距离优先用区间首末记录的累计 `distance` 之差；缺失（或差值异常为负）时
 *   对区间内相邻坐标做 haversine 求和，并额外计入「选区起点之前最近一条记录
 *   → 首个区间点」的边界位移（选区起点通常落在两个采样点之间）。两者都
 *   不可用返回 undefined（缺失 ≠ 0，规格 §25）。
 * - 运动时长：对**区间内**记录调用 `movingDurationOf`（全站唯一运动口径）；
 *   结果为 0（完全静止/无距离数据）时回退 `elapsedSeconds`，与活动汇总
 *   `calculateSummary` 的兜底口径一致。
 * - 爬升/下降复用 `buildElevationProfile`（与活动总爬升同一算法）。
 * - 平均心率/功率/踏频只对区间内有值样本求算术平均，无样本为 undefined。
 * - 所有结果保留领域模型原始单位（米 / 秒 / m/s / bpm / W / rpm），
 *   显示层负责换算。
 */
import { buildElevationProfile } from '@/fit/calculator/elevationProfile'
import { movingDurationOf } from '@/features/activity/movingTime'
import { haversineMeters } from '@/charts/timeline'
import type { ActivityRecord } from '@/types/activity'

/**
 * 选区时间范围（Unix 秒，闭区间）。
 */
export interface SelectionRange {
  /** 选区开始时间戳（Unix 秒） */
  startTimestamp: number

  /** 选区结束时间戳（Unix 秒） */
  endTimestamp: number
}

/**
 * 区间统计结果（原始单位，缺失字段为 undefined）。
 */
export interface SelectionStats {
  /** 区间距离（米）；无累计距离且无可用坐标时为 undefined */
  distanceMeters?: number

  /** 区间运动时长（秒，运动口径；无法判定时回退区间时长） */
  movingDurationSeconds?: number

  /** 区间时长（秒，结束 − 开始，含暂停） */
  elapsedSeconds: number

  /** 区间爬升（米）；区间内无任何海拔字段时为 undefined */
  elevationGainMeters?: number

  /** 区间下降（米）；区间内无任何海拔字段时为 undefined */
  elevationLossMeters?: number

  /** 平均速度（m/s，距离 ÷ 运动时长；任一不可用或为 0 时 undefined） */
  avgSpeedMps?: number

  /** 平均心率（bpm，区间内有值样本的算术平均） */
  avgHeartRate?: number

  /** 平均功率（W，区间内有值样本的算术平均） */
  avgPower?: number

  /** 平均踏频（rpm，区间内有值样本的算术平均） */
  avgCadence?: number

  /** 平均坡度（%，首末海拔差 ÷ 区间距离 × 100） */
  avgGradePercent?: number

  /** 区间首点累计距离（米） */
  startDistanceMeters?: number

  /** 区间末点累计距离（米） */
  endDistanceMeters?: number

  /** 区间首点海拔（米） */
  startAltitudeMeters?: number

  /** 区间末点海拔（米） */
  endAltitudeMeters?: number

  /** 区间内记录数 */
  sampleCount: number
}

/**
 * 首末累计距离差（米）；任一端缺失或差值异常（负数/非有限）时 undefined。
 *
 * @param points 区间内记录（时间升序，至少 2 条）
 * @returns 距离差；不可用时 undefined
 */
function distanceFromCumulative(points: readonly ActivityRecord[]): number | undefined {
  const first = points[0].distance
  const last = points[points.length - 1].distance
  if (first === undefined || last === undefined) {
    return undefined
  }
  const diff = last - first
  return Number.isFinite(diff) && diff >= 0 ? diff : undefined
}

/**
 * 坐标逐段 haversine 求和（米）。
 *
 * @param points 参与求和的点序列（时间升序）
 * @returns 距离（米）；没有任何相邻点同时具备经纬度时 undefined
 */
function distanceFromCoordinates(points: readonly ActivityRecord[]): number | undefined {
  let sum = 0
  let pairs = 0
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    if (
      prev.latitude === undefined ||
      prev.longitude === undefined ||
      curr.latitude === undefined ||
      curr.longitude === undefined
    ) {
      continue
    }
    sum += haversineMeters(prev.latitude, prev.longitude, curr.latitude, curr.longitude)
    pairs += 1
  }
  return pairs > 0 ? sum : undefined
}

/**
 * 区间内某字段有值样本的算术平均（不把缺失当 0）。
 *
 * @param points 区间内记录
 * @param field 字段名
 * @returns 平均值；无有效样本时 undefined
 */
function averageOf(
  points: readonly ActivityRecord[],
  field: 'heartRate' | 'power' | 'cadence',
): number | undefined {
  let sum = 0
  let count = 0
  for (const point of points) {
    const value = point[field]
    if (value !== undefined && Number.isFinite(value)) {
      sum += value
      count += 1
    }
  }
  return count > 0 ? sum / count : undefined
}

/**
 * 构建区间统计。
 *
 * @param records 密集逐点记录（详情页传完整 records）
 * @param range 选区时间范围（Unix 秒；顺序不敏感，闭区间）
 * @returns 区间统计；区间无效（非有限/零宽/样本不足）时 undefined
 */
export function buildSelectionStats(
  records: readonly ActivityRecord[],
  range: SelectionRange,
): SelectionStats | undefined {
  const { startTimestamp, endTimestamp } = range
  if (!Number.isFinite(startTimestamp) || !Number.isFinite(endTimestamp)) {
    return undefined
  }
  const start = Math.min(startTimestamp, endTimestamp)
  const end = Math.max(startTimestamp, endTimestamp)
  if (start === end) {
    return undefined
  }

  // 按时间升序后定位区间：闭区间 [start, end]，并记住首点前一条用于边界位移
  const sorted = [...records].sort((a, b) => a.timestamp - b.timestamp)
  const firstInRangeIndex = sorted.findIndex((record) => record.timestamp >= start)
  if (firstInRangeIndex === -1 || sorted[firstInRangeIndex].timestamp > end) {
    return undefined
  }
  const inRange: ActivityRecord[] = []
  for (let i = firstInRangeIndex; i < sorted.length && sorted[i].timestamp <= end; i++) {
    inRange.push(sorted[i])
  }
  if (inRange.length < 2) {
    return undefined
  }
  const leadIn = firstInRangeIndex > 0 ? sorted[firstInRangeIndex - 1] : undefined

  // 距离：累计距离差优先；否则 haversine（含起点前的边界位移）。
  // 坡度另用「区间内」几何距离，保证分子（首末海拔差）与分母覆盖同一段。
  const cumulativeDistance = distanceFromCumulative(inRange)
  // 仅累计距离不可用时才做 haversine（O(n) 三角运算，长区间避免无谓开销）
  const inRangeCoordinateDistance =
    cumulativeDistance === undefined ? distanceFromCoordinates(inRange) : undefined
  const distanceMeters =
    cumulativeDistance ??
    (leadIn === undefined
      ? inRangeCoordinateDistance
      : distanceFromCoordinates([leadIn, ...inRange]))
  const gradeDistanceMeters = cumulativeDistance ?? inRangeCoordinateDistance

  const elapsedSeconds = end - start
  const moving = movingDurationOf(inRange)
  const movingDurationSeconds = moving > 0 ? moving : elapsedSeconds

  // 爬升/下降与活动总爬升同口径（同一算法模块）
  const elevation = buildElevationProfile(inRange)

  const firstPoint = inRange[0]
  const lastPoint = inRange[inRange.length - 1]
  const startAltitudeMeters = firstPoint.altitude
  const endAltitudeMeters = lastPoint.altitude
  const avgGradePercent =
    gradeDistanceMeters !== undefined &&
    gradeDistanceMeters > 0 &&
    startAltitudeMeters !== undefined &&
    endAltitudeMeters !== undefined
      ? ((endAltitudeMeters - startAltitudeMeters) / gradeDistanceMeters) * 100
      : undefined

  return {
    distanceMeters,
    movingDurationSeconds,
    elapsedSeconds,
    elevationGainMeters: elevation.elevationGain,
    elevationLossMeters: elevation.elevationLoss,
    avgSpeedMps:
      distanceMeters !== undefined && distanceMeters > 0 && movingDurationSeconds > 0
        ? distanceMeters / movingDurationSeconds
        : undefined,
    avgHeartRate: averageOf(inRange, 'heartRate'),
    avgPower: averageOf(inRange, 'power'),
    avgCadence: averageOf(inRange, 'cadence'),
    avgGradePercent,
    startDistanceMeters: firstPoint.distance,
    endDistanceMeters: lastPoint.distance,
    startAltitudeMeters,
    endAltitudeMeters,
    sampleCount: inRange.length,
  }
}
