/**
 * 歌词卡片 —— 把当前播放的封面、歌名与歌词画成一张图片分享出去。
 *
 * 画布固定 1080×1440（3:4，适合聊天与朋友圈），配色沿用歌曲主题色；
 * 封面按 CORS 方式加载，加载失败时只用主题色渐变，避免画布被污染。
 */
import type { Song } from '@/types/music'
import { reportSongShare } from '@/api/music'
import { fetchLyric } from '@/services/lyric-cache'
import { deriveBackgroundColor } from '@/services/theme-color'
import { copyText, getShareLink } from '@/utils/share'
import QRCode from 'qrcode'
import { showToast } from 'vant'

const CARD_WIDTH = 1080
const CARD_HEIGHT = 1440
const FONT_FAMILY = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
const SITE = 'music.ani.l.cd'
/** 歌词区展示的行数 */
const LYRIC_ROWS = 3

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

/** 加载封面；跨域图片没有 CORS 头时返回 null，卡片改用纯色背景 */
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
  const cover = song.pic ? await loadImage(toAbsolute(song.pic)) : null
  if (cover) {
    ctx.save()
    ctx.globalAlpha = 0.22
    drawCover(ctx, cover, 0, 0, CARD_WIDTH, CARD_HEIGHT)
    ctx.restore()
  }
  const veil = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT)
  veil.addColorStop(0, 'rgba(0, 0, 0, 0.18)')
  veil.addColorStop(0.5, 'rgba(0, 0, 0, 0.58)')
  veil.addColorStop(1, 'rgba(0, 0, 0, 0.8)')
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

  // 6. 底部二维码：扫码直达歌曲试听
  if (qrDataUrl) {
    const qrImg = await loadImage(qrDataUrl)
    if (qrImg) {
      const box = 230
      const boxX = (CARD_WIDTH - box) / 2
      const boxY = 1120
      ctx.save()
      roundedRectPath(ctx, boxX, boxY, box, box, 24)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.restore()
      ctx.save()
      roundedRectPath(ctx, boxX + 14, boxY + 14, box - 28, box - 28, 12)
      ctx.clip()
      drawCover(ctx, qrImg, boxX + 14, boxY + 14, box - 28, box - 28)
      ctx.restore()
    }
  }
  ctx.textAlign = 'center'
  ctx.globalAlpha = 0.9
  ctx.fillStyle = ink
  ctx.font = `600 30px ${FONT_FAMILY}`
  ctx.fillText('扫码试听这首歌', CARD_WIDTH / 2, 1382)
  ctx.globalAlpha = 0.5
  ctx.font = `400 24px ${FONT_FAMILY}`
  ctx.fillText(`♪ ${SITE}`, CARD_WIDTH / 2, 1414)
  ctx.globalAlpha = 1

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

/** 保存到本地：用 dataURL 直接触发下载，不依赖 blob URL 生命周期 */
export function saveLyricCard(result: LyricCardResult) {
  const link = document.createElement('a')
  link.href = result.dataUrl
  link.download = result.filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  showToast('歌词卡片已保存')
}

/** 复制歌词卡片对应的歌曲分享链接，成功后上报分享人数；shareUrl 已存在时直接复用 */
export async function copyLyricCardLink(song: Song, shareUrl?: string): Promise<boolean> {
  if (!song.id) {
    showToast('暂无可分享歌曲')
    return false
  }
  try {
    const url = shareUrl || await getShareLink('song', song.id)
    const text = `${song.title}${song.singer ? ` - ${song.singer}` : ''}\n${url}`
    const copied = await copyText(text)
    showToast(copied ? '分享链接已复制' : url)
    if (copied)
      reportSongShare(song.id).catch(() => {})
    return copied
  } catch {
    showToast('获取分享链接失败')
    return false
  }
}

/** 图文分享：图片 + 文案（含链接）一起调起系统分享；不支持或失败返回 false，由调用方回退保存；shareUrl 已存在时直接复用 */
export async function shareLyricCardImageText(result: LyricCardResult, song: Song, shareUrl?: string): Promise<boolean> {
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean
    share?: (data: { files: File[], title?: string, text?: string }) => Promise<void>
  }
  if (typeof nav.share !== 'function')
    return false
  const file = new File([dataUrlToBlob(result.dataUrl)], result.filename, { type: 'image/png' })
  if (nav.canShare && !nav.canShare({ files: [file] }))
    return false
  const url = shareUrl || (song.id ? await getShareLink('song', song.id).catch(() => '') : '')
  const text = `${song.title}${song.singer ? ` - ${song.singer}` : ''}${url ? `\n${url}` : ''}`
  try {
    await nav.share({ files: [file], title: song.title, text })
    if (song.id)
      reportSongShare(song.id).catch(() => {})
    return true
  } catch (err) {
    // 用户主动取消视为已完成，其他失败交给调用方回退
    return err instanceof Error && err.name === 'AbortError'
  }
}
