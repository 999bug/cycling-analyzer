/**
 * 训练状态（Fitness / Fatigue / Form）计算（规格 §39 P2）。
 *
 * 标准模型（TrainingPeaks / Banister）：
 * - 每日负荷：见 `trainingLoad.buildDailyLoad`——功率 TSS 优先，无功率时心率
 *   TRIMP 兜底并折算到同一 TSS 口径
 * - CTL（Fitness）= 每日负荷的 42 天指数加权平均
 * - ATL（Fatigue）= 每日负荷的 7 天指数加权平均
 * - TSB（Form）= 前一日 CTL − 前一日 ATL
 *
 * 本模块只负责 EWMA 递推；负荷来源与缺失判断在 `trainingLoad`。
 * 无可用配置或数据的活动不参与计算（不伪造，规格 §26）；
 * NP 缺失的历史活动由调用方回填后再计算。
 */
import { buildDailyLoad } from '@/features/analysis/trainingLoad'
import { localDateKey } from '@/utils/format'

/** CTL 指数加权时间常数（天） */
export const CTL_TIME_CONSTANT_DAYS = 42

/** ATL 指数加权时间常数（天） */
export const ATL_TIME_CONSTANT_DAYS = 7

/**
 * 训练状态单日数据点。
 */
export interface TrainingStatusPoint {
  /** 本地日期键（YYYY-MM-DD） */
  date: string

  /** 长期训练负荷（Fitness） */
  ctl: number

  /** 短期训练负荷（Fatigue） */
  atl: number

  /** 状态（Form = 前一日 CTL − ATL） */
  tsb: number
}

/**
 * 参与 TSS 聚合的活动输入（listAllSummaries 摘要子集）。
 */
export interface TssActivity {
  /** 开始时间（ISO 8601） */
  startTime: string

  /** 骑行计时时长（秒） */
  duration: number

  /** 标准化功率（W；缺失 = 无功率数据，不参与） */
  normalizedPower?: number
}

/**
 * 聚合每日 TSS（历史功率口径入口，保留给现有调用与测试）。
 *
 * 训练状态的新入口是 `trainingLoad.buildDailyLoad`（功率优先、心率 TRIMP 兜底）；
 * 此处委托其功率分支，确保 TSS 公式与「无 NP 跳过」口径只有一处实现。
 *
 * @param activities 全部活动摘要
 * @param ftp 功能阈值功率（W）
 * @returns 本地日期键 → 当日 TSS
 */
export function buildDailyTss(
  activities: readonly TssActivity[],
  ftp: number,
): Map<string, number> {
  return buildDailyLoad(activities, { ftp }).daily
}

/**
 * 计算训练状态序列：从首个有 TSS 的日期迭代至参考日，EWMA 递推 CTL/ATL。
 * 返回最后 days 天的数据点；无任何 TSS 数据时返回空数组。
 *
 * @param dailyTss 每日负荷（buildDailyLoad / buildDailyTss 输出）
 * @param days 返回的天数（默认 90）
 * @param now 参考时间（默认当前时间，测试可注入固定时间）
 * @returns 按日期升序的训练状态点
 */
export function buildTrainingStatus(
  dailyTss: ReadonlyMap<string, number>,
  days = 90,
  now: Date = new Date(),
): TrainingStatusPoint[] {
  if (dailyTss.size === 0 || days <= 0) {
    return []
  }

  // 迭代起点：首个 TSS 日期的本地零点
  const firstDate = [...dailyTss.keys()].sort()[0]
  const [year, month, day] = firstDate.split('-').map(Number)
  const endMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  const points: TrainingStatusPoint[] = []
  let ctl = 0
  let atl = 0
  // 用本地日期分量逐日推进，避开 DST 平移导致的毫秒误差（同 buildYearGrid）
  for (
    let cursor = new Date(year, month - 1, day);
    cursor.getTime() <= endMs;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1)
  ) {
    const dateKey = localDateKey(cursor)
    const tss = dailyTss.get(dateKey) ?? 0
    // 当日 TSB 使用前一日负荷（TrainingPeaks 口径）
    const tsb = ctl - atl
    ctl += (tss - ctl) / CTL_TIME_CONSTANT_DAYS
    atl += (tss - atl) / ATL_TIME_CONSTANT_DAYS
    points.push({ date: dateKey, ctl, atl, tsb })
  }
  return points.slice(-days)
}

/**
 * 本地时区日期键（YYYY-MM-DD，两位补零）。
 *
 * @param date 日期
 * @returns 如 "2026-08-17"
 */
// localDateKey 抽到 @/utils/format 共享，避免三处重复实现

