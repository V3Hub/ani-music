import type { Song } from '@/types/music'
/**
 * 封面主题色服务 —— 颜色统一由后端处理，前端只负责应用。
 *
 * 后端的处理时机：
 *  1. 客户端 / 管理端上报 → 归一化到内置调色板后入库
 *  2. 首次从封面提取 → 归一化后入库并缓存
 *  3. 历史数据（库里旧的任意色）→ 读取时归一化后返回
 * 因此前端不再做本地取色，也不再上报主题色。
 */
import { getSongThemeColor } from '@/api/music'

const DEFAULT_COLOR = '#000000'

/** 当前已应用的主题色，皮肤覆盖变化时需要重算 */
let lastApplied = DEFAULT_COLOR
/** 皮肤覆盖（如黑金：固定黑底 + 金色高亮），置空则恢复跟随封面取色 */
let skinOverride: { background: string, primary: string } | null = null

/**
 * 设置皮肤覆盖色：非空时固定页面底色与高亮主色，忽略封面取色。
 * 传入 null 恢复跟随封面。
 */
export function setThemeOverride(next: { background: string, primary: string } | null) {
  skinOverride = next
  applyThemeColor(lastApplied)
}

/**
 * 由主题色派生背景色（同色系压暗），与 applyThemeColor 使用同一规则。
 * 用于详情页等处直观展示「主题色 + 背景色」的搭配效果。
 */
export function deriveBackgroundColor(hex: string): string {
  const rgb = hexToRgb(hex)
  if (!rgb)
    return ''
  return shade(rgb, -0.55)
}

/**
 * 把主题色应用到全局 CSS 变量。
 * 传入颜色已由后端归一化为调色板色，这里只负责应用。
 */
export function applyThemeColor(hex: string) {
  const rgb = hexToRgb(hex)
  if (!rgb)
    return
  lastApplied = hex

  // 皮肤覆盖优先：黑金等皮肤固定底色与主色，不跟随封面
  const primary = skinOverride?.primary || hex
  const primaryRgb = skinOverride ? hexToRgb(skinOverride.primary) : rgb
  if (!primaryRgb)
    return
  const { r, g, b } = primaryRgb
  // 背景只用纯色：主题色同色系压暗，保证白色文字可读
  const background = skinOverride?.background || deriveBackgroundColor(primary)

  const root = document.documentElement
  root.style.setProperty('--theme-primary', primary)
  root.style.setProperty('--theme-background', background)
  root.style.setProperty('--theme-rgb', `${r}, ${g}, ${b}`)
  // 文字色按「实际背景色」的亮度决定黑白，保证与背景对比度足够
  const bgRgb = hexToRgb(background)
  const bgLuminance = bgRgb
    ? (0.299 * bgRgb.r + 0.587 * bgRgb.g + 0.114 * bgRgb.b) / 255
    : 0
  root.style.setProperty('--theme-text', bgLuminance > 0.55 ? '#1a1a2e' : '#ffffff')
  // 主色当背景用（选中标签、主按钮）时的文字色：按主色亮度决定黑白，
  // 否则主题色偏亮（例如接近白色）时白字会直接看不见
  const primaryLuminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  root.style.setProperty('--theme-primary-text', primaryLuminance > 0.55 ? '#1a1a2e' : '#ffffff')
}

/** 从后端获取主题色：后端入库时已归一化，取色失败时回退默认色 */
async function fetchThemeColor(song: Song): Promise<string> {
  const theme = await getSongThemeColor(song.id)
  return theme && !theme.fallback ? theme.color : DEFAULT_COLOR
}

/** 把主题色写入 song 对象并应用到全局 */
export async function syncThemeColor(song: Song) {
  if (song.themeColor) {
    applyThemeColor(song.themeColor)
    return
  }
  if (!song.pic)
    return

  song.themeColor = await fetchThemeColor(song)
  applyThemeColor(song.themeColor)
}

/**
 * 预取主题色：只缓存到 song.themeColor，不改变当前界面
 * 提前取好下一首，切歌时可直接复用，避免背景色延迟跳变
 */
export async function prefetchThemeColor(song?: Song | null) {
  if (!song?.pic || song.themeColor)
    return
  song.themeColor = await fetchThemeColor(song)
}

// ========== 颜色工具 ==========

function hexToRgb(hex: string): { r: number, g: number, b: number } | null {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m)
    return null
  return { r: Number.parseInt(m[1], 16), g: Number.parseInt(m[2], 16), b: Number.parseInt(m[3], 16) }
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

/** 按比例调暗/调亮 percent: -1~1 */
function shade(rgb: { r: number, g: number, b: number }, percent: number): string {
  const t = percent < 0 ? 0 : 255
  const p = Math.abs(percent)
  const r = Math.round((t - rgb.r) * p) + rgb.r
  const g = Math.round((t - rgb.g) * p) + rgb.g
  const b = Math.round((t - rgb.b) * p) + rgb.b
  return rgbToHex(r, g, b)
}
