/**
 * 更新引导状态：「本次更新」弹窗的版本记忆与条目选择。
 *
 * - 版本记忆只存 localStorage：这是界面记忆而非用户数据，不进 Dexie settings
 *   表、也不随「导出数据」写入备份；
 * - 读写失败（隐私模式 / 存储被禁用）静默降级：本次仍会展示，关闭后当前页面
 *   不再自动弹出；刷新后可能再次展示，但不阻断任何功能；
 * - 当前条目优先按 `__APP_VERSION__` 精确匹配，changelog 尚未同步该版本时
 *   回退到最新一条，保证弹窗永远有内容可展示。
 */
import { CHANGELOG, type ChangelogEntry } from '@/features/changelog/changelogData'

/** 已读版本记忆的 localStorage 键 */
export const UPDATE_GUIDE_SEEN_KEY = 'cycling-update-guide-seen-version'

/**
 * 选择要展示的更新条目。
 *
 * @param version 目标版本（默认当前运行版本，测试可注入）
 * @returns 匹配版本的条目；无匹配时返回最新一条
 */
export function currentChangelogEntry(
  version: string = __APP_VERSION__,
): ChangelogEntry {
  return CHANGELOG.find((entry) => entry.version === version) ?? CHANGELOG[0]
}

/**
 * 读取上次确认过的版本。
 *
 * @returns 版本号；从未确认或存储不可用时 null
 */
function readSeenVersion(): string | null {
  try {
    return localStorage.getItem(UPDATE_GUIDE_SEEN_KEY)
  } catch {
    return null
  }
}

/**
 * 当前版本是否尚未确认（需要自动展示更新引导）。
 *
 * @param version 目标版本（默认当前运行版本）
 * @returns 未确认返回 true
 */
export function isUpdateGuideUnseen(version: string = __APP_VERSION__): boolean {
  return readSeenVersion() !== version
}

/**
 * 标记当前版本已确认。
 *
 * @param version 目标版本（默认当前运行版本）
 */
export function markUpdateGuideSeen(version: string = __APP_VERSION__): void {
  try {
    localStorage.setItem(UPDATE_GUIDE_SEEN_KEY, version)
  } catch {
    // 隐私模式/配额：只失去跨刷新记忆，不阻断关闭流程
  }
}
