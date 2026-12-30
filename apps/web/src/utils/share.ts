import type { Song } from '@/types/music'
import { createShareToken, reportPlaylistShare, reportSongShare } from '@/api/music'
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

/** 调起系统分享纯链接；不支持时返回 false 交由调用方复制链接 */
async function nativeShareUrl(url: string): Promise<boolean> {
  const nav = navigator as Navigator & {
    share?: (data: { url?: string }) => Promise<void>
  }
  if (typeof nav.share !== 'function')
    return false
  try {
    await nav.share({ url })
    return true
  } catch (err) {
    // 用户主动取消不算失败
    return err instanceof Error && err.name === 'AbortError'
  }
}

/** 分享纯链接：能用系统分享就用系统分享，否则复制链接；返回 false 表示复制也失败 */
async function shareUrl(url: string): Promise<boolean> {
  if (await nativeShareUrl(url)) {
    showToast('已分享')
    return true
  }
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
