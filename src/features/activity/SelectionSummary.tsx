/**
 * 区间分析卡（详情页拖选区间后展示）。
 *
 * 只负责展示 `buildSelectionStats` 的原始单位结果：距离/速度按用户单位偏好
 * 换算，时长格式与详情页指标卡一致；缺失字段显示 '—'（规格 §25，不伪造 0）。
 */
import type { DistanceUnit } from '@/features/settings/settings'
import { formatDistanceByUnit, formatSpeedByUnit } from '@/features/settings/settings'
import { formatDuration, formatElevation } from '@/utils/format'
import type { SelectionStats } from '@/features/activity/selectionStats'
import '@/features/activity/selectionSummary.css'

/**
 * 区间分析卡 props。
 */
export interface SelectionSummaryProps {
  /** 区间统计（原始单位，缺失为 undefined） */
  stats: SelectionStats

  /** 距离显示单位（km / mi，速度单位随动） */
  distanceUnit: DistanceUnit

  /** 清除选区回调（父级控制 selection 状态） */
  onClear: () => void
}

/**
 * 区间下降展示：无符号整数米（方向已由「下降」标签表达）。
 *
 * @param meters 下降（米，可能缺失）
 * @returns 如 '35 m' / '—'
 */
function formatLossMeters(meters: number | undefined): string {
  return meters === undefined ? '—' : `${Math.round(meters)} m`
}

/**
 * 平均坡度展示（1 位小数百分比）。
 *
 * @param percent 坡度（%，可能缺失）
 * @returns 如 '3.2%' / '—'
 */
function formatGrade(percent: number | undefined): string {
  return percent === undefined ? '—' : `${percent.toFixed(1)}%`
}

/**
 * 整数数值 + 单位展示（缺失返回占位符）。
 *
 * @param value 数值（可能缺失）
 * @param unit 单位
 * @returns 如 '150 bpm' / '—'
 */
function formatRounded(value: number | undefined, unit: string): string {
  return value === undefined ? '—' : `${Math.round(value)} ${unit}`
}

/**
 * 区间分析卡。
 *
 * @param props 组件参数
 */
function SelectionSummary({ stats, distanceUnit, onClear }: SelectionSummaryProps) {
  const items: ReadonlyArray<{ label: string; value: string }> = [
    { label: '距离', value: formatDistanceByUnit(stats.distanceMeters, distanceUnit) },
    { label: '运动时长', value: formatDuration(stats.movingDurationSeconds) },
    { label: '爬升', value: formatElevation(stats.elevationGainMeters) },
    { label: '下降', value: formatLossMeters(stats.elevationLossMeters) },
    { label: '平均坡度', value: formatGrade(stats.avgGradePercent) },
    { label: '均速', value: formatSpeedByUnit(stats.avgSpeedMps, distanceUnit) },
    { label: '平均心率', value: formatRounded(stats.avgHeartRate, 'bpm') },
    { label: '平均功率', value: formatRounded(stats.avgPower, 'W') },
    { label: '平均踏频', value: formatRounded(stats.avgCadence, 'rpm') },
  ]

  return (
    <section className="selection-summary" aria-label="区间分析">
      <header className="selection-summary__header">
        <div>
          <h3 className="selection-summary__title">区间分析</h3>
          <p className="selection-summary__hint">地图已高亮该段</p>
        </div>
        <button
          type="button"
          className="selection-summary__clear"
          aria-label="清除区间选择"
          onClick={onClear}
        >
          清除
        </button>
      </header>
      <dl className="selection-summary__grid">
        {items.map((item) => (
          <div className="selection-summary__item" key={item.label}>
            <dt className="selection-summary__label">{item.label}</dt>
            <dd className="selection-summary__value">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default SelectionSummary
