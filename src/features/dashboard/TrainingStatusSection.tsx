/**
 * 训练状态区块（规格 §39 P2）：Fitness（CTL）/ Fatigue（ATL）/ Form（TSB）
 * 当前值卡片 + 近 90 天负荷趋势图。
 *
 * 数据流：设置（FTP / 心率）→ 历史活动 NP 回填（幂等）→ 摘要聚合每日负荷 →
 * EWMA 递推 CTL/ATL。负荷功率优先、心率 TRIMP 兜底（`trainingLoad.buildDailyLoad`），
 * 不伪造（规格 §25/§26）：两种配置都缺失时给设置引导，有配置但骑车缺数据时给导入提示。
 */
import { useEffect, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart as RechartsLineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { selectEffectiveSource, useDataSourceStore } from '@/stores/dataSourceStore'
import { db } from '@/storage/db'
import { DexieActivityRepository } from '@/storage/repositories/activityRepository'
import { getEffectiveProfile } from '@/features/settings/effectiveProfile'
import { TRAINING_LINE_COLORS } from '@/theme/colors'
import { backfillNormalizedPower } from '@/features/analysis/backfillNormalizedPower'
import { buildTrainingStatus, type TrainingStatusPoint } from '@/features/analysis/trainingStatus'
import {
  buildDailyLoad,
  hasHeartRateLoadSource,
  hasPowerLoadSource,
} from '@/features/analysis/trainingLoad'
import { useImportStore } from '@/stores/importStore'
import { useActivityRepository } from '@/hooks/useActivityRepository'
import MetricHelp from '@/components/MetricHelp'
import ProfileSetupHint from '@/components/ProfileSetupHint'
import { listCyclingSummaries } from '@/features/activity/cyclingScope'
import '@/features/dashboard/TrainingStatusSection.css'

/** 本地库仓库（NP 回填是写操作，仅本地源执行） */
const localRepository = new DexieActivityRepository(db)

/** 趋势图高度（px） */
const CHART_HEIGHT = 240

/** 测试环境固定初始尺寸（jsdom 无布局测量，ResizeObserver 不可用） */
const INITIAL_DIMENSION = { width: 800, height: CHART_HEIGHT }

/** 轴刻度样式（复用全局 CSS 变量） */
const TICK_STYLE = { fill: 'var(--text-secondary)', fontSize: 12 }

/** Tooltip 内容样式（深色） */
const TOOLTIP_STYLE = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  color: 'var(--text)',
}

/** CTL/ATL/TSB 线条颜色（与训练区间色阶同色系，调色板见 theme/colors.ts） */
const LINE_COLORS = TRAINING_LINE_COLORS

/** 指标说明（UI-7）：怎么算 / 怎么理解 */
const METRIC_HELP_ITEMS = [
  {
    name: '体能（CTL）',
    description: '每日 TSS 的 42 天指数加权平均，反映长期训练积累，稳步上升说明有氧基础在增强。',
  },
  {
    name: '疲劳（ATL）',
    description: '每日 TSS 的 7 天指数加权平均，反映最近一周的训练负荷。',
  },
  {
    name: '状态（TSB）',
    description: '= CTL − ATL。正值代表休息充足、状态新鲜；负值代表近期负荷大、身体疲劳，适度负值属正常训练反应。',
  },
  {
    name: '训练压力分数（TSS）',
    description:
      '功率口径 = 时长（秒）× IF² × 100 ÷ 3600，以 IF=1 骑行 1 小时为 100 分；无功率数据时按心率 TRIMP 折算到同一 100 分口径。',
  },
  {
    name: '心率负荷（TRIMP）',
    description:
      '未设置 FTP 或骑行无功率数据时，用平均心率相对储备心率（最大心率 − 静息心率）的强度按 Banister TRIMP 估算，并缩放到「1 小时阈值心率 = 100」的 TSS 口径；功率数据存在时始终优先。',
  },
  {
    name: '标准化功率（NP）',
    description: '30 秒滑动平均的四次方均值再开四次方，反映体感强度而非简单平均。',
  },
  {
    name: '强度因子（IF）',
    description: '= NP ÷ FTP，即实际强度相对功能阈值功率的比值。',
  },
] as const

/** 加载状态机 */
type LoadState = 'loading' | 'noProfile' | 'noData' | 'ready' | 'error'

/**
 * 状态文案映射（ready 不显示文案；noProfile 走 ProfileSetupHint 引导）。
 *
 * noData 刻意区分于 noProfile：这里配置齐全但骑行本身缺功率/平均心率，
 * 提示应引导导入含对应数据的骑行，而不是去设置页。
 */
const STATE_MESSAGES: Record<Exclude<LoadState, 'ready' | 'noProfile'>, string> = {
  loading: '训练状态计算中…',
  noData: '暂无可用训练负荷数据：骑行缺少功率与平均心率，导入含功率计或心率数据的骑行后展示训练状态',
  error: '训练状态加载失败',
}

/** 负荷来源信息（就绪态展示：用了哪种口径、各计多少次、几次未计入） */
interface LoadSourceInfo {
  /** 是否配置了功率口径（有效 FTP） */
  hasPowerMethod: boolean

  /** 是否配置了心率口径（最大心率 + 静息心率） */
  hasHeartRateMethod: boolean

  /** 按功率计算的骑行次数 */
  powerRides: number

  /** 按心率估算的骑行次数 */
  heartRateRides: number

  /** 缺少功率/心率而未计入的骑行次数 */
  withoutLoad: number
}

/**
 * 生成负荷来源计数文案（只列出实际出现的来源，避免「0 次按功率计算」噪音）。
 *
 * @param info 负荷来源信息
 */
function formatLoadSource(info: LoadSourceInfo): string {
  const parts: string[] = []
  if (info.powerRides > 0) {
    parts.push(`${info.powerRides} 次按功率计算`)
  }
  if (info.heartRateRides > 0) {
    parts.push(`${info.heartRateRides} 次按心率估算`)
  }
  return `全部骑行负荷来源：${parts.join('，')}`
}

/**
 * 训练状态区块。
 */
function TrainingStatusSection() {
  const [state, setState] = useState<LoadState>('loading')
  const [points, setPoints] = useState<readonly TrainingStatusPoint[]>([])
  const [sourceInfo, setSourceInfo] = useState<LoadSourceInfo | null>(null)
  // 订阅导入结果：数据导入完成后自动刷新（规格 §8）
  const importSummary = useImportStore((s) => s.summary)
  // 当前数据源的活动仓库（源切换 → 实例变化 → 重新加载）
  const repository = useActivityRepository()
  // 数据源（NP 回填仅本地源执行）
  const source = useDataSourceStore(selectEffectiveSource)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        // 训练配置随源：作者模式用快照 profile（访客无配置也能看训练状态）
        const profile = await getEffectiveProfile(source)
        // 功率（FTP）与心率（最大 + 静息）任一口径可用即可计算负荷
        const hasPowerMethod = hasPowerLoadSource(profile)
        const hasHeartRateMethod = hasHeartRateLoadSource(profile)
        if (cancelled) {
          return
        }
        if (!hasPowerMethod && !hasHeartRateMethod) {
          setState('noProfile')
          return
        }
        // 历史活动 NP 回填（幂等，无待回填时秒过），随后基于摘要直接聚合；
        // 回填是写操作，仅本地源执行（快照摘要构建时已含 NP）。
        // 没有功率口径时回填不会被消费，跳过以省一次写事务。
        if (source === 'local' && hasPowerMethod) {
          await backfillNormalizedPower(localRepository)
        }
        const summaries = await listCyclingSummaries(repository)
        if (cancelled) {
          return
        }
        const result = buildDailyLoad(summaries, profile)
        const status = buildTrainingStatus(result.daily)
        if (status.length === 0) {
          setState('noData')
          return
        }
        setPoints(status)
        setSourceInfo({
          hasPowerMethod,
          hasHeartRateMethod,
          powerRides: result.powerRides,
          heartRateRides: result.heartRateRides,
          withoutLoad: result.withoutLoad,
        })
        setState('ready')
      } catch (err: unknown) {
        if (!cancelled) {
          setState('error')
        }
        console.error('Failed to load training status', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [importSummary, source, repository])

  return (
    <section className="training-status" aria-label="训练状态">
      <h2 className="training-status__title">训练状态</h2>
      {state !== 'ready' ? (
        state === 'noProfile' ? (
          <ProfileSetupHint field="trainingLoad" source={source} />
        ) : (
          <p className="training-status__message">{STATE_MESSAGES[state]}</p>
        )
      ) : (
        <>
          <StatusCards current={points[points.length - 1]} />
          <div className="training-status__plot" role="img" aria-label="训练负荷趋势图">
            <ResponsiveContainer
              width="100%"
              height={CHART_HEIGHT}
              initialDimension={INITIAL_DIMENSION}
            >
              <RechartsLineChart data={[...points]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(date: string) => date.slice(5)}
                  tick={TICK_STYLE}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--border)' }}
                  minTickGap={32}
                />
                <YAxis tick={TICK_STYLE} tickLine={false} axisLine={false} width={44} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value, name) => [
                    Math.round(Number(value)),
                    name === 'ctl' ? '体能' : name === 'atl' ? '疲劳' : '状态',
                  ]}
                  labelFormatter={(label) => `日期 ${label}`}
                />
                <Line
                  type="monotone"
                  dataKey="ctl"
                  stroke={LINE_COLORS.ctl}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="atl"
                  stroke={LINE_COLORS.atl}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="tsb"
                  stroke={LINE_COLORS.tsb}
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </RechartsLineChart>
            </ResponsiveContainer>
          </div>
          <div className="training-status__legend">
            <span style={{ color: LINE_COLORS.ctl }}>— 体能（CTL）</span>
            <span style={{ color: LINE_COLORS.atl }}>— 疲劳（ATL）</span>
            <span style={{ color: LINE_COLORS.tsb }}>— 状态（TSB）</span>
          </div>
          {sourceInfo !== null && (
            <div className="training-status__load-source">
              {!sourceInfo.hasPowerMethod && sourceInfo.hasHeartRateMethod && (
                <p className="training-status__message">
                  未设置 FTP，训练负荷按心率估算（TRIMP）
                </p>
              )}
              {/* 只有功率来源时不显示计数（噪音）；出现心率估算时才需要标注构成 */}
              {sourceInfo.heartRateRides > 0 && (
                <p className="training-status__message">{formatLoadSource(sourceInfo)}</p>
              )}
              {sourceInfo.withoutLoad > 0 && (
                <p className="training-status__message">
                  {`全部骑行中另有 ${sourceInfo.withoutLoad} 次因缺少功率/心率数据或对应配置未计入`}
                </p>
              )}
            </div>
          )}
          <MetricHelp items={METRIC_HELP_ITEMS} />
        </>
      )}
    </section>
  )
}

/**
 * 当前值卡片：体能 / 疲劳 / 状态（TSB 带正负号着色）。
 *
 * @param current 最新一天的训练状态点
 */
function StatusCards({ current }: { current: TrainingStatusPoint }) {
  const cards = [
    { label: '体能（CTL）', value: String(Math.round(current.ctl)), className: '' },
    { label: '疲劳（ATL）', value: String(Math.round(current.atl)), className: '' },
    {
      label: '状态（TSB）',
      value: `${current.tsb >= 0 ? '+' : ''}${Math.round(current.tsb)}`,
      className:
        current.tsb >= 0
          ? 'training-status__value--positive'
          : 'training-status__value--negative',
    },
  ]
  return (
    <div className="training-status__cards">
      {cards.map((card) => (
        <div key={card.label} className="training-status__card">
          <span className={`training-status__value ${card.className}`}>{card.value}</span>
          <span className="training-status__label">{card.label}</span>
        </div>
      ))}
    </div>
  )
}

export default TrainingStatusSection
