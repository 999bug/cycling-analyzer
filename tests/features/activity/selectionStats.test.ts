/**
 * 区间统计测试（纯函数）：距离两种口径、运动时长、爬升/下降、均值与缺失字段。
 *
 * 所有断言使用领域模型原始单位（米/秒/m/s/bpm/W/rpm），显示换算由组件层负责。
 */
import { describe, expect, it } from 'vitest'
import { calculateSummary } from '@/fit/calculator/calculator'
import { haversineMeters } from '@/charts/timeline'
import { buildSelectionStats } from '@/features/activity/selectionStats'
import type { ActivityRecord } from '@/types/activity'

/**
 * 构造逐点记录（未提供的可选字段保持 undefined，模拟缺失）。
 *
 * @param overrides 覆盖字段（必须含 timestamp）
 * @returns 逐点记录
 */
function makeRecord(overrides: Partial<ActivityRecord> & { timestamp: number }): ActivityRecord {
  return { ...overrides }
}

/** 五点完整样本：每 10 秒 100m，海拔/心率/功率/踏频齐全 */
function makeFullRecords(): ActivityRecord[] {
  return [0, 1, 2, 3, 4].map((index) =>
    makeRecord({
      timestamp: index * 10,
      distance: index * 100,
      altitude: 100 + index * 10,
      heartRate: 100 + index * 20,
      power: 100 + index * 50,
      cadence: 70 + index * 10,
      latitude: 31.2 + index * 0.001,
      longitude: 121.5,
    }),
  )
}

describe('buildSelectionStats 距离口径', () => {
  it('优先用区间首末累计 distance 之差（闭区间含端点）', () => {
    const stats = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 10,
      endTimestamp: 30,
    })

    expect(stats).toBeDefined()
    expect(stats!.distanceMeters).toBe(200)
    expect(stats!.sampleCount).toBe(3)
    expect(stats!.startDistanceMeters).toBe(100)
    expect(stats!.endDistanceMeters).toBe(300)
  })

  it('无累计距离时用 haversine 求和，并计入选区起点前的边界位移', () => {
    // 每 10 秒向北约 0.001°（≈111m），无 distance 字段
    const records = [0, 1, 2, 3].map((index) =>
      makeRecord({
        timestamp: index * 10,
        latitude: 31.2 + index * 0.001,
        longitude: 121.5,
      }),
    )

    const stats = buildSelectionStats(records, { startTimestamp: 15, endTimestamp: 35 })

    // 区间内为 t=20/30 两点；另计入 t=10 → t=20 的边界位移
    const expected =
      haversineMeters(31.201, 121.5, 31.202, 121.5) +
      haversineMeters(31.202, 121.5, 31.203, 121.5)
    expect(stats).toBeDefined()
    expect(stats!.distanceMeters).toBeCloseTo(expected, 5)
    expect(stats!.sampleCount).toBe(2)
  })

  it('无累计距离且无坐标时距离为 undefined（缺失 ≠ 0）', () => {
    const records = [
      makeRecord({ timestamp: 0, heartRate: 120 }),
      makeRecord({ timestamp: 10, heartRate: 140 }),
    ]

    const stats = buildSelectionStats(records, { startTimestamp: 0, endTimestamp: 10 })

    expect(stats).toBeDefined()
    expect(stats!.distanceMeters).toBeUndefined()
    expect(stats!.avgSpeedMps).toBeUndefined()
    expect(stats!.avgGradePercent).toBeUndefined()
  })
})

describe('buildSelectionStats 运动时长与均速', () => {
  it('运动时长按 movingDurationOf 剔除静止段，均速用运动时长作分母', () => {
    // 0→100→100→200：中间一段完全静止（不计运动时间）
    const records = [
      makeRecord({ timestamp: 0, distance: 0 }),
      makeRecord({ timestamp: 10, distance: 100 }),
      makeRecord({ timestamp: 20, distance: 100 }),
      makeRecord({ timestamp: 30, distance: 200 }),
    ]

    const stats = buildSelectionStats(records, { startTimestamp: 0, endTimestamp: 30 })

    expect(stats!.elapsedSeconds).toBe(30)
    expect(stats!.movingDurationSeconds).toBe(20)
    expect(stats!.distanceMeters).toBe(200)
    expect(stats!.avgSpeedMps).toBe(10)
  })

  it('运动时长为 0 时回退区间时长（与活动汇总兜底同口径）', () => {
    const records = [0, 1, 2, 3].map((index) =>
      makeRecord({ timestamp: index * 10, distance: 0 }),
    )

    const stats = buildSelectionStats(records, { startTimestamp: 0, endTimestamp: 30 })

    expect(stats!.movingDurationSeconds).toBe(30)
    expect(stats!.distanceMeters).toBe(0)
    // 距离为 0 无法得到有意义的均速
    expect(stats!.avgSpeedMps).toBeUndefined()
  })

  it('elapsedSeconds 为选区几何时长（与采样间隔无关）', () => {
    const stats = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 12,
      endTimestamp: 37,
    })

    expect(stats!.elapsedSeconds).toBe(25)
  })
})

describe('buildSelectionStats 爬升/下降与坡度', () => {
  it('爬升/下降与活动总爬升同口径（同一算法模块）', () => {
    // 10s/10m 的纯上坡：平滑窗 3 点，区间首末各收缩半窗
    const records = [0, 1, 2, 3, 4, 5].map((index) =>
      makeRecord({
        timestamp: index * 10,
        distance: index * 10,
        altitude: 100 + index * 6,
      }),
    )
    const range = { startTimestamp: 0, endTimestamp: 50 }

    const stats = buildSelectionStats(records, range)
    const summary = calculateSummary(records)

    expect(stats!.elevationGainMeters).toBeCloseTo(24, 5)
    expect(stats!.elevationLossMeters).toBe(0)
    expect(stats!.elevationGainMeters).toBeCloseTo(summary.elevationGain!, 5)
    expect(stats!.elevationLossMeters).toBeCloseTo(summary.elevationLoss!, 5)
  })

  it('平均坡度用首末海拔差 ÷ 区间距离', () => {
    const stats = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 10,
      endTimestamp: 30,
    })

    // (130 − 110) / 200 × 100 = 10%
    expect(stats!.avgGradePercent).toBeCloseTo(10, 5)
    expect(stats!.startAltitudeMeters).toBe(110)
    expect(stats!.endAltitudeMeters).toBe(130)
  })

  it('全部记录无海拔时爬升/下降/坡度均为 undefined', () => {
    const records = [
      makeRecord({ timestamp: 0, distance: 0 }),
      makeRecord({ timestamp: 10, distance: 100 }),
    ]

    const stats = buildSelectionStats(records, { startTimestamp: 0, endTimestamp: 10 })

    expect(stats!.elevationGainMeters).toBeUndefined()
    expect(stats!.elevationLossMeters).toBeUndefined()
    expect(stats!.avgGradePercent).toBeUndefined()
  })
})

describe('buildSelectionStats 有值样本均值', () => {
  it('心率/功率/踏频只对有值样本求算术平均', () => {
    const records = [
      makeRecord({ timestamp: 0, distance: 0, heartRate: 120, power: 200, cadence: 80 }),
      makeRecord({ timestamp: 10, distance: 100, power: 300 }), // 心率/踏频缺失
      makeRecord({ timestamp: 20, distance: 200, heartRate: 160, cadence: 100 }), // 功率缺失
    ]

    const stats = buildSelectionStats(records, { startTimestamp: 0, endTimestamp: 20 })

    expect(stats!.avgHeartRate).toBe(140)
    expect(stats!.avgPower).toBe(250)
    expect(stats!.avgCadence).toBe(90)
  })

  it('全部样本缺失时为 undefined 而非 0', () => {
    const stats = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 10,
      endTimestamp: 30,
    })
    expect(stats!.avgHeartRate).toBe(140)
    expect(stats!.avgPower).toBe(200)
    expect(stats!.avgCadence).toBe(90)

    const plain = buildSelectionStats(
      [
        makeRecord({ timestamp: 0, distance: 0 }),
        makeRecord({ timestamp: 10, distance: 100 }),
      ],
      { startTimestamp: 0, endTimestamp: 10 },
    )
    expect(plain!.avgHeartRate).toBeUndefined()
    expect(plain!.avgPower).toBeUndefined()
    expect(plain!.avgCadence).toBeUndefined()
  })
})

describe('buildSelectionStats 边界与无效输入', () => {
  it('端点恰好命中时包含端点记录', () => {
    const stats = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 10,
      endTimestamp: 20,
    })

    expect(stats!.sampleCount).toBe(2)
    expect(stats!.distanceMeters).toBe(100)
    expect(stats!.startDistanceMeters).toBe(100)
    expect(stats!.endDistanceMeters).toBe(200)
  })

  it('倒序区间按升序归一化，结果与正序一致', () => {
    const forward = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 10,
      endTimestamp: 30,
    })
    const reversed = buildSelectionStats(makeFullRecords(), {
      startTimestamp: 30,
      endTimestamp: 10,
    })

    expect(reversed).toEqual(forward)
  })

  it('输入记录乱序时按 timestamp 排序后再取区间', () => {
    const records = [...makeFullRecords()].reverse()

    const stats = buildSelectionStats(records, { startTimestamp: 10, endTimestamp: 30 })

    expect(stats!.distanceMeters).toBe(200)
    expect(stats!.sampleCount).toBe(3)
  })

  it('零宽区间、非有限时间戳与区间内样本不足 2 条时返回 undefined', () => {
    const records = makeFullRecords()

    expect(buildSelectionStats(records, { startTimestamp: 10, endTimestamp: 10 })).toBeUndefined()
    expect(buildSelectionStats(records, { startTimestamp: Number.NaN, endTimestamp: 10 })).toBeUndefined()
    expect(
      buildSelectionStats(records, { startTimestamp: 0, endTimestamp: Number.POSITIVE_INFINITY }),
    ).toBeUndefined()
    // 区间只覆盖 t=20 一个点
    expect(buildSelectionStats(records, { startTimestamp: 15, endTimestamp: 25 })).toBeUndefined()
    // 区间完全落在数据之外
    expect(buildSelectionStats(records, { startTimestamp: 100, endTimestamp: 200 })).toBeUndefined()
    // 空记录
    expect(buildSelectionStats([], { startTimestamp: 0, endTimestamp: 10 })).toBeUndefined()
  })
})
