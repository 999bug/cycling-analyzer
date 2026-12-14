/**
 * 仪表盘页面（规格 §13）。
 *
 * 展示本周/本月/总计四项指标（骑行次数、骑行距离、骑行时间、累计爬升）
 * 与 30/90/365 天距离趋势图，底部为训练状态区块（CTL/ATL/TSB，规格 §39）。
 * 数据来自活动仓库 listAllSummaries，
 * 由 buildDashboardData 纯函数聚合，空数据时展示导入引导文案。
 */
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { buildDashboardData, type DashboardData } from '@/features/dashboard/statistics'
import StatCards from '@/features/dashboard/StatCards'
import RecentRidesSection from '@/features/dashboard/RecentRidesSection'
import { DeferredMount } from '@/components/DeferredMount'
import { SectionBoundary } from '@/components/SectionBoundary'
import { useImportStore } from '@/stores/importStore'
import { useUnits } from '@/hooks/useUnits'
import { useActivityRepository } from '@/hooks/useActivityRepository'
import { listCyclingSummaries } from '@/features/activity/cyclingScope'
import '@/pages/DashboardPage.css'

// 图表组件按需加载：两者都依赖 Recharts（约 123KB gzip），且都在首屏折叠线下。
// DeferredMount 只延迟挂载、不延迟模块下载，故必须同时用 lazy 把下载推迟到
// 进入视口；否则入口 chunk 仍会静态引入 Recharts，首屏白白多等一轮网络。
const TrendChart = lazy(() => import('@/features/dashboard/TrendChart'))
const TrainingStatusSection = lazy(
  () => import('@/features/dashboard/TrainingStatusSection'),
)

/**
 * 懒加载图表 chunk 下载期间的占位。
 *
 * 高度与 DeferredMount 占位一致，避免 chunk 到达后页面跳动。
 */
function ChartLoadingPlaceholder({
  minHeight,
  label,
}: {
  minHeight: number
  label: string
}) {
  return <div className="deferred-mount" style={{ minHeight }} aria-label={label} />
}

/**
 * 仪表盘页面。
 */
function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState(false)
  // 订阅导入结果：数据导入完成后自动刷新统计（规格 §8）
  const importSummary = useImportStore((s) => s.summary)
  // 当前数据源的活动仓库（源切换 → 实例变化 → 重新加载）
  const repository = useActivityRepository()
  // 距离显示单位（规格 §27）
  const { distance: distanceUnit } = useUnits()

  const reload = useCallback(() => {
    let cancelled = false
    listCyclingSummaries(repository)
      .then((summaries) => {
        if (!cancelled) {
          setData(buildDashboardData(summaries))
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(true)
        }
        console.error('Failed to load dashboard statistics', err)
      })
    return () => {
      cancelled = true
    }
  }, [repository])

  useEffect(() => {
    const cancel = reload()
    return cancel
  }, [reload, importSummary])

  if (error) {
    return (
      <>
        <h1>仪表盘</h1>
        <p className="dashboard__message">统计加载失败，请稍后重试。</p>
      </>
    )
  }

  if (!data) {
    return (
      <>
        <h1>仪表盘</h1>
        <p className="dashboard__message">统计加载中…</p>
      </>
    )
  }

  if (!data.hasData) {
    return (
      <>
        <h1>仪表盘</h1>
        <p className="dashboard__message">
          欢迎使用！点击左侧「同步骑行数据」导入你的 FIT 骑行文件。
        </p>
        <p className="dashboard__privacy-hint">
          文件在本浏览器内解析与存储，不上传任何服务器。
        </p>
      </>
    )
  }

  return (
    <>
      <h1>仪表盘</h1>
      <div className="dashboard__stats">
        <StatCards title="本周" summary={data.week} distanceUnit={distanceUnit} />
        <StatCards title="本月" summary={data.month} distanceUnit={distanceUnit} />
        <StatCards title="总计" summary={data.total} distanceUnit={distanceUnit} />
      </div>
      {/* 趋势图与训练状态在首屏折叠线下：视口外不挂载，降低首屏渲染开销。
          图表 chunk 走运行时缓存（未预缓存），离线且从未看过图表时动态 import
          会失败；SectionBoundary 把它限制在该区块内，不牵连同页其他内容。 */}
      <SectionBoundary
        scope="dashboard:trend-chart"
        title="距离趋势图加载失败"
        description="图表资源未能加载，联网后刷新页面即可恢复。"
      >
        <DeferredMount minHeight={340} placeholderLabel="距离趋势图">
          <Suspense fallback={<ChartLoadingPlaceholder minHeight={340} label="距离趋势图" />}>
            <TrendChart trends={data.trends} distanceUnit={distanceUnit} />
          </Suspense>
        </DeferredMount>
      </SectionBoundary>
      <SectionBoundary
        scope="dashboard:training-status"
        title="训练状态加载失败"
        description="图表资源未能加载，联网后刷新页面即可恢复。"
      >
        <DeferredMount minHeight={360} placeholderLabel="训练状态">
          <Suspense fallback={<ChartLoadingPlaceholder minHeight={360} label="训练状态" />}>
            <TrainingStatusSection />
          </Suspense>
        </DeferredMount>
      </SectionBoundary>
      <RecentRidesSection rides={data.recentActivities} distanceUnit={distanceUnit} />
    </>
  )
}

export default DashboardPage
