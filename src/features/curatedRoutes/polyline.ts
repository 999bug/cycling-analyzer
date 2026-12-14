/**
 * Google Polyline 编解码（精选路线几何专用）。
 *
 * 背景：258 条精选路线共约 3.9 万个坐标点。直接存 `[lat, lng]` 数组时
 * `nationalTracks.ts` 约 910KB（gzip 后仍占路线图 chunk 的大头）；同样的
 * 几何用 polyline 编码（precision 1e5）实测约 147KB，体积降到约 1/6，
 * 解码 3.9 万点只需几毫秒。
 *
 * 精度 1e5 = 小数点后 5 位，往返误差 ≤ 0.5e-5°（约 0.55m），
 * 对城市级骑行路线展示足够；与 OpenStreetMap 原始几何的简化口径一致。
 */

/** 默认编码精度（1e5 = 5 位小数） */
export const POLYLINE_PRECISION = 1e5

/**
 * 解码 polyline 字符串为 [纬度, 经度] 数组。
 *
 * @param encoded polyline 字符串（空串返回空数组）
 * @param precision 坐标精度，默认 1e5
 * @returns 解码后的坐标点（顺序与编码前一致）
 */
export function decodePolyline(
  encoded: string,
  precision = POLYLINE_PRECISION,
): [number, number][] {
  const points: [number, number][] = []
  let index = 0
  let latitude = 0
  let longitude = 0
  while (index < encoded.length) {
    const [deltaLatitude, nextLatitude] = decodeValue(encoded, index)
    index = nextLatitude
    const [deltaLongitude, nextLongitude] = decodeValue(encoded, index)
    index = nextLongitude
    latitude += deltaLatitude
    longitude += deltaLongitude
    points.push([latitude / precision, longitude / precision])
  }
  return points
}

/**
 * 编码 [纬度, 经度] 数组为 polyline 字符串。
 *
 * 与 `scripts/generate-curated-routes.mjs` 内的编码实现保持同一算法；
 * 浏览器侧只需要解码，保留编码函数是为了测试往返一致性与后续工具复用。
 *
 * @param points 坐标点
 * @param precision 坐标精度，默认 1e5
 * @returns polyline 字符串
 */
export function encodePolyline(
  points: readonly (readonly [number, number])[],
  precision = POLYLINE_PRECISION,
): string {
  let lastLatitude = 0
  let lastLongitude = 0
  let encoded = ''
  for (const [latitude, longitude] of points) {
    const scaledLatitude = Math.round(latitude * precision)
    const scaledLongitude = Math.round(longitude * precision)
    encoded += encodeValue(scaledLatitude - lastLatitude)
    encoded += encodeValue(scaledLongitude - lastLongitude)
    lastLatitude = scaledLatitude
    lastLongitude = scaledLongitude
  }
  return encoded
}

/**
 * 解码一个 zig-zag + varint 值。
 *
 * @param encoded polyline 字符串
 * @param start 起始下标
 * @returns [有符号增量, 下一个下标]
 */
function decodeValue(encoded: string, start: number): [number, number] {
  let result = 0
  let shift = 0
  let index = start
  let byte: number
  do {
    if (index >= encoded.length) {
      throw new Error('Malformed polyline: truncated value')
    }
    byte = encoded.charCodeAt(index) - 63
    index += 1
    result |= (byte & 0x1f) << shift
    shift += 5
  } while (byte >= 0x20)
  const delta = result & 1 ? ~(result >> 1) : result >> 1
  return [delta, index]
}

/**
 * 编码一个有符号增量。
 *
 * @param value 有符号整数
 * @returns varint 片段
 */
function encodeValue(value: number): string {
  let encodedValue = value < 0 ? ~(value << 1) : value << 1
  let output = ''
  while (encodedValue >= 0x20) {
    output += String.fromCharCode((0x20 | (encodedValue & 0x1f)) + 63)
    encodedValue >>= 5
  }
  output += String.fromCharCode(encodedValue + 63)
  return output
}
