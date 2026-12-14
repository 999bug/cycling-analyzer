import { useCallback, useEffect, useRef, useState } from 'react'
import type { FocusEvent } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import ImportPanel from '@/features/import/ImportPanel'
import DataSourceSwitcher from '@/components/DataSourceSwitcher'
import AuthorBanner from '@/components/AuthorBanner'
import AuthorHiddenNotice from '@/components/AuthorHiddenNotice'
import InstallBanner from '@/components/InstallBanner'
import UpdateBanner from '@/components/UpdateBanner'
import MigrationBanner from '@/components/MigrationBanner'
import FeedbackButton from '@/components/FeedbackButton'
import UpdateGuide from '@/features/changelog/UpdateGuide'
import {
  currentChangelogEntry,
  isUpdateGuideUnseen,
  markUpdateGuideSeen,
} from '@/features/changelog/updateGuideState'
import { RouteBoundary } from '@/components/SectionBoundary'
import { switchSidebarMode } from '@/features/settings/sidebar'
import { NAV_ITEMS, TAB_ITEMS } from '@/layouts/navItems'
import { useUiStore } from '@/stores/uiStore'
import type { SidebarMode } from '@/features/settings/settings'
import '@/layouts/AppLayout.css'

/** TabBar 页签图标（线性风格统一描边，颜色跟随 currentColor） */
function TabIcon({ name }: { name: string }) {
  const commonProps = {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (name) {
    case '/':
      return (
        <svg {...commonProps}>
          <path d="M12 4a8 8 0 0 1 8 8h-3.5" />
          <path d="M12 4a8 8 0 0 0-8 8h3.5" />
          <path d="M12 12l4-3" />
        </svg>
      )
    case '/activities':
      return (
        <svg {...commonProps}>
          <path d="M5 6h14M5 12h14M5 18h9" />
        </svg>
      )
    case '/statistics':
      return (
        <svg {...commonProps}>
          <path d="M6 20V10M12 20V4M18 20v-7" />
        </svg>
      )
    default:
      return (
        <svg {...commonProps}>
          <path d="M5 19c3-1 2-5 5-6s5 1 7-2" />
          <circle cx="5" cy="19" r="1.6" />
          <circle cx="18" cy="10" r="1.6" />
        </svg>
      )
  }
}

/** 自动收回：鼠标移出侧边栏后的收起延迟（毫秒），缓冲贴边划过与移向内容区的手抖 */
const SIDEBAR_COLLAPSE_DELAY_MS = 300

/**
 * 应用布局：桌面端左侧固定侧边栏 + 右侧主内容区；
 * 移动端（≤768px）侧边栏改为可滑出的抽屉：顶栏汉堡按钮开合 + 半透明遮罩，
 * 默认收起不占空间，图标/导入/导航全部收进抽屉。
 * 热力图/路线图在移动端同样展示（v2.27.0 起恢复：两页均有窄屏适配，
 * 详情页地图已验证小屏可用，首次进入慢的问题已由扫描缓存持久化解决）。
 * 含「跳转到主内容」skip link（a11y：键盘用户免逐项目录导航）。
 *
 * 桌面端侧边栏行为可配置（设置页「外观」或侧边栏顶部图钉按钮切换）：
 * - 固定（默认）：常驻 220px
 * - 自动收回：鼠标移入滑出展开，移出 300ms 后收起；收起态左上角（原 logo 位）
 *   显示展开按钮，点击即可滑出，品牌 logo 随侧栏一起隐藏。键盘焦点进入侧栏时保持展开，
 *   Escape 立即收起；收起时内层容器加 inert，避免焦点落进不可见区域。
 */
function AppLayout() {
  // 抽屉开合状态（仅移动端生效：导航项点击/Escape/点击遮罩时关闭）
  const [drawerOpen, setDrawerOpen] = useState(false)

  // 「本次更新」引导：当前版本尚未确认时首次进入自动弹出，关闭后写入已读版本。
  // 版本记忆只存 localStorage（界面状态，不进用户数据备份）；存储失败静默降级。
  const [updateGuide, setUpdateGuide] = useState(() => {
    const unseen = isUpdateGuideUnseen()
    return { open: unseen, unseen }
  })

  // 侧边栏行为（持久化在 settings 表，运行时镜像在 uiStore）
  const sidebarMode = useUiStore((state) => state.sidebarMode)
  const sidebarHydrated = useUiStore((state) => state.sidebarHydrated)

  // 自动收回模式下是否临时展开（鼠标或焦点位于侧栏内时为 true）
  const [sidebarRevealed, setSidebarRevealed] = useState(false)

  // 收起定时器（鼠标移出后的缓冲期；重复触及时重置）
  const collapseTimerRef = useRef<number | null>(null)

  const autoHide = sidebarMode === 'auto'
  const sidebarCollapsed = autoHide && !sidebarRevealed

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current)
      collapseTimerRef.current = null
    }
  }, [])

  /** 展开侧边栏（鼠标移入 / 键盘聚焦 / 点击抓条） */
  const revealSidebar = useCallback(() => {
    clearCollapseTimer()
    setSidebarRevealed(true)
  }, [clearCollapseTimer])

  /** 计划收起（延迟执行；期间鼠标移回则取消） */
  const scheduleSidebarCollapse = useCallback(() => {
    clearCollapseTimer()
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null
      setSidebarRevealed(false)
    }, SIDEBAR_COLLAPSE_DELAY_MS)
  }, [clearCollapseTimer])

  // 卸载时清理未触发的定时器
  useEffect(() => clearCollapseTimer, [clearCollapseTimer])

  // Escape 关闭抽屉 / 立即收起侧边栏（a11y：键盘可退出展开的导航）
  useEffect(() => {
    if (!drawerOpen && !autoHide) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false)
        setSidebarRevealed(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [drawerOpen, autoHide])

  const closeDrawer = () => setDrawerOpen(false)

  /** 焦点仍在侧栏内时保持展开，焦点移出后按延迟收起 */
  const handleSidebarBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null
    if (next !== null && event.currentTarget.contains(next)) {
      return
    }
    scheduleSidebarCollapse()
  }

  /** 关闭更新引导并记住当前版本（下次更新前不再自动弹出） */
  const closeUpdateGuide = useCallback(() => {
    markUpdateGuideSeen()
    setUpdateGuide({ open: false, unseen: false })
  }, [])

  /** 手动打开更新引导（侧边栏版本号入口） */
  const openUpdateGuide = useCallback(() => {
    setUpdateGuide((current) => ({ ...current, open: true }))
  }, [])

  /** 切换侧边栏行为（图钉按钮；与设置页下拉共用同一条持久化路径） */
  const handleToggleSidebarMode = () => {
    const next: SidebarMode = sidebarMode === 'fixed' ? 'auto' : 'fixed'
    switchSidebarMode(next).catch((error: unknown) => {
      console.error('Failed to switch sidebar mode', error)
    })
  }

  const sidebarClassName = [
    'app-layout__sidebar',
    drawerOpen ? 'app-layout__sidebar--open' : '',
    sidebarCollapsed ? 'app-layout__sidebar--collapsed' : '',
    // 启动读取未完成前禁用宽度过渡，避免「先展开再收起」的闪动
    sidebarHydrated ? '' : 'app-layout__sidebar--instant',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={
        'app-layout' + (sidebarCollapsed ? ' app-layout--sidebar-collapsed' : '')
      }
    >
      <a className="app-layout__skip-link" href="#main-content">
        跳转到主内容
      </a>

      {/* 顶栏（移动端可见）：品牌 logo（2026-09-11 起汉堡按钮移除，抽屉改由底部 TabBar「更多」打开） */}
      <header className="app-layout__topbar">
        <Link className="app-layout__topbar-brand" to="/" title="回到仪表盘首页">
          <img
            className="app-layout__topbar-logo"
            src={`${import.meta.env.BASE_URL}qileme.png`}
            alt="骑了么 logo"
          />
        </Link>
      </header>

      {/* 抽屉遮罩（移动端展开时覆盖主内容） */}
      {drawerOpen && (
        <div
          className="app-layout__scrim"
          aria-hidden="true"
          onClick={closeDrawer}
        />
      )}

      {/* 自动收回模式的展开按钮（仅收起态渲染）：点击展开；
          悬停只高亮不展开，避免鼠标从左侧划过时误触发 */}
      {sidebarCollapsed && (
        <button
          type="button"
          className="app-layout__sidebar-expand"
          aria-label="展开侧边栏"
          aria-controls="app-nav"
          aria-expanded={false}
          onClick={revealSidebar}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path
              d="M3 5h12M3 9h12M3 13h12"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}

      {/* 悬停/焦点事件始终绑定：固定模式下不影响渲染（收起判定只看模式与展开态），
          「自动收回」模式下则保证从设置页或图钉切过来时，鼠标仍在侧栏内即保持展开 */}
      <aside
        id="app-nav"
        className={sidebarClassName}
        onMouseEnter={revealSidebar}
        onMouseLeave={scheduleSidebarCollapse}
        onFocus={revealSidebar}
        onBlur={handleSidebarBlur}
      >
        {/* 内层固定宽度：收起时由外层裁剪，内容不重排；收起后 inert 挡住键盘焦点 */}
        <div
          className="app-layout__sidebar-inner"
          inert={sidebarCollapsed || undefined}
        >
          <Link
            className="app-layout__brand app-layout__brand--drawer"
            to="/"
            title="回到仪表盘首页"
            onClick={closeDrawer}
          >
            <img
              className="app-layout__brand-logo"
              src={`${import.meta.env.BASE_URL}qileme.png`}
              alt="骑了么 logo"
            />
          </Link>
          {/* 侧边栏行为切换：图钉高亮 = 固定常驻，带斜杠 = 自动收回 */}
          <button
            type="button"
            className={
              'app-layout__pin' + (sidebarMode === 'fixed' ? ' app-layout__pin--pinned' : '')
            }
            aria-pressed={sidebarMode === 'fixed'}
            aria-label={
              sidebarMode === 'fixed'
                ? '侧边栏固定常驻，点击改为自动收回'
                : '侧边栏自动收回，点击改为固定常驻'
            }
            title={
              sidebarMode === 'fixed'
                ? '侧边栏：固定常驻（点击改为自动收回）'
                : '侧边栏：自动收回（点击改为固定常驻）'
            }
            onClick={handleToggleSidebarMode}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="5" r="3.1" stroke="currentColor" strokeWidth="1.6" />
              <path
                d="M8 8.1v5.4"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {sidebarMode !== 'fixed' && (
                <path
                  d="M2.6 2.6l10.8 10.8"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
          <DataSourceSwitcher />
          <nav className="app-layout__nav" aria-label="主导航">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  isActive
                    ? 'app-layout__nav-item app-layout__nav-item--active'
                    : 'app-layout__nav-item'
                }
                onClick={closeDrawer}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="app-layout__sidebar-footer">
            <ImportPanel />
            {/* 版本号可点击：打开「本次更新」引导；完整更新日志可从引导内进入 */}
            <div className="app-layout__footer-row">
              <button
                type="button"
                className="app-layout__version"
                onClick={openUpdateGuide}
                title="查看本次更新内容"
                aria-haspopup="dialog"
                aria-label={`查看 v${__APP_VERSION__} 更新内容${updateGuide.unseen ? '（有新内容）' : ''}`}
              >
                v{__APP_VERSION__}
                {updateGuide.unseen && (
                  <span className="app-layout__version-dot" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>
      </aside>
      <main id="main-content" className="app-layout__content" tabIndex={-1}>
        <AuthorBanner />
        <AuthorHiddenNotice />
        {/* 路由级错误边界：页面渲染失败只降级内容区，侧边栏/顶栏/TabBar 仍可用
            （此前只有最外层全屏边界，单个图表报错会把整页变成「页面出错了」） */}
        <RouteBoundary>
          <Outlet />
        </RouteBoundary>
      </main>

      {/* 移动端底部 TabBar（≤768px 显示）：高频页直达，「更多」打开抽屉收纳全部页面 */}
      <nav className="app-layout__tabbar" aria-label="移动端主导航">
        {TAB_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              isActive
                ? 'app-layout__tab app-layout__tab--active'
                : 'app-layout__tab'
            }
          >
            <TabIcon name={item.to} />
            <span>{item.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className="app-layout__tab"
          aria-expanded={drawerOpen}
          aria-controls="app-nav"
          onClick={() => setDrawerOpen(true)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="6" cy="12" r="1.4" fill="currentColor" />
            <circle cx="12" cy="12" r="1.4" fill="currentColor" />
            <circle cx="18" cy="12" r="1.4" fill="currentColor" />
          </svg>
          <span>更多</span>
        </button>
      </nav>

      {/* PWA 安装引导横幅（可安装且非冷却期时展示；fixed 定位不受内容区影响） */}
      <InstallBanner />
      {/* 本地数据迁移进度条（v5 存储升级，后台分批执行，完成后自动刷新） */}
      <MigrationBanner />
      {/* 新版本更新提示条（新 SW 预缓存就绪时展示；z-index 60 高于抽屉） */}
      <UpdateBanner />
      {/* 「本次更新」引导：版本更新后首次进入自动展示，也可由侧边栏版本号手动打开 */}
      {updateGuide.open && (
        <UpdateGuide entry={currentChangelogEntry()} onClose={closeUpdateGuide} />
      )}
      {/* 全站反馈入口：右下角常驻悬浮按钮，点击弹出反馈窗口 */}
      <FeedbackButton />
    </div>
  )
}

export default AppLayout
