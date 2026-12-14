/**
 * 更新引导与布局接线测试：
 * - 版本未确认时首次进入自动弹出；
 * - 关闭后记住版本，再次进入不自动弹出；
 * - 已读后仍可从侧边栏版本号手动打开；
 * - 未读时版本号按钮带「有新内容」标注。
 */
import 'fake-indexeddb/auto'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import AppLayout from '@/layouts/AppLayout'
import { CHANGELOG } from '@/features/changelog/changelogData'
import { UPDATE_GUIDE_SEEN_KEY } from '@/features/changelog/updateGuideState'
import { useUiStore } from '@/stores/uiStore'

/** 当前发布版本（changelog 最新一条） */
const CURRENT_VERSION = CHANGELOG[0].version

/** 更新引导弹窗的可访问名称（标题） */
const DIALOG_NAME = '这次更新带来了这些变化'

beforeEach(() => {
  useUiStore.setState({ sidebarMode: 'fixed', sidebarHydrated: true })
  localStorage.removeItem(UPDATE_GUIDE_SEEN_KEY)
})

/** 渲染布局组件 */
function renderLayout() {
  return render(<AppLayout />, { wrapper: MemoryRouter })
}

describe('更新引导', () => {
  it('版本未确认时自动弹出，关闭后记住版本且不再自动弹出', async () => {
    // 明确清除：避免与其他测试的已读状态串味
    localStorage.removeItem(UPDATE_GUIDE_SEEN_KEY)
    const { unmount } = renderLayout()

    const dialog = await screen.findByRole('dialog', { name: DIALOG_NAME })
    expect(within(dialog).getByText(`v${CURRENT_VERSION}`)).toBeInTheDocument()
    expect(within(dialog).getByText(CHANGELOG[0].features[0])).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: '开始使用' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(UPDATE_GUIDE_SEEN_KEY)).toBe(CURRENT_VERSION)

    // 重新进入：已读版本不再自动弹出
    unmount()
    renderLayout()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('已读版本不自动弹出，点击侧边栏版本号可手动打开', async () => {
    localStorage.setItem(UPDATE_GUIDE_SEEN_KEY, CURRENT_VERSION)
    renderLayout()

    expect(screen.queryByRole('dialog')).toBeNull()
    const versionButton = screen.getByRole('button', { name: /查看 v.*更新内容/ })
    expect(versionButton).toHaveAttribute(
      'aria-label',
      `查看 v${CURRENT_VERSION} 更新内容`,
    )

    await userEvent.click(versionButton)

    expect(await screen.findByRole('dialog', { name: DIALOG_NAME })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '开始使用' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('未读时版本号按钮带「有新内容」标注', () => {
    localStorage.removeItem(UPDATE_GUIDE_SEEN_KEY)
    renderLayout()

    expect(screen.getByRole('button', { name: /有新内容/ })).toHaveAttribute(
      'aria-label',
      `查看 v${CURRENT_VERSION} 更新内容（有新内容）`,
    )
  })
})
