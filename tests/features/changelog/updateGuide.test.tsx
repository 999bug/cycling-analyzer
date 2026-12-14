/**
 * 「本次更新」引导弹窗测试：内容展示、完整日志入口、键盘/遮罩关闭与焦点。
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import UpdateGuide from '@/features/changelog/UpdateGuide'
import type { ChangelogEntry } from '@/features/changelog/changelogData'

/** 测试用的更新条目（与真实版本解耦） */
const ENTRY: ChangelogEntry = {
  version: '9.9.9',
  date: '2026-12-14',
  features: ['第一项更新内容', '第二项更新内容', '第三项更新内容'],
}

/** 渲染辅助 */
function renderGuide() {
  const onClose = vi.fn()
  render(
    <MemoryRouter>
      <UpdateGuide entry={ENTRY} onClose={onClose} />
    </MemoryRouter>,
  )
  return onClose
}

describe('UpdateGuide', () => {
  it('展示版本、日期与全部更新项，并聚焦主按钮', () => {
    renderGuide()

    const dialog = screen.getByRole('dialog', { name: '这次更新带来了这些变化' })
    expect(within(dialog).getByText('v9.9.9')).toBeInTheDocument()
    expect(within(dialog).getByText('2026-12-14')).toBeInTheDocument()
    expect(within(dialog).getByText('共 3 项改进。关闭后本次更新不再自动弹出，可随时点击侧边栏版本号重新查看。')).toBeInTheDocument()
    for (const feature of ENTRY.features) {
      expect(within(dialog).getByText(feature)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: '开始使用' })).toHaveFocus()
  })

  it('提供完整更新日志入口', () => {
    renderGuide()

    expect(screen.getByRole('link', { name: '查看完整更新日志' })).toHaveAttribute(
      'href',
      '/settings#changelog',
    )
  })

  it('点击「开始使用」关闭', () => {
    const onClose = renderGuide()

    fireEvent.click(screen.getByRole('button', { name: '开始使用' }))

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Esc 与点击遮罩关闭，点击弹窗内容不关闭', () => {
    const onClose = renderGuide()
    const overlay = document.querySelector('.update-guide-overlay')
    expect(overlay).not.toBeNull()

    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(overlay as Element)
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('右上角关闭按钮可关闭', () => {
    const onClose = renderGuide()

    fireEvent.click(screen.getByRole('button', { name: '关闭更新引导' }))

    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
