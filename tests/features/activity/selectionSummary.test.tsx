/**
 * 区间分析卡测试：指标渲染、单位换算、缺失占位与清除回调。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SelectionSummary from '@/features/activity/SelectionSummary'
import type { SelectionStats } from '@/features/activity/selectionStats'

/** 完整区间统计样本（原始单位） */
const FULL_STATS: SelectionStats = {
  distanceMeters: 5000,
  movingDurationSeconds: 1200,
  elapsedSeconds: 1500,
  elevationGainMeters: 120,
  elevationLossMeters: 30,
  avgSpeedMps: 8,
  avgHeartRate: 150.4,
  avgPower: 200.6,
  avgCadence: 89.5,
  avgGradePercent: 4.2,
  startDistanceMeters: 1000,
  endDistanceMeters: 6000,
  startAltitudeMeters: 200,
  endAltitudeMeters: 410,
  sampleCount: 500,
}

describe('SelectionSummary', () => {
  it('渲染标题、副文案与全部区间指标（原始单位换算为显示单位）', () => {
    render(<SelectionSummary stats={FULL_STATS} distanceUnit="km" onClear={() => {}} />)

    expect(screen.getByRole('region', { name: '区间分析' })).toBeInTheDocument()
    expect(screen.getByText('区间分析')).toBeInTheDocument()
    expect(screen.getByText('地图已高亮该段')).toBeInTheDocument()

    expect(screen.getByText('5.00 km')).toBeInTheDocument()
    expect(screen.getByText('00:20:00')).toBeInTheDocument()
    expect(screen.getByText('+120 m')).toBeInTheDocument()
    expect(screen.getByText('30 m')).toBeInTheDocument()
    expect(screen.getByText('4.2%')).toBeInTheDocument()
    expect(screen.getByText('28.8 km/h')).toBeInTheDocument()
    expect(screen.getByText('150 bpm')).toBeInTheDocument()
    expect(screen.getByText('201 W')).toBeInTheDocument()
    expect(screen.getByText('90 rpm')).toBeInTheDocument()
  })

  it('英里单位下距离与速度按 mi / mph 显示', () => {
    render(
      <SelectionSummary
        stats={{ ...FULL_STATS, distanceMeters: 1609.344, avgSpeedMps: 10 }}
        distanceUnit="mi"
        onClear={() => {}}
      />,
    )

    expect(screen.getByText('1.00 mi')).toBeInTheDocument()
    expect(screen.getByText('22.4 mph')).toBeInTheDocument()
  })

  it('缺失指标显示占位符 —（不伪造 0）', () => {
    render(
      <SelectionSummary
        stats={{ elapsedSeconds: 10, sampleCount: 2 }}
        distanceUnit="km"
        onClear={() => {}}
      />,
    )

    // 9 项指标全部缺失：距离/时长/爬升/下降/坡度/均速/心率/功率/踏频
    expect(screen.getAllByText('—')).toHaveLength(9)
  })

  it('点击清除按钮触发 onClear', () => {
    const onClear = vi.fn()
    render(<SelectionSummary stats={FULL_STATS} distanceUnit="km" onClear={onClear} />)

    fireEvent.click(screen.getByRole('button', { name: '清除区间选择' }))

    expect(onClear).toHaveBeenCalledTimes(1)
  })
})
