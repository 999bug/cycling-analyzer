import { expect, test, type Page } from '@playwright/test'

/**
 * 首次进入会弹出「本次更新」引导（全新浏览器上下文没有已读版本记忆），
 * 先确认它出现并关闭，避免遮罩拦截后续导航点击。
 *
 * @param page Playwright 页面
 */
async function dismissUpdateGuide(page: Page) {
  const guide = page.getByRole('dialog', { name: '这次更新带来了这些变化' })
  await expect(guide).toBeVisible()
  await page.getByRole('button', { name: '开始使用' }).click()
  await expect(guide).toBeHidden()
}

test.describe('应用基础链路', () => {
  test('首页加载并可导航到骑行记录', async ({ page }) => {
    await page.goto('/')
    await dismissUpdateGuide(page)

    await expect(page.locator('main#main-content')).toBeVisible()
    await expect(page.getByRole('link', { name: '骑行记录' })).toBeVisible()

    await page.getByRole('link', { name: '骑行记录' }).click()
    await expect(page).toHaveURL(/\/activities$/)
    await expect(page.getByRole('heading', { name: '骑行记录' })).toBeVisible()
  })

  test('直接访问深链接后仍能渲染对应页面', async ({ page }) => {
    await page.goto('/calendar')
    await dismissUpdateGuide(page)

    await expect(page).toHaveURL(/\/calendar$/)
    await expect(page.getByRole('heading', { name: '日历' })).toBeVisible()
  })
})
