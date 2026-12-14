/**
 * 「本次更新」引导弹窗。
 *
 * 版本更新后首次打开自动展示（由 AppLayout 根据 localStorage 中的已读版本决定），
 * 也随时可从侧边栏版本号手动打开；列出当前版本的 changelog 条目与完整日志入口。
 * 遵循站点 modal 约定：overlay + role=dialog + aria-modal，Esc / 点击遮罩关闭。
 */
import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { ChangelogEntry } from '@/features/changelog/changelogData'
import '@/features/changelog/updateGuide.css'

/**
 * 更新引导弹窗 props。
 */
export interface UpdateGuideProps {
  /** 要展示的更新条目（当前运行版本） */
  entry: ChangelogEntry

  /** 关闭回调（父级负责记录已读版本） */
  onClose: () => void
}

/**
 * 更新引导弹窗。
 *
 * @param props 组件参数
 */
function UpdateGuide({ entry, onClose }: UpdateGuideProps) {
  const startRef = useRef<HTMLButtonElement>(null)

  // Esc 关闭 + 打开即聚焦主按钮（键盘用户可直接确认）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    startRef.current?.focus()
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="update-guide-overlay" onClick={onClose}>
      <div
        className="update-guide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-guide-title"
        aria-describedby="update-guide-desc"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="update-guide__close"
          aria-label="关闭更新引导"
          onClick={onClose}
        >
          ×
        </button>

        <header className="update-guide__header">
          <span className="update-guide__eyebrow">本次更新</span>
          <span className="update-guide__version">v{entry.version}</span>
          <time className="update-guide__date" dateTime={entry.date}>
            {entry.date}
          </time>
        </header>

        <h2 id="update-guide-title" className="update-guide__title">
          这次更新带来了这些变化
        </h2>
        <p id="update-guide-desc" className="update-guide__desc">
          共 {entry.features.length} 项改进。关闭后本次更新不再自动弹出，可随时点击侧边栏版本号重新查看。
        </p>

        <ol className="update-guide__features">
          {entry.features.map((feature, index) => (
            <li className="update-guide__feature" key={feature}>
              <span className="update-guide__index" aria-hidden="true">
                {index + 1}
              </span>
              <p className="update-guide__feature-text">{feature}</p>
            </li>
          ))}
        </ol>

        <footer className="update-guide__footer">
          <Link
            className="update-guide__link"
            to="/settings#changelog"
            onClick={onClose}
          >
            查看完整更新日志
          </Link>
          <button ref={startRef} type="button" className="update-guide__start" onClick={onClose}>
            开始使用
          </button>
        </footer>
      </div>
    </div>
  )
}

export default UpdateGuide
