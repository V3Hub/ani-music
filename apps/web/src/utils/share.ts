import type { Song } from '@/types/music'
import { createShareToken, reportPlaylistShare, reportSongShare } from '@/api/music'
import { getDeviceType } from '@/utils/device'
import { showToast } from 'vant'

/** 分享链接固定使用线上站点域名 */
export const SHARE_ORIGIN = 'https://music.ani.l.cd'

/** 生成分享链接：https://music.ani.l.cd/song/<token> 或 /playlist/<token> */
export function buildShareUrl(type: 'song' | 'playlist', token: string) {
  return `${SHARE_ORIGIN}/${type}/${token}`
}

/** 生成可分享的完整链接（含 token） */
export async function getShareLink(type: 'song' | 'playlist', id: number | string): Promise<string> {
  const { token } = await createShareToken(type, id)
  return buildShareUrl(type, token)
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** 调起系统分享纯链接：把完整链接放进 text，兼容只读取文本的分享目标 */
async function nativeShareUrl(url: string): Promise<'shared' | 'cancelled' | 'unsupported'> {
  // 电脑端系统分享面板不可控且不会复制链接，统一走复制链接
  const deviceType = getDeviceType()
  if (deviceType === 'desktop' || deviceType === 'tv')
    return 'unsupported'
  const nav = navigator as Navigator & {
    share?: (data: { text?: string }) => Promise<void>
  }
  if (typeof nav.share !== 'function')
    return 'unsupported'
  try {
    await nav.share({ text: url })
    return 'shared'
  } catch (err) {
    // 用户主动取消：不提示成功、也不上报分享人数
    if (err instanceof Error && err.name === 'AbortError')
      return 'cancelled'
    return 'unsupported'
  }
}

/** 分享纯链接：能用系统分享就用系统分享，否则复制链接；返回 false 表示未完成分享 */
async function shareUrl(url: string): Promise<boolean> {
  const result = await nativeShareUrl(url)
  if (result === 'shared') {
    showToast('已分享')
    return true
  }
  if (result === 'cancelled')
    return false
  const copied = await copyText(url)
  showToast(copied ? '分享链接已复制' : url)
  return copied
}

/** 分享单曲：纯分享链接，成功后上报分享人数 */
export async function shareSong(song: Song | null | undefined): Promise<number | null> {
  if (!song?.id) {
    showToast('暂无可分享歌曲')
    return null
  }
  try {
    const url = await getShareLink('song', song.id)
    if (!(await shareUrl(url)))
      return null
    const { count } = await reportSongShare(song.id)
    return count
  } catch {
    showToast('分享失败，请稍后重试')
    return null
  }
}

/** 分享歌单：纯分享链接，成功后上报分享人数 */
export async function sharePlaylist(playlist: { id: string, name: string } | null | undefined): Promise<number | null> {
  if (!playlist?.id) {
    showToast('暂无可分享歌单')
    return null
  }
  try {
    const url = await getShareLink('playlist', playlist.id)
    if (!(await shareUrl(url)))
      return null
    const { count } = await reportPlaylistShare(playlist.id)
    return count
  } catch {
    showToast('分享失败，请稍后重试')
    return null
  }
}
