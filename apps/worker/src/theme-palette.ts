/**
 * 内置主题色调色板与颜色收敛工具（无外部依赖，供主题色服务与歌曲行映射共用）。
 * 12 个色相均匀分布的低饱和中间调：在暗色毛玻璃/半透明背景上做光晕、描边与强调色
 * 都不会刺眼，白色文字也保持足够对比度。
 */
export const THEME_PALETTE = [
  '#a34a4a', // 红
  '#9c6a3e', // 橙
  '#9c8a3e', // 金
  '#7d9c3e', // 黄绿
  '#4e9c4e', // 绿
  '#3e9c72', // 青绿
  '#3e8f9c', // 青
  '#3e6e9c', // 蓝
  '#4a55a3', // 靛
  '#6f4aa3', // 紫
  '#9c4a9c', // 品红
  '#a34a72', // 玫红
]

/**
 * 把任意颜色收敛到调色板中视觉最接近的一个。
 * 用色相环距离 + 饱和度/亮度差打分；采样色饱和度低时色相不可靠，自动降低色相权重。
 */
export function nearestThemeColor(hex) {
  const rgb = hexToRgb(hex)
  if (!rgb) return THEME_PALETTE[0]
  const src = rgbToHsl(rgb[0], rgb[1], rgb[2])
  let best = THEME_PALETTE[0]
  let bestScore = Number.POSITIVE_INFINITY
  for (const color of THEME_PALETTE) {
    const c = hexToRgb(color)
    const target = rgbToHsl(c[0], c[1], c[2])
    let dh = Math.abs(src.h - target.h)
    if (dh > 180) dh = 360 - dh
    const ds = Math.abs(src.s - target.s)
    const dl = Math.abs(src.l - target.l)
    const hueWeight = Math.min(src.s, target.s) * 2.2
    const score = (dh / 180) * hueWeight + ds * 0.9 + dl * 1.4
    if (score < bestScore) {
      bestScore = score
      best = color
    }
  }
  return best
}

/** RGB → HSL（h: 0-360, s/l: 0-1） */
export function rgbToHsl(r, g, b) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  let h = 0
  let s = 0
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
  }
  return { h, s, l }
}

/** #rrggbb 转 [r, g, b]；非法输入返回黑色 */
export function hexToRgb(hex) {
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return match
    ? [Number.parseInt(match[1], 16), Number.parseInt(match[2], 16), Number.parseInt(match[3], 16)]
    : [0, 0, 0]
}
