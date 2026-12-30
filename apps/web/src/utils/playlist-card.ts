/**
 * 歌单卡片 —— 把歌单封面、介绍与包含的歌曲画成一张图片分享出去。
 *
 * 画布固定 1080×1440（3:4，与歌词卡片一致），配色由封面取平均色后压暗；
 * 封面走 Worker 图片代理（补 CORS 头），避免上游无 CORS 头污染画布导致导出失败。
 */
import type { PlaylistItem, Song } from '@/types/music'
import { deriveBackgroundColor } from '@/services/theme-color'
import { getShareLink } from '@/utils/share'
import { resolveDisplayName } from '@/utils/user-token'
import QRCode from 'qrcode'
import { showToast } from 'vant'

const CARD_WIDTH = 1080
const CARD_HEIGHT = 1440
const FONT_FAMILY = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
const SITE = 'music.ani.l.cd'
/** 歌单歌曲区展示的行数 */
const SONG_ROWS = 8
const API_BASE = import.meta.env.VITE_API_BASE_URL || ''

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

/** 按宽度折行，超出最大行数时在末行截断补省略号 */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const lines: string[] = []
  for (const paragraph of text.replace(/\r/g, '').split('\n')) {
    const content = paragraph.trim()
    if (!content)
      continue
    let current = ''
    for (const ch of content) {
      if (ctx.measureText(current + ch).width <= maxWidth) {
        current += ch
      } else {
        lines.push(current)
        current = ch
      }
    }
    if (current)
      lines.push(current)
  }
  if (lines.length <= maxLines)
    return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = fitText(ctx, `${kept[maxLines - 1]}…`, maxWidth)
  return kept
}

/** 提取封面平均色作为卡片主题色；失败返回空串 */
function extractAverageColor(img: HTMLImageElement): string {
  try {
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx)
      return ''
    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)
    let r = 0
    let g = 0
    let b = 0
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 16)
        continue
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      count++
    }
    if (!count)
      return ''
    const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0')
    return `#${toHex(r / count)}${toHex(g / count)}${toHex(b / count)}`
  } catch {
    return ''
  }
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
async function renderCard(playlist: PlaylistItem, songs: Song[], qrDataUrl = ''): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('当前浏览器不支持 canvas')

  const cover = playlist.pic ? await loadImage(toProxyUrl(playlist.pic)) : null
  const coverColor = cover ? extractAverageColor(cover) : ''
  const theme = /^#?[a-f\d]{6}$/i.test(coverColor) ? coverColor : '#4a4a6a'
  const bottom = deriveBackgroundColor(theme) || '#101014'
  const ink = textColor(bottom)
  const authorName = resolveDisplayName({
    nickname: playlist.nickname,
    userToken: playlist.userToken,
  })

  // 1. 底色：封面主色 → 同色系压暗
  const background = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
  background.addColorStop(0, theme)
  background.addColorStop(0.55, shade(theme, -0.45))
  background.addColorStop(1, bottom)
  ctx.fillStyle = background
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  // 2. 封面拉伸铺满 + 深色蒙版，做成有画面的底纹
  if (cover) {
    ctx.save()
    ctx.globalAlpha = 0.32
    drawCover(ctx, cover, 0, 0, CARD_WIDTH, CARD_HEIGHT)
    ctx.restore()
  }
  const veil = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
  veil.addColorStop(0, 'rgba(0, 0, 0, 0.16)')
  veil.addColorStop(0.5, 'rgba(0, 0, 0, 0.42)')
  veil.addColorStop(0.85, 'rgba(0, 0, 0, 0.72)')
  veil.addColorStop(1, 'rgba(0, 0, 0, 0.85)')
  ctx.fillStyle = veil
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

  // 3. 左上大封面 + 右侧歌单名称 / 作者 / 歌曲数
  const coverSize = 264
  const coverX = 80
  const coverY = 92
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 16
  roundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 24)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)'
  ctx.fill()
  ctx.restore()
  if (cover) {
    ctx.save()
    roundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 24)
    ctx.clip()
    drawCover(ctx, cover, coverX, coverY, coverSize, coverSize)
    ctx.restore()
  }

  const infoX = coverX + coverSize + 40
  const infoWidth = CARD_WIDTH - infoX - 80
  ctx.textAlign = 'left'
  ctx.fillStyle = ink
  ctx.globalAlpha = 0.6
  ctx.font = `500 24px ${FONT_FAMILY}`
  ctx.fillText('歌单', infoX, coverY + 48)
  ctx.globalAlpha = 1
  ctx.font = `600 48px ${FONT_FAMILY}`
  ctx.fillText(fitText(ctx, playlist.name || '未命名歌单', infoWidth), infoX, coverY + 116)
  ctx.globalAlpha = 0.72
  ctx.font = `400 28px ${FONT_FAMILY}`
  ctx.fillText(fitText(ctx, `@${authorName}`, infoWidth), infoX, coverY + 172)
  ctx.globalAlpha = 0.58
  ctx.font = `400 26px ${FONT_FAMILY}`
  ctx.fillText(`${songs.length} 首歌曲`, infoX, coverY + 224)
  ctx.globalAlpha = 1

  // 4. 歌单介绍：最多两行，空介绍时给出占位文案
  ctx.globalAlpha = 0.55
  ctx.font = `600 24px ${FONT_FAMILY}`
  ctx.fillText('歌单介绍', 80, 410)
  ctx.font = `400 28px ${FONT_FAMILY}`
  const desc = (playlist.desc || '').trim()
  const descLines = desc ? wrapText(ctx, desc, CARD_WIDTH - 160, 2) : ['这个歌单还没有介绍']
  ctx.globalAlpha = desc ? 0.82 : 0.45
  descLines.forEach((line, i) => {
    ctx.fillText(line, 80, 454 + i * 42)
  })
  ctx.globalAlpha = 1

  // 分隔线
  ctx.strokeStyle = ink
  ctx.globalAlpha = 0.14
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(80, 540)
  ctx.lineTo(CARD_WIDTH - 80, 540)
  ctx.stroke()
  ctx.globalAlpha = 1

  // 5. 歌单歌曲：序号 + 歌名 + 歌手，最多展示 8 首
  ctx.font = `600 28px ${FONT_FAMILY}`
  ctx.fillText('歌单歌曲', 80, 596)
  ctx.textAlign = 'right'
  ctx.globalAlpha = 0.55
  ctx.font = `400 24px ${FONT_FAMILY}`
  ctx.fillText(`共 ${songs.length} 首`, CARD_WIDTH - 80, 594)
  ctx.textAlign = 'left'
  ctx.globalAlpha = 1

  const songTop = 656
  const songGap = 62
  const rows = songs.slice(0, SONG_ROWS)
  if (!rows.length) {
    ctx.globalAlpha = 0.45
    ctx.font = `400 28px ${FONT_FAMILY}`
    ctx.fillText('歌单里还没有歌曲', 80, songTop + 20)
    ctx.globalAlpha = 1
  }
  rows.forEach((song, i) => {
    const y = songTop + i * songGap
    ctx.fillStyle = ink
    ctx.globalAlpha = 0.45
    ctx.font = `500 24px ${FONT_FAMILY}`
    ctx.fillText(String(i + 1).padStart(2, '0'), 80, y)
    ctx.globalAlpha = 0.92
    ctx.font = `400 30px ${FONT_FAMILY}`
    ctx.fillText(fitText(ctx, song.title || '未知歌曲', 560), 148, y)
    ctx.textAlign = 'right'
    ctx.globalAlpha = 0.55
    ctx.font = `400 24px ${FONT_FAMILY}`
    ctx.fillText(fitText(ctx, song.singer || '未知歌手', 270), CARD_WIDTH - 80, y)
    ctx.textAlign = 'left'
    ctx.globalAlpha = 1
  })

  if (songs.length > SONG_ROWS) {
    ctx.textAlign = 'center'
    ctx.globalAlpha = 0.45
    ctx.font = `400 24px ${FONT_FAMILY}`
    ctx.fillText(`还有 ${songs.length - SONG_ROWS} 首未展示`, CARD_WIDTH / 2, songTop + SONG_ROWS * songGap)
    ctx.textAlign = 'left'
    ctx.globalAlpha = 1
  }

  // 6. 底部：小二维码 + 网址文案横向并排，整体居中
  const footerY = 1344
  const qrImg = qrDataUrl ? await loadImage(qrDataUrl) : null
  if (qrImg) {
    const qrSize = 96
    const pad = 5
    const gap = 16
    const label = '扫码听歌单'

    ctx.font = `600 26px ${FONT_FAMILY}`
    const labelW = ctx.measureText(label).width
    ctx.font = `400 20px ${FONT_FAMILY}`
    const siteW = ctx.measureText(SITE).width
    const textW = Math.max(labelW, siteW)
    const groupW = qrSize + gap + textW
    const startX = (CARD_WIDTH - groupW) / 2
    const boxY = footerY - qrSize / 2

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

    const textX = startX + qrSize + gap
    ctx.textAlign = 'left'
    ctx.fillStyle = ink
    ctx.globalAlpha = 0.92
    ctx.font = `600 26px ${FONT_FAMILY}`
    ctx.fillText(label, textX, footerY - 2)
    ctx.font = `400 20px ${FONT_FAMILY}`
    ctx.fillText(SITE, textX, footerY + 26)
    ctx.globalAlpha = 1
  } else {
    ctx.textAlign = 'center'
    ctx.globalAlpha = 0.92
    ctx.fillStyle = ink
    ctx.font = `400 24px ${FONT_FAMILY}`
    ctx.fillText(`♪ ${SITE}`, CARD_WIDTH / 2, footerY)
    ctx.globalAlpha = 1
  }

  return canvas
}

function fileNameOf(playlist: PlaylistItem) {
  const raw = playlist.name || '歌单卡片'
  return `${raw.replace(/[\\/:*?"<>|]/g, '_').trim() || 'playlist-card'}.png`
}

/** 生成结果：dataURL 直接用于预览，文件名带歌单名称 */
export interface PlaylistCardResult {
  dataUrl: string
  filename: string
}

/**
 * 生成歌单卡片图片。
 * 同时生成歌单分享二维码烧入卡片，扫码可直达歌单；shareUrl 已存在时直接复用。
 */
export async function buildPlaylistCard(playlist: PlaylistItem, songs: Song[], shareUrl?: string): Promise<PlaylistCardResult> {
  let qrDataUrl = ''
  if (shareUrl) {
    qrDataUrl = await generateQrDataUrl(shareUrl)
  } else if (playlist.id) {
    qrDataUrl = await generateQrDataUrl(await getShareLink('playlist', playlist.id).catch(() => ''))
  }
  const canvas = await renderCard(playlist, songs, qrDataUrl)
  return { dataUrl: canvas.toDataURL('image/png'), filename: fileNameOf(playlist) }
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
export function canSharePlaylistCardImage(): boolean {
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
export async function sharePlaylistCardImage(result: PlaylistCardResult, playlist: PlaylistItem): Promise<boolean> {
  const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> }
  if (typeof nav.share !== 'function')
    return false
  const file = new File([dataUrlToBlob(result.dataUrl)], result.filename, { type: 'image/png' })
  try {
    await nav.share({ files: [file], title: playlist.name, text: playlist.name })
    return true
  } catch (err) {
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
export function savePlaylistCard(result: PlaylistCardResult) {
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
  showToast('歌单卡片已保存')
}
