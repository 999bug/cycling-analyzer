/**
 * 训练配置缺失提示条测试。
 *
 * 关键口径：本地源给「去设置」链接；作者源的 profile 来自快照，修改本地设置
 * 不会生效，故只说明原因、不给无效入口。训练负荷缺失需明确两种口径都不可用。
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import ProfileSetupHint from '@/components/ProfileSetupHint'

/**
 * 渲染提示条。
 *
 * @param field 缺失字段
 * @param source 数据源
 */
function renderHint(field: 'trainingLoad' | 'restingHeartRate', source: 'local' | 'author') {
  return render(
    <MemoryRouter>
      <ProfileSetupHint field={field} source={source} />
    </MemoryRouter>,
  )
}

describe('ProfileSetupHint', () => {
  it('本地源：训练负荷口径缺失时整句说明并提供设置链接', () => {
    renderHint('trainingLoad', 'local')

    expect(
      screen.getByText(
        '未设置 FTP，也未设置完整的心率配置（最大心率 + 静息心率），训练负荷无法计算。',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '去「更多 → 个人信息」填写' })).toHaveAttribute(
      'href',
      '/settings#settings-profile',
    )
  })

  it('作者源：只说明作者数据未提供，不给跳转链接', () => {
    renderHint('trainingLoad', 'author')

    expect(
      screen.getByText('作者数据未提供 FTP 或完整心率配置，训练负荷无法计算。'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('单独缺失静息心率时提示 TRIMP 无法计算', () => {
    renderHint('restingHeartRate', 'local')

    expect(
      screen.getByText('未设置静息心率，基于心率的训练负荷（TRIMP）无法计算。'),
    ).toBeInTheDocument()
  })
})
