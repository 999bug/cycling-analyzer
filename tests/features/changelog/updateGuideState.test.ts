/**
 * 更新引导状态测试：当前条目选择、已读版本记忆与存储降级。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CHANGELOG } from '@/features/changelog/changelogData'
import {
  currentChangelogEntry,
  isUpdateGuideUnseen,
  markUpdateGuideSeen,
  UPDATE_GUIDE_SEEN_KEY,
} from '@/features/changelog/updateGuideState'

/** 当前发布版本（changelog 最新一条） */
const CURRENT_VERSION = CHANGELOG[0].version

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('currentChangelogEntry', () => {
  it('精确匹配当前运行版本', () => {
    const entry = currentChangelogEntry()

    expect(entry.version).toBe(CURRENT_VERSION)
    expect(entry.features.length).toBeGreaterThan(0)
  })

  it('按指定版本取条目', () => {
    expect(currentChangelogEntry('2.93.4').version).toBe('2.93.4')
  })

  it('changelog 尚无该版本时回退最新一条', () => {
    expect(currentChangelogEntry('0.0.0')).toBe(CHANGELOG[0])
  })
})

describe('已读版本记忆', () => {
  it('从未确认时视为未读', () => {
    expect(isUpdateGuideUnseen(CURRENT_VERSION)).toBe(true)
  })

  it('已记录当前版本时视为已读', () => {
    localStorage.setItem(UPDATE_GUIDE_SEEN_KEY, CURRENT_VERSION)

    expect(isUpdateGuideUnseen(CURRENT_VERSION)).toBe(false)
  })

  it('记录的是旧版本时仍视为未读（发生更新）', () => {
    localStorage.setItem(UPDATE_GUIDE_SEEN_KEY, '0.0.0')

    expect(isUpdateGuideUnseen(CURRENT_VERSION)).toBe(true)
  })

  it('markUpdateGuideSeen 写入当前版本', () => {
    markUpdateGuideSeen(CURRENT_VERSION)

    expect(localStorage.getItem(UPDATE_GUIDE_SEEN_KEY)).toBe(CURRENT_VERSION)
  })
})

describe('存储不可用时的降级', () => {
  it('读取抛错时按未读处理，不阻断渲染', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked')
    })

    expect(() => isUpdateGuideUnseen(CURRENT_VERSION)).not.toThrow()
    expect(isUpdateGuideUnseen(CURRENT_VERSION)).toBe(true)
  })

  it('写入抛错时静默失败，不阻断关闭流程', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })

    expect(() => markUpdateGuideSeen(CURRENT_VERSION)).not.toThrow()
  })
})
