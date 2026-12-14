/**
 * 海拔爬升/下降估算（无 session 设备值时的回退口径）。
 *
 * 从 `calculator.ts` 原样提取：详情页「拖选区间」需要与活动总爬升完全同口径，
 * 若各自复制一份平滑/滞回/坡度门限算法，任一处调参都会让区间爬升与总爬升对不上。
 *
 * 本模块只依赖领域模型（`@/types/activity`），不引入 FIT SDK。
 */
import type { ActivityRecord } from '@/types/activity'

/**
 * 海拔平滑目标时间窗（秒）：滑动平均覆盖约 30s 轨迹，滤掉气压/GPS 海拔的
 * 逐点抖动；窗口按采样间隔自适应换算为点数，限制在 3~51 点。
 */
const ELEV_SMOOTH_TARGET_SEC = 30
const ELEV_SMOOTH_MIN_POINTS = 3
const ELEV_SMOOTH_MAX_POINTS = 51

/**
 * 滞回阈值（米）：平滑海拔从峰值回落超过该值才结算一段爬升（反之结算下降），
 * 抑制高度取整（±0.5m）与漂移噪声造成的假峰谷。
 */
const ELEV_HYSTERESIS_M = 3

/**
 * 坡度门限（%）：相邻点坡度超过该值才允许延伸当前峰/谷——缓坡与漂移噪声
 * 不再无限推高极值，只有真实陡坡参与结算。与设备气压计口径标定：行者码表
 * 210km 样本（设备 totalAscent=1825m）上，本组合输出 1826m（偏差 <1%）；
 * 裸累加为 2818m（虚高 54%）。
 */
const ELEV_GRADE_GATE_PCT = 5

/**
 * 爬升/下降汇总（米）。
 */
export interface ElevationProfile {
  elevationGain?: number
  elevationLoss?: number
}

/**
 * 从记录海拔估算累计爬升/下降（无 session 设备值时的回退口径，GPX 主用）。
 *
 * 设备（码表/App）显示的爬升并非相邻点正增量裸累加——原始海拔（尤其取整后
 * 的气压/GPS 高度）在静止与缓坡上布满 ±1m 噪声，裸累加会大幅虚高（实测
 * Strava 导出 GPX：裸累加 2818m vs 设备 1825m）。本函数模拟设备级口径：
 *
 * 1. 滑动平均平滑（窗口 ≈30s 自适应采样间隔）；
 * 2. 滞回状态机：上升段从峰值回落 ≥ELEV_HYSTERESIS_M 才结算爬升，下降段
 *    从谷值反弹 ≥ELEV_HYSTERESIS_M 才结算下降；
 * 3. 坡度门限：相邻点坡度（海拔增量/水平距离）超过 ELEV_GRADE_GATE_PCT
 *    才延伸峰/谷；水平距离优先取累计距离差，缺失时用速度×时间兜底。
 *
 * 全部记录均无海拔时 gain/loss 为 undefined（规格 §25 缺失≠0）：行者等 App
 * 导出的 GPX 不含 <ele>，UI 应显示「—」而非伪造的 +0 m。
 *
 * @param records 标准化逐点记录（依赖海拔；水平距离/速度可选）
 */
export function buildElevationProfile(records: readonly ActivityRecord[]): ElevationProfile {
  const altIdx: number[] = []
  for (let i = 0; i < records.length; i++) {
    if (records[i].altitude !== undefined) {
      altIdx.push(i)
    }
  }
  if (altIdx.length === 0) {
    return {}
  }

  // 采样间隔自适应窗口：中位间隔 ≈1s 时窗宽 31 点（标定值），稀疏轨迹按比例
  // 缩窄；并收敛到序列长度内（短样本不做过头平滑），保持奇数窗
  let window = ELEV_SMOOTH_MAX_POINTS
  if (altIdx.length >= 2 && records[altIdx[1]].timestamp !== undefined) {
    const dts: number[] = []
    for (let k = 1; k < altIdx.length; k++) {
      const dt = records[altIdx[k]].timestamp - records[altIdx[k - 1]].timestamp
      if (dt > 0) {
        dts.push(dt)
      }
    }
    if (dts.length > 0) {
      dts.sort((a, b) => a - b)
      const median = dts[Math.floor(dts.length / 2)]
      window = Math.min(
        ELEV_SMOOTH_MAX_POINTS,
        Math.max(ELEV_SMOOTH_MIN_POINTS, Math.round(ELEV_SMOOTH_TARGET_SEC / median) | 1),
      )
    }
  }
  window = Math.min(window, altIdx.length)
  if (window % 2 === 0) {
    window -= 1
  }

  // 滑动平均平滑海拔（窗口为奇数，端点收缩）
  const alt = altIdx.map((i) => records[i].altitude as number)
  const half = (window - 1) / 2
  const smooth: number[] = new Array(alt.length)
  for (let i = 0; i < alt.length; i++) {
    const from = Math.max(0, i - half)
    const to = Math.min(alt.length - 1, i + half)
    let sum = 0
    for (let k = from; k <= to; k++) {
      sum += alt[k]
    }
    smooth[i] = sum / (to - from + 1)
  }

  // 水平距离差：优先累计距离字段，缺失用速度×时间兜底；两者皆缺失返回
  // undefined（坡度未知，按可通过门限处理，避免爬升被误归零）
  const gapMeters = (k: number): number | undefined => {
    const prev = records[altIdx[k - 1]]
    const curr = records[altIdx[k]]
    if (prev.distance !== undefined && curr.distance !== undefined) {
      return curr.distance - prev.distance
    }
    if (prev.speed !== undefined && curr.timestamp > prev.timestamp) {
      return prev.speed * (curr.timestamp - prev.timestamp)
    }
    return undefined
  }

  // 滞回状态机（up=处于上升段）：结算与坡度门限见常量注释
  let gain = 0
  let loss = 0
  let up = true
  let base = smooth[0] // 当前段起点海拔（上升段起点 / 下降段起点）
  let peak = smooth[0]
  let trough = smooth[0]
  for (let k = 1; k < smooth.length; k++) {
    const e = smooth[k]
    const dd = gapMeters(k)
    const de = e - smooth[k - 1]
    // 坡度：距离差 ≤0.5m（静止漂移级）按 0 防止漂移延伸峰谷；距离未知按
    // 增量方向视为可通过
    const grade =
      dd === undefined ? (de > 0 ? Number.POSITIVE_INFINITY : de < 0 ? Number.NEGATIVE_INFINITY : 0)
      : dd > 0.5 ? (de / dd) * 100
      : 0
    if (up) {
      if (grade >= ELEV_GRADE_GATE_PCT) {
        if (e > peak) {
          peak = e
        }
      } else if (e <= peak - ELEV_HYSTERESIS_M) {
        gain += peak - base
        up = false
        trough = e
        base = e
        peak = e
      }
    } else {
      if (grade <= -ELEV_GRADE_GATE_PCT) {
        if (e < trough) {
          trough = e
        }
      } else if (e >= trough + ELEV_HYSTERESIS_M) {
        loss += base - trough
        up = true
        base = e
        peak = e
      }
    }
  }
  // 尾段未回落的余量按段内净变化结算
  if (up) {
    gain += Math.max(0, peak - base)
  } else {
    loss += Math.max(0, base - trough)
  }

  return { elevationGain: gain, elevationLoss: loss }
}
