/**
 * 统计计算器：从标准化记录计算活动汇总指标。
 *
 * 数据一致性（规格 §45）：业务计算数据独立于 FIT 原始数据保存，
 * 算法升级时可重新计算 Activity Summary 而无需重新解析 FIT。
 *
 * 设备值优先口径（速度/距离准确性修复）：session 提供的 totalDistance /
 * avgSpeed / maxSpeed 是设备在活动结束时写入的最终值（佳明 App 显示同源），
 * 比记录点回推更可靠——记录点可能在 session 结束前停止写入、GPS 漂移修正
 * 也不会回写记录点；缺失时才回退到记录计算。GPX 无 session，时长按
 * 「移动时间」估算（剔除长暂停与完全静止段，有挪动的短停计时不停），
 * 否则红灯暂停会拉低均速（行者/Strava 同口径）。
 *
 * 缺失字段一律返回 undefined（规格 §25：null ≠ 0）。
 */
import type { RawFitSession } from '@/fit/decoder/fitDecoder'
import { movingDurationOf } from '@/features/activity/movingTime'
import { buildElevationProfile, type ElevationProfile } from '@/fit/calculator/elevationProfile'
import type { ActivityRecord } from '@/types/activity'

/**
 * 统计汇总结果（Activity 的部分字段）。
 */
export interface ActivitySummary {
  /** 计时时长（秒），优先会话 totalTimerTime */
  duration: number
  /** 总耗时（秒，含暂停），优先会话 totalElapsedTime */
  elapsedTime: number
  /** 总距离（米） */
  distance: number
  /** 累计爬升（米）；数据源无任何海拔字段时为 undefined（规格 §25 缺失≠0） */
  elevationGain?: number
  /** 累计下降（米） */
  elevationLoss?: number
  /** 卡路里（千卡，仅会话提供时存在） */
  calories?: number
  /** 平均速度（m/s） */
  avgSpeed?: number
  /** 最高速度（m/s） */
  maxSpeed?: number
  /** 平均心率（bpm） */
  avgHeartRate?: number
  /** 最高心率（bpm） */
  maxHeartRate?: number
  /** 平均踏频（rpm） */
  avgCadence?: number
  /** 最高踏频（rpm） */
  maxCadence?: number
  /** 平均功率（W） */
  avgPower?: number
  /** 最高功率（W） */
  maxPower?: number
}

/**
 * 计算活动统计汇总。
 *
 * @param records 标准化逐点记录
 * @param session 解码的会话原始数据（可选，提供计时与卡路里等设备汇总）
 */
export function calculateSummary(
  records: ActivityRecord[],
  session?: Partial<RawFitSession>,
): ActivitySummary {
  if (records.length === 0) {
    return {
      duration: 0,
      elapsedTime: 0,
      distance: 0,
      elevationGain: undefined,
    }
  }

  // 距离：设备最终值优先（佳明 App 显示同源），记录点可能提前停写或受漂移修正影响
  const distance = session?.totalDistance ?? lastDistance(records) ?? estimateDistance(records)
  // 时长：FIT 用设备计时（移动口径）；GPX 无 session，按移动时间估算
  // （剔除长暂停与完全静止段，有挪动的短停计时不停）；估算为 0（极稀疏
  // 轨迹/无距离数据无法判定移动）时回退首末时间差保底
  const duration = session?.totalTimerTime ?? (estimateMovingDuration(records) || recordsDuration(records))
  // 总耗时：含暂停，无会话时为记录首末时间差
  const elapsedTime = session?.totalElapsedTime ?? recordsDuration(records)
  // 平均速度：设备值与佳明 App 显示同源；缺失时距离/移动时长（同为移动口径）
  const avgSpeed =
    session?.avgSpeed !== undefined && session.avgSpeed > 0
      ? session.avgSpeed
      : duration > 0 && distance > 0
        ? distance / duration
        : undefined

  // 单次遍历聚合 max/avg：此前 7 个 maxOf/averageOf 各自 map 建 n 长中间数组，
  // 3 万点活动一次摘要计算分配 ~200 万个中间元素（GC 压力）；语义与逐字段
  // map+filter 完全一致（cadence 见下方行业口径注释）
  let maxSpeed: number | undefined
  let heartRateSum = 0
  let heartRateCount = 0
  let maxHeartRate: number | undefined
  let cadenceSum = 0
  let cadenceCount = 0
  let maxCadence: number | undefined
  let powerSum = 0
  let powerCount = 0
  let maxPower: number | undefined
  for (const record of records) {
    const { speed, heartRate, cadence, power } = record
    if (speed !== undefined && (maxSpeed === undefined || speed > maxSpeed)) {
      maxSpeed = speed
    }
    if (heartRate !== undefined) {
      heartRateSum += heartRate
      heartRateCount++
      if (maxHeartRate === undefined || heartRate > maxHeartRate) {
        maxHeartRate = heartRate
      }
    }
    if (cadence !== undefined) {
      if (maxCadence === undefined || cadence > maxCadence) {
        maxCadence = cadence
      }
      if (cadence > 0) {
        cadenceSum += cadence
        cadenceCount++
      }
    }
    if (power !== undefined) {
      powerSum += power
      powerCount++
      if (maxPower === undefined || power > maxPower) {
        maxPower = power
      }
    }
  }

  return {
    duration,
    elapsedTime,
    distance,
    // 爬升/下降优先采用设备预计算（session.totalAscent/totalDescent）——
    // 设备对原始气压高度已做平滑与尖刺过滤；缺失（GPX 等无会话数据源）时
    // 用记录海拔做「平滑 + 滞回 + 坡度门限」估算，避免相邻正增量裸累加时
    // 被高度量化噪声（±0.5~1m@1Hz）虚增（实测可虚高 50%+）
    ...calculateElevation(session, records),
    calories: session?.totalCalories,
    avgSpeed,
    // 最高速度同样优先设备最终值（高频采样峰值，记录点可能漏采瞬时峰）
    maxSpeed: session?.maxSpeed ?? maxSpeed,
    // 心率/功率优先设备值：暂停期间（红绿灯）records 平均会混入静息心率拉低
    // 均值，设备值与佳明 App 显示同源；设备写 0 表示无效，视为缺失回退
    avgHeartRate: pickPositive(session?.avgHeartRate) ?? (heartRateCount > 0 ? heartRateSum / heartRateCount : undefined),
    maxHeartRate: pickPositive(session?.maxHeartRate) ?? maxHeartRate,
    // 行业口径（Strava）：avgCadence 排除滑行点（cadence=0），仅对踩踏中的
    // 点求平均，否则被零值拉低；maxCadence 仍取全部记录的最大值（含 0 异常点）
    avgCadence: cadenceCount > 0 ? cadenceSum / cadenceCount : undefined,
    maxCadence,
    avgPower: pickPositive(session?.avgPower) ?? (powerCount > 0 ? powerSum / powerCount : undefined),
    maxPower: pickPositive(session?.maxPower) ?? maxPower,
  }
}

/** 取正值（设备写 0 表示无效字段，视为缺失） */
function pickPositive(value: number | undefined): number | undefined {
  return value !== undefined && value > 0 ? value : undefined
}

/** 记录首末时间差（秒） */
function recordsDuration(records: ActivityRecord[]): number {
  const first = records[0].timestamp
  const last = records[records.length - 1].timestamp
  return Math.max(0, last - first)
}

/**
 * 估算移动时长（秒）：按相邻点间隔分档累计「有位移/未暂停」的时间段。
 *
 * 用于无 session 的数据源（GPX）：GPX 没有设备计时/暂停信息，若直接用
 * 首末时间差，红绿灯与休息的静止时间会拉低均速（行者/Strava/佳明 App 均
 * 按移动时间显示均速）。判定规则见 `@/features/activity/movingTime`
 * （与在线回放的时间轴压缩同源，保证均速分母与回放时长口径一致）。
 *
 * @param records 标准化逐点记录（依赖累计距离字段）
 */
function estimateMovingDuration(records: ActivityRecord[]): number {
  return movingDurationOf(records)
}

/** 末点累计距离（米），无 distance 字段时为 undefined */
function lastDistance(records: ActivityRecord[]): number | undefined {
  for (let i = records.length - 1; i >= 0; i--) {
    if (records[i].distance !== undefined) {
      return records[i].distance
    }
  }
  return undefined
}

/**
 * 无距离字段时按前点速度 × 时间间隔累加估算。
 */
function estimateDistance(records: ActivityRecord[]): number {
  let distance = 0
  for (let i = 1; i < records.length; i++) {
    const prev = records[i - 1]
    const speed = prev.speed ?? 0
    const delta = records[i].timestamp - prev.timestamp
    if (delta > 0) {
      distance += speed * delta
    }
  }
  return distance
}

/**
 * 爬升/下降汇总：session 提供设备预计算值时优先（缺失一侧仅回退该侧），
 * 否则整体走记录估算。
 */
function calculateElevation(
  session: Partial<RawFitSession> | undefined,
  records: ActivityRecord[],
): ElevationProfile {
  if (session?.totalAscent !== undefined && session?.totalDescent !== undefined) {
    return { elevationGain: session.totalAscent, elevationLoss: session.totalDescent }
  }
  const profile = buildElevationProfile(records)
  return {
    elevationGain: session?.totalAscent ?? profile.elevationGain,
    elevationLoss: session?.totalDescent ?? profile.elevationLoss,
  }
}
