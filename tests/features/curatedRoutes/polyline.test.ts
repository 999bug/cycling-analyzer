/**
 * 精选路线 polyline 编解码测试。
 *
 * 几何数据已从坐标数组改为 polyline 编码（约 1/6 体积），
 * 这里固定标准算法样例与往返误差，防止生成脚本/解码器算法漂移。
 */
import { describe, expect, it } from 'vitest'
import {
  decodePolyline,
  encodePolyline,
  POLYLINE_PRECISION,
} from '@/features/curatedRoutes/polyline'

describe('polyline 编解码', () => {
  it('解码 Google 官方示例', () => {
    // Google Polyline Algorithm 文档中的标准示例（precision 1e5）
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ])
  })

  it('空串解码为空数组', () => {
    expect(decodePolyline('')).toEqual([])
  })

  it('往返后每个坐标误差不超过 1e-5 度', () => {
    const points: [number, number][] = [
      [39.9042, 116.4074],
      [39.912345, 116.401234],
      [39.899999, 116.399999],
      [31.2304, 121.4737],
      [22.5431, 114.0579],
    ]
    const decoded = decodePolyline(encodePolyline(points))
    expect(decoded).toHaveLength(points.length)
    // 0.5e-5 是量化理论误差上限；浮点除法会多出约 1e-15，比较时留一点余量
    const tolerance = 0.5 / POLYLINE_PRECISION + 1e-12
    for (let index = 0; index < points.length; index += 1) {
      expect(Math.abs(decoded[index]![0] - points[index]![0])).toBeLessThanOrEqual(tolerance)
      expect(Math.abs(decoded[index]![1] - points[index]![1])).toBeLessThanOrEqual(tolerance)
    }
  })

  it('负数增量（跨南北/东西方向）可正确还原', () => {
    const points: [number, number][] = [
      [40.1, 116.5],
      [39.9, 116.1],
      [40.3, 116.8],
    ]
    expect(decodePolyline(encodePolyline(points))).toEqual(points)
  })

  it('截断的编码串抛出明确错误', () => {
    expect(() => decodePolyline('_')).toThrow(/Malformed polyline/)
  })
})
