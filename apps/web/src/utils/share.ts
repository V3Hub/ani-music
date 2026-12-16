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

/** 调起系统文本分享（链接 + 文案），不支持时返回 false 交由调用方复制链接 */
async function nativeShareText(title: string, text: string, url?: string): Promise<boolean> {
  const nav = navigator as Navigator & {
    share?: (data: { title?: string, text?: string, url?: string }) => Promise<void>
  }
  if (typeof nav.share !== 'function')
    return false
  try {
    await nav.share({ title, text, url })
    return true
  } catch (err) {
    // 用户主动取消不算失败
    return err instanceof Error && err.name === 'AbortError'
  }
}

/** 分享单曲：优先系统分享「文案 + 链接」，否则复制链接；成功后上报分享人数 */
export async function shareSong(song: Song | null | undefined): Promise<number | null> {
  if (!song?.id) {
    showToast('暂无可分享歌曲')
    return null
  }
  try {
    const url = await getShareLink('song', song.id)
    const text = `${song.title}${song.singer ? ` - ${song.singer}` : ''}\n${url}`
    const shared = await nativeShareText(song.title, text, url)
    if (!shared) {
      const copied = await copyText(text)
      showToast(copied ? '分享链接已复制' : url)
      if (!copied)
        return null
    }
    else {
      showToast('已分享')
    }
    const { count } = await reportSongShare(song.id)
    return count
  } catch {
    showToast('分享失败，请稍后重试')
    return null
  }
}

/** 分享歌单：优先系统分享「文案 + 链接」，否则复制链接；成功后上报分享人数 */
export async function sharePlaylist(playlist: { id: string, name: string } | null | undefined): Promise<number | null> {
  if (!playlist?.id) {
    showToast('暂无可分享歌单')
    return null
  }
  try {
    const url = await getShareLink('playlist', playlist.id)
    const text = `${playlist.name}\n${url}`
    const shared = await nativeShareText(playlist.name, text, url)
    if (!shared) {
      const copied = await copyText(text)
      showToast(copied ? '分享链接已复制' : url)
      if (!copied)
        return null
    }
    else {
      showToast('已分享')
    }
    const { count } = await reportPlaylistShare(playlist.id)
    return count
  } catch {
    showToast('分享失败，请稍后重试')
    return null
  }
}
