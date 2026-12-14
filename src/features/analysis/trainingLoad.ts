/**
 * 单次骑行训练负荷：功率 TSS 优先，心率 TRIMP 兜底。
 *
 * - 功率口径：有 FTP 且骑行有标准化功率时，复用 `intensity.ts` 的 IF/TSS 公式，
 *   以 IF=1 骑行 1 小时为 100 分；
 * - 心率口径：无功率时按 Banister TRIMP 计算（平均心率相对储备心率的强度），
 *   再缩放到同一 TSS 口径——「1 小时阈值心率（90% 最大心率）负荷 = 100」。
 *
 * 两种口径都不可用时返回 undefined，由调用方决定如何提示（不伪造，规格 §25/§26）。
 * 心率值与配置值同样做有限性校验：NaN / Infinity 视为缺失。
 */
import { calculateIntensityFactor, calculateTss } from '@/features/analysis/intensity'
import { localDateKey } from '@/utils/format'

/** Banister TRIMP 强度系数（性别常量） */
const TRIMP_WEIGHT = 0.64

/** Banister TRIMP 指数系数（强度放大） */
const TRIMP_EXPONENT = 1.92

/** 阈值心率占最大心率的比例（1 小时阈值心率 = 100 TSS 的定标点） */
const THRESHOLD_HEART_RATE_RATIO = 0.9

/** 阈值负荷定标：1 小时阈值心率对应 100 */
const THRESHOLD_LOAD_SCALE = 100

/**
 * 计算负荷所需的训练配置（UserProfile 的结构子集）。
 */
export interface LoadProfile {
  /** 功能阈值功率（W） */
  ftp?: number

  /** 最大心率（bpm） */
  maxHeartRate?: number

  /** 静息心率（bpm） */
  restingHeartRate?: number
}

/**
 * 参与负荷计算的骑行输入（活动摘要的结构子集）。
 */
export interface LoadActivity {
  /** 开始时间（ISO 8601） */
  startTime: string

  /** 骑行计时时长（秒） */
  duration: number

  /** 标准化功率（W；缺失 = 无功率数据） */
  normalizedPower?: number

  /** 平均心率（bpm；缺失 = 无心率数据） */
  avgHeartRate?: number
}

/**
 * 单次骑行负荷计算结果。
 */
export interface RideLoad {
  /** 训练负荷（TSS 口径） */
  load: number

  /** 负荷来源：功率 TSS / 心率 TRIMP */
  source: 'power' | 'heart-rate'
}

/**
 * 每日负荷聚合结果。
 */
export interface DailyLoadResult {
  /** 本地日期键（YYYY-MM-DD）→ 当日负荷 */
  daily: Map<string, number>

  /** 按功率计算的骑行次数 */
  powerRides: number

  /** 按心率估算的骑行次数 */
  heartRateRides: number

  /** 无可用负荷（缺功率/心率或配置）的骑行次数 */
  withoutLoad: number
}

/**
 * 是否具备功率负荷口径：FTP 有效且为正。
 *
 * @param profile 训练配置
 */
export function hasPowerLoadSource(
  profile: LoadProfile,
): profile is LoadProfile & { ftp: number } {
  return profile.ftp !== undefined && Number.isFinite(profile.ftp) && profile.ftp > 0
}

/**
 * 是否具备心率负荷口径：最大心率、静息心率有效，且最大心率大于静息心率。
 *
 * @param profile 训练配置
 */
export function hasHeartRateLoadSource(
  profile: LoadProfile,
): profile is LoadProfile & { maxHeartRate: number; restingHeartRate: number } {
  const { maxHeartRate, restingHeartRate } = profile
  return (
    maxHeartRate !== undefined &&
    Number.isFinite(maxHeartRate) &&
    maxHeartRate > 0 &&
    restingHeartRate !== undefined &&
    Number.isFinite(restingHeartRate) &&
    restingHeartRate >= 0 &&
    maxHeartRate > restingHeartRate
  )
}

/**
 * 将数值夹在闭区间内。
 *
 * @param value 原值
 * @param min 下限
 * @param max 上限
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * 计算单次骑行的训练负荷：功率优先，心率兜底。
 *
 * @param activity 骑行输入
 * @param profile 训练配置
 * @returns 负荷与来源；任一口径不可用时 undefined
 */
export function buildRideLoad(
  activity: LoadActivity,
  profile: LoadProfile,
): RideLoad | undefined {
  if (!Number.isFinite(activity.duration) || activity.duration <= 0) {
    return undefined
  }

  // 功率优先：有 FTP 且该次骑行有正向标准化功率，沿用统一的 IF/TSS 公式
  if (hasPowerLoadSource(profile)) {
    const normalizedPower = activity.normalizedPower
    if (
      normalizedPower !== undefined &&
      Number.isFinite(normalizedPower) &&
      normalizedPower > 0
    ) {
      const intensityFactor = calculateIntensityFactor(normalizedPower, profile.ftp)
      if (intensityFactor !== undefined) {
        const tss = calculateTss(activity.duration, intensityFactor, profile.ftp)
        if (tss !== undefined) {
          return { load: tss, source: 'power' }
        }
      }
    }
  }

  // 心率兜底：Banister TRIMP。平均心率映射到储备心率的比例，指数项放大高强度骑行
  const avgHeartRate = activity.avgHeartRate
  if (
    !hasHeartRateLoadSource(profile) ||
    avgHeartRate === undefined ||
    !Number.isFinite(avgHeartRate)
  ) {
    return undefined
  }
  const { maxHeartRate, restingHeartRate } = profile
  const heartRateReserve = maxHeartRate - restingHeartRate
  const reserve = clamp((avgHeartRate - restingHeartRate) / heartRateReserve, 0, 1)
  const trimp =
    (activity.duration / 60) *
    reserve *
    TRIMP_WEIGHT *
    Math.exp(TRIMP_EXPONENT * reserve)

  // 阈值心率取 90% 最大心率；配置异常（静息心率接近最大心率）时无法定标
  const thresholdReserve =
    (THRESHOLD_HEART_RATE_RATIO * maxHeartRate - restingHeartRate) / heartRateReserve
  if (!Number.isFinite(thresholdReserve) || thresholdReserve <= 0) {
    return undefined
  }
  const thresholdTrimp =
    60 *
    thresholdReserve *
    TRIMP_WEIGHT *
    Math.exp(TRIMP_EXPONENT * thresholdReserve)
  if (
    !Number.isFinite(trimp) ||
    !Number.isFinite(thresholdTrimp) ||
    thresholdTrimp <= 0
  ) {
    return undefined
  }

  const load = (THRESHOLD_LOAD_SCALE * trimp) / thresholdTrimp
  return Number.isFinite(load) ? { load, source: 'heart-rate' } : undefined
}

/**
 * 聚合每日训练负荷：功率优先、心率兜底，同一自然日多次骑行累加。
 *
 * 同一骑行若同时有功率与心率只计一次（功率口径优先）；计数按「骑行次数」
 * 统计，不累加负荷值。调用方可用三种计数向用户标注负荷来源与遗漏。
 *
 * @param activities 全部骑行摘要
 * @param profile 训练配置
 * @returns 每日负荷与来源计数
 */
export function buildDailyLoad(
  activities: readonly LoadActivity[],
  profile: LoadProfile,
): DailyLoadResult {
  const daily = new Map<string, number>()
  let powerRides = 0
  let heartRateRides = 0
  let withoutLoad = 0

  for (const activity of activities) {
    const rideLoad = buildRideLoad(activity, profile)
    if (rideLoad === undefined) {
      withoutLoad += 1
      continue
    }
    const dateKey = localDateKey(new Date(activity.startTime))
    daily.set(dateKey, (daily.get(dateKey) ?? 0) + rideLoad.load)
    if (rideLoad.source === 'power') {
      powerRides += 1
    } else {
      heartRateRides += 1
    }
  }

  return { daily, powerRides, heartRateRides, withoutLoad }
}
