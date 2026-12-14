/**
 * 训练负荷测试（功率 TSS 优先、心率 TRIMP 兜底）。
 *
 * 覆盖：功率基准（IF=1 1 小时 = 100）、功率优先于心率、TRIMP 已知值、
 * 配置/数据缺失、边界值、按日累加与三种来源计数。
 */
import { describe, expect, it } from 'vitest'
import {
  buildDailyLoad,
  buildRideLoad,
  type LoadActivity,
  type LoadProfile,
} from '@/features/analysis/trainingLoad'

/** 测试 FTP（W） */
const FTP = 200

/** 完整心率配置：最大 200、静息 50（储备心率 150） */
const HEART_RATE_PROFILE: LoadProfile = {
  maxHeartRate: 200,
  restingHeartRate: 50,
}

/**
 * 生成活动输入。
 *
 * @param startTime 开始时间（ISO 8601，无时区后缀 = 本地时间）
 * @param duration 时长（秒）
 * @param overrides 覆盖字段
 */
function makeActivity(
  startTime: string,
  duration: number,
  overrides: Partial<LoadActivity> = {},
): LoadActivity {
  return { startTime, duration, ...overrides }
}

describe('buildRideLoad 功率口径', () => {
  it('IF=1 骑行 1 小时 TSS = 100（基准）', () => {
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, { normalizedPower: FTP }),
      { ftp: FTP },
    )
    expect(ride).toEqual({ load: 100, source: 'power' })
  })

  it('功率优先于心率：同时有 NP 与平均心率时按功率计算', () => {
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, {
        normalizedPower: 200,
        avgHeartRate: 150,
      }),
      { ftp: 200, ...HEART_RATE_PROFILE },
    )
    // 功率口径 100；若误走心率口径（平均 150）约为 52.39
    expect(ride).toEqual({ load: 100, source: 'power' })
  })

  it('NP 为 0 时回退心率口径', () => {
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, {
        normalizedPower: 0,
        avgHeartRate: 180,
      }),
      { ftp: FTP, ...HEART_RATE_PROFILE },
    )
    expect(ride?.source).toBe('heart-rate')
    expect(ride?.load).toBeCloseTo(100, 6)
  })
})

describe('buildRideLoad 心率口径', () => {
  it('1 小时阈值心率（90% 最大心率）负荷 = 100（定标口径）', () => {
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 180 }),
      HEART_RATE_PROFILE,
    )
    // 阈值储备 = (0.9 × 200 − 50) / 150 = 13/15，TRIMP 与阈值 TRIMP 相同，缩放后恰为 100
    expect(ride?.source).toBe('heart-rate')
    expect(ride?.load).toBeCloseTo(100, 6)
  })

  it('Banister TRIMP 已知值（平均心率 150，1 小时）', () => {
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 150 }),
      HEART_RATE_PROFILE,
    )
    // 推导：
    // reserve = (150 − 50) / (200 − 50) = 2/3
    // trimp = 60 × (2/3) × 0.64 × e^(1.92 × 2/3) ≈ 92.07398
    // 阈值 reserve = (180 − 50) / 150 = 13/15
    // 阈值 trimp = 60 × (13/15) × 0.64 × e^(1.92 × 13/15) ≈ 175.73139
    // load = 100 × 92.07398 / 175.73139 ≈ 52.39473
    expect(ride?.source).toBe('heart-rate')
    expect(ride?.load).toBeCloseTo(52.39473, 4)
  })

  it('平均心率低于静息心率时按 0 强度计算（不产生负负荷）', () => {
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 40 }),
      HEART_RATE_PROFILE,
    )
    expect(ride).toEqual({ load: 0, source: 'heart-rate' })
  })

  it('缺少静息心率 / 最大心率 / 平均心率时返回 undefined', () => {
    const activity = makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 150 })

    expect(buildRideLoad(activity, { maxHeartRate: 200 })).toBeUndefined()
    expect(buildRideLoad(activity, { restingHeartRate: 50 })).toBeUndefined()
    expect(
      buildRideLoad(makeActivity('2026-08-10T08:00:00', 3600), HEART_RATE_PROFILE),
    ).toBeUndefined()
  })

  it('最大心率不大于静息心率时返回 undefined', () => {
    const activity = makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 140 })

    expect(
      buildRideLoad(activity, { maxHeartRate: 150, restingHeartRate: 150 }),
    ).toBeUndefined()
    expect(
      buildRideLoad(activity, { maxHeartRate: 140, restingHeartRate: 150 }),
    ).toBeUndefined()
  })

  it('阈值心率不高于静息心率（配置异常）时返回 undefined', () => {
    // 0.9 × 100 − 95 < 0：无法用「1 小时阈值心率 = 100」定标
    const ride = buildRideLoad(
      makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 98 }),
      { maxHeartRate: 100, restingHeartRate: 95 },
    )
    expect(ride).toBeUndefined()
  })

  it('心率值非有限数时视为缺失', () => {
    const activity = makeActivity('2026-08-10T08:00:00', 3600, {
      avgHeartRate: Number.POSITIVE_INFINITY,
    })
    expect(buildRideLoad(activity, HEART_RATE_PROFILE)).toBeUndefined()
    expect(
      buildRideLoad(
        makeActivity('2026-08-10T08:00:00', 3600, { avgHeartRate: 150 }),
        { maxHeartRate: Number.NaN, restingHeartRate: 50 },
      ),
    ).toBeUndefined()
  })
})

describe('buildRideLoad 通用边界', () => {
  it('duration = 0 时返回 undefined（即使有功率与心率）', () => {
    const activity = makeActivity('2026-08-10T08:00:00', 0, {
      normalizedPower: 200,
      avgHeartRate: 150,
    })
    expect(buildRideLoad(activity, { ftp: FTP, ...HEART_RATE_PROFILE })).toBeUndefined()
  })

  it('无任何可用配置时返回 undefined', () => {
    const activity = makeActivity('2026-08-10T08:00:00', 3600, {
      normalizedPower: 200,
      avgHeartRate: 150,
    })
    expect(buildRideLoad(activity, {})).toBeUndefined()
  })
})

describe('buildDailyLoad', () => {
  it('同一自然日多次骑行按本地日期键累加', () => {
    const result = buildDailyLoad(
      [
        makeActivity('2026-08-10T08:00:00', 3600, { normalizedPower: 200 }),
        makeActivity('2026-08-10T18:00:00', 3600, { avgHeartRate: 180 }),
      ],
      { ftp: FTP, ...HEART_RATE_PROFILE },
    )

    // 功率 100 + 心率阈值 100
    expect(result.daily.get('2026-08-10')).toBeCloseTo(200, 6)
    expect(result.powerRides).toBe(1)
    expect(result.heartRateRides).toBe(1)
    expect(result.withoutLoad).toBe(0)
  })

  it('三种来源计数：功率、心率、未计入', () => {
    const result = buildDailyLoad(
      [
        makeActivity('2026-08-10T08:00:00', 3600, { normalizedPower: 200 }),
        makeActivity('2026-08-11T08:00:00', 3600, { avgHeartRate: 180 }),
        makeActivity('2026-08-12T08:00:00', 3600),
      ],
      { ftp: FTP, ...HEART_RATE_PROFILE },
    )

    expect(result.daily.size).toBe(2)
    expect(result.powerRides).toBe(1)
    expect(result.heartRateRides).toBe(1)
    expect(result.withoutLoad).toBe(1)
  })

  it('同一骑行同时有功率与心率只计一次（功率优先）', () => {
    const result = buildDailyLoad(
      [
        makeActivity('2026-08-10T08:00:00', 3600, {
          normalizedPower: 200,
          avgHeartRate: 180,
        }),
      ],
      { ftp: FTP, ...HEART_RATE_PROFILE },
    )

    expect(result.daily.get('2026-08-10')).toBeCloseTo(100, 6)
    expect(result.powerRides).toBe(1)
    expect(result.heartRateRides).toBe(0)
    expect(result.withoutLoad).toBe(0)
  })

  it('无配置时不伪造负荷（全部计入未参与）', () => {
    const result = buildDailyLoad(
      [
        makeActivity('2026-08-10T08:00:00', 3600, {
          normalizedPower: 200,
          avgHeartRate: 150,
        }),
      ],
      {},
    )

    expect(result.daily.size).toBe(0)
    expect(result.powerRides).toBe(0)
    expect(result.heartRateRides).toBe(0)
    expect(result.withoutLoad).toBe(1)
  })
})
