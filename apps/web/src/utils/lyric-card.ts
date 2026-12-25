/**
 * 歌词卡片 —— 把当前播放的封面、歌名与歌词画成一张图片分享出去。
 *
 * 画布固定 1080×1440（3:4，适合聊天与朋友圈），配色沿用歌曲主题色；
 * 封面走 Worker 图片代理（补 CORS 头），避免上游无 CORS 头污染画布导致导出失败。
 */
import type { Song } from '@/types/music'
import { fetchLyric } from '@/services/lyric-cache'
import { deriveBackgroundColor } from '@/services/theme-color'
import { getShareLink } from '@/utils/share'
import QRCode from 'qrcode'
import { showToast } from 'vant'

const CARD_WIDTH = 1080
const CARD_HEIGHT = 1440
const FONT_FAMILY = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
const SITE = 'music.ani.l.cd'
/** 歌词区展示的行数 */
const LYRIC_ROWS = 3
const API_BASE = import.meta.env.VITE_API_BASE_URL || ''

interface CardText {
  lines: string[]
  /** 高亮行在 lines 中的下标，无歌词时为 -1 */
  active: number
}

/** 取当前时间点附近的歌词窗口，尽量让当前行居中 */
function pickLyricLines(song: Song, currentTime: number): CardText {
  const list = (song.lyricList || []).filter(line => line.txt && line.txt.trim())
  if (!list.length)
    return { lines: [], active: -1 }

  let index = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i].time <= currentTime)
      index = i
    else
      break
  }
  const start = Math.max(0, Math.min(index - 1, list.length - LYRIC_ROWS))
  return {
    lines: list.slice(start, start + LYRIC_ROWS).map(line => line.txt.trim()),
    active: index - start,
  }
}

/** 相对路径补成绝对地址：canvas 画远程图片需要完整 URL */
function toAbsolute(url: string) {
  try {
    return new URL(url, window.location.origin).href
  } catch {
    return url
  }
}

/**
 * 远程图片统一走 Worker 图片代理。
 * 上游封面大多不带 Access-Control-Allow-Origin，直接绘制会污染画布，
 * 导致 toDataURL 抛 SecurityError；代理后同源且带 CORS 头，可正常导出。
 * data: / blob: 本地图无需代理。
 */
function toProxyUrl(url: string) {
  if (!url)
    return ''
  if (/^(data|blob):/i.test(url))
    return url
  return `${API_BASE}/api/img/proxy?url=${encodeURIComponent(toAbsolute(url))}`
}

/** 加载图片；失败（含跨域被拒）返回 null，卡片改用纯色背景 */
function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** 生成二维码 dataURL，失败返回空串（不影响卡片主体生成） */
async function generateQrDataUrl(text: string): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      margin: 1,
      width: 400,
      color: { dark: '#000000', light: '#ffffff' },
    })
  } catch {
    return ''
  }
}

/** 等比例裁切铺满指定矩形，保持封面不变形 */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height)
  const drawW = img.width * scale
  const drawH = img.height * scale
  ctx.drawImage(img, x + (w - drawW) / 2, y + (h - drawH) / 2, drawW, drawH)
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/** 超宽文本截断并补省略号 */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (ctx.measureText(text).width <= maxWidth)
    return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth)
    cut = cut.slice(0, -1)
  return `${cut}…`
}

/** 主题色压暗成背景渐变底部颜色 */
function shade(hex: string, ratio: number) {
  const matched = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!matched)
    return '#0e0e12'
  const channel = (value: string) => Math.max(0, Math.round(Number.parseInt(value, 16) * (1 + ratio)))
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(channel(matched[1]))}${toHex(channel(matched[2]))}${toHex(channel(matched[3]))}`
}

function textColor(hex: string) {
  const matched = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!matched)
    return '#ffffff'
  const luminance = (0.299 * Number.parseInt(matched[1], 16)
    + 0.587 * Number.parseInt(matched[2], 16)
    + 0.114 * Number.parseInt(matched[3], 16)) / 255
  return luminance > 0.62 ? '#1a1a2e' : '#ffffff'
}

/** 绘制整张卡片；qrDataUrl 非空时在底部绘制扫码直达二维码 */
async function renderCard(song: Song, currentTime: number, qrDataUrl = ''): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('当前浏览器不支持 canvas')

  const theme = song.themeColor && /^#?[a-f\d]{6}$/i.test(song.themeColor) ? song.themeColor : '#4a4a6a'
  const bottom = deriveBackgroundColor(theme) || '#101014'
  const ink = textColor(bottom)

  // 1. 底色：主题色 → 同色系压暗
  const background = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
  background.addColorStop(0, theme)
  background.addColorStop(0.55, shade(theme, -0.45))
  background.addColorStop(1, bottom)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  // 2. 封面拉伸铺满 + 深色蒙版，做成有画面的底纹
  const cover = song.pic ? await loadImage(toProxyUrl(song.pic)) : null
  if (cover) {
    ctx.save()
    ctx.globalAlpha = 0.4
    drawCover(ctx, cover, 0, 0, CARD_WIDTH, CARD_HEIGHT)
    ctx.restore()
  }
  const veil = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
  veil.addColorStop(0, 'rgba(0, 0, 0, 0.1)')
  veil.addColorStop(0.5, 'rgba(0, 0, 0, 0.38)')
  veil.addColorStop(0.85, 'rgba(0, 0, 0, 0.72)')
  veil.addColorStop(1, 'rgba(0, 0, 0, 0.85)')
  ctx.fillStyle = veil
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  // 3. 居中大封面
  const coverSize = 400
  const coverX = (CARD_WIDTH - coverSize) / 2
  const coverY = 156
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 48
  ctx.shadowOffsetY = 20
  roundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 28)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)'
  ctx.fill()
  ctx.restore()
  if (cover) {
    ctx.save()
    roundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 28)
    ctx.clip()
    drawCover(ctx, cover, coverX, coverY, coverSize, coverSize)
    ctx.restore()
  }

  // 4. 歌名 / 歌手
  ctx.textAlign = 'center'
  ctx.fillStyle = ink
  ctx.font = `600 54px ${FONT_FAMILY}`
  ctx.fillText(fitText(ctx, song.title || '未知歌曲', CARD_WIDTH - 160), CARD_WIDTH / 2, 700)
  ctx.globalAlpha = 0.72
  ctx.font = `400 32px ${FONT_FAMILY}`
  ctx.fillText(fitText(ctx, song.singer || '未知歌手', CARD_WIDTH - 200), CARD_WIDTH / 2, 760)
  ctx.globalAlpha = 1

  // 5. 歌词：当前行高亮加粗，其余半透明
  const lyric = pickLyricLines(song, currentTime)
  const rows = lyric.lines.length ? lyric.lines : [`♪ ${song.title || '音乐'} ♪`]
  const activeRow = lyric.lines.length ? lyric.active : 0
  const lineGap = 92
  const lyricTop = 900
  rows.forEach((text, i) => {
    const isActive = i === activeRow
    ctx.globalAlpha = isActive ? 1 : 0.62
    ctx.font = isActive ? `600 44px ${FONT_FAMILY}` : `400 36px ${FONT_FAMILY}`
    ctx.fillStyle = ink
    ctx.fillText(fitText(ctx, text, CARD_WIDTH - 180), CARD_WIDTH / 2, lyricTop + i * lineGap)
  })
  ctx.globalAlpha = 1

  // 6. 底部：小二维码 + 网址文案横向并排，整体居中
  const footerY = 1344
  const qrImg = qrDataUrl ? await loadImage(qrDataUrl) : null
  if (qrImg) {
    const qrSize = 96
    // 只留极窄白边：二维码自带 1 格静区 + 5px 白边，小尺寸也能扫
    const pad = 5
    const gap = 16
    const label = '扫码试听这首歌'

    ctx.font = `600 26px ${FONT_FAMILY}`
    const labelW = ctx.measureText(label).width
    ctx.font = `400 20px ${FONT_FAMILY}`
    const siteW = ctx.measureText(SITE).width
    const textW = Math.max(labelW, siteW)
    const groupW = qrSize + gap + textW
    const startX = (CARD_WIDTH - groupW) / 2
    const boxY = footerY - qrSize / 2

    // 白色底板保证深色背景上可扫
    ctx.save()
    roundedRectPath(ctx, startX, boxY, qrSize, qrSize, 10)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.restore()
    ctx.save()
    roundedRectPath(ctx, startX + pad, boxY + pad, qrSize - pad * 2, qrSize - pad * 2, 3)
    ctx.clip()
    drawCover(ctx, qrImg, startX + pad, boxY + pad, qrSize - pad * 2, qrSize - pad * 2)
    ctx.restore()

    // 右侧文案：说明 + 网址
    const textX = startX + qrSize + gap
    ctx.textAlign = 'left'
    ctx.fillStyle = ink
    ctx.globalAlpha = 0.92
    ctx.font = `600 26px ${FONT_FAMILY}`
    ctx.fillText(label, textX, footerY - 2)
    ctx.globalAlpha = 0.92
    ctx.font = `400 20px ${FONT_FAMILY}`
    ctx.fillText(SITE, textX, footerY + 26)
    ctx.globalAlpha = 1
  }
  else {
    // 二维码生成失败时只保留网址
    ctx.textAlign = 'center'
    ctx.globalAlpha = 0.92
    ctx.fillStyle = ink
    ctx.font = `400 24px ${FONT_FAMILY}`
    ctx.fillText(`♪ ${SITE}`, CARD_WIDTH / 2, footerY)
    ctx.globalAlpha = 1
  }

  return canvas
}

function fileNameOf(song: Song) {
  const raw = `${song.title || '歌词卡片'}${song.singer ? ` - ${song.singer}` : ''}`
  return `${raw.replace(/[\\/:*?"<>|]/g, '_').trim() || 'lyric-card'}.png`
}

/** 生成结果：dataURL 直接用于预览，文件名带歌曲信息 */
export interface LyricCardResult {
  dataUrl: string
  filename: string
}

/**
 * 生成歌词卡片图片。
 * 列表接口不带歌词，这里先补全歌词再绘制；同时生成歌曲分享二维码烧入卡片，
 * 扫码可直达歌曲试听。shareUrl 已存在时直接复用，避免重复请求 token。
 */
export async function buildLyricCard(song: Song, currentTime = 0, shareUrl?: string): Promise<LyricCardResult> {
  if (!song.lyricList?.length)
    await fetchLyric(song).catch(() => [])
  let qrDataUrl = ''
  if (shareUrl) {
    qrDataUrl = await generateQrDataUrl(shareUrl)
  }
  else if (song.id) {
    qrDataUrl = await generateQrDataUrl(await getShareLink('song', song.id).catch(() => ''))
  }
  const canvas = await renderCard(song, currentTime, qrDataUrl)
  return { dataUrl: canvas.toDataURL('image/png'), filename: fileNameOf(song) }
}

/** dataURL 转 Blob：系统分享需要 File/Blob */
function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, base64] = dataUrl.split(',')
  const mime = /:(.*?);/.exec(meta)?.[1] || 'image/png'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/** 系统分享能力探测：部分浏览器有 navigator.share 但不支持分享文件 */
export function canShareLyricCardImage(): boolean {
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function')
    return false
  try {
    return nav.canShare({ files: [new File([new Blob([])], 'probe.png', { type: 'image/png' })] })
  } catch {
    return false
  }
}

/**
 * 调起系统分享面板分享卡片图片。
 * @returns true 表示已分享或用户主动取消（无需再提示失败）
 */
export async function shareLyricCardImage(result: LyricCardResult, song: Song): Promise<boolean> {
  const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> }
  if (typeof nav.share !== 'function')
    return false
  const file = new File([dataUrlToBlob(result.dataUrl)], result.filename, { type: 'image/png' })
  try {
    await nav.share({ files: [file], title: song.title, text: song.title })
    return true
  } catch (err) {
    // 用户主动取消视为已完成，避免再弹一次失败提示
    return err instanceof Error && err.name === 'AbortError'
  }
}

/**
 * 是否支持 a[download] 直接下载。
 * 微信 / QQ / 微博等内置浏览器会忽略 download 属性，此时只能引导用户长按图片保存。
 */
function canDirectDownload() {
  if (!('download' in document.createElement('a')))
    return false
  // iOS Safari（含 iPadOS 13+ 伪装成 Macintosh 的 iPad）不支持 a[download]，点保存无反应
  if (isIOS())
    return false
  return !/MicroMessenger|QQ\/|Weibo|AlipayClient|DingTalk|UCBrowser|Quark|baiduboxapp/i.test(navigator.userAgent)
}

/** 是否为 iOS 设备（iPhone / iPod / iPad，含 iPadOS 13+ 伪装成 Mac 的 UA） */
function isIOS(): boolean {
  const ua = navigator.userAgent
  return /iPad|iPhone|iPod/i.test(ua)
    || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
}

/** 保存到本地：用 dataURL 直接触发下载，不依赖 blob URL 生命周期 */
export function saveLyricCard(result: LyricCardResult) {
  // 内置浏览器拦截下载，直接提示长按保存，避免点了没反应
  if (!canDirectDownload()) {
    showToast('请长按图片保存')
    return
  }
  const link = document.createElement('a')
  link.href = result.dataUrl
  link.download = result.filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  showToast('歌词卡片已保存')
}
