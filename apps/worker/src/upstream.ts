
export function buildSongApiUrl(source, id) {
  switch (source) {
    case 'netease': {
      const rid = encodeURIComponent(id)
      return `https://api.qijieya.cn/meting/?type=song&id=${rid}`
    }
    case 'qq': {
      const rid = encodeURIComponent(id)
      return `https://tang.api.s01s.cn/music_open_api.php?mid=${rid}`
    }
    case 'mitu': {
      const rid = encodeURIComponent(id)
      return `https://www.qqmp3.vip/api/kw.php?rid=${rid}&type=json&level=exhigh&lrc=true`
    }
    case 'manboyy': {
      const rid = encodeURIComponent(id)
      return `https://www.manboyy.cc/api/music/getMusicInfoById?id=${rid}`
    }
    default:
      return ''
  }
}

/** 网易云 meting 解析失败时的备用 musicjx 解析 */
export function buildNeteaseSongFallbackUrl(id) {
  const rid = encodeURIComponent(id)
  return `https://musicjx.com/api/song?provider=netease&id=${rid}`
}

/**
 * 上游搜索接口地址映射
 * @returns {string} 不支持的 source 返回空串
 */
export function buildSearchApiUrl(source, keyword, page, num) {
  switch (source) {
    case 'netease': {
      const word = encodeURIComponent(keyword)
      const limit = Math.min(100, Math.max(1, Number(num) || 10))
      const offset = (Math.max(1, Number(page) || 1) - 1) * limit
      // 网易云官方云搜索：分页为真实 offset，limit 上限 100
      return `https://music.163.com/api/cloudsearch/pc?s=${word}&type=1&offset=${offset}&limit=${limit}`
    }
    case 'qq': {
      const word = encodeURIComponent(keyword)
      return `https://tang.api.s01s.cn/music_open_api.php?msg=${word}&type=json`
    }
    case 'mitu': {
      const word = encodeURIComponent(keyword)
      return `https://www.qqmp3.vip/api/songs.php?type=search&keyword=${word}`
    }
    case 'manboyy': {
      const word = encodeURIComponent(keyword)
      return `https://www.manboyy.cc/api/music/getMusicListByKeyword?keyword=${word}`
    }
    default:
      return ''
  }
}

/** 网易云官方搜索被风控（返回空/异常）时的兜底聚合接口 */
export function buildNeteaseSearchFallbackUrl(keyword, page, num) {
  const word = encodeURIComponent(keyword)
  return `https://api.vkeys.cn/v2/music/netease?word=${word}&page=${page}&num=${num}`
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

/**
 * 仅回源抓取歌词文本（播放时歌词缺失的兜底），失败返回空串。
 * 与入库流程中的歌词抓取逻辑保持一致，按播放源解析 LRC 文本。
 */
export async function fetchUpstreamLyric(source: string, id: string, noCache = false): Promise<string> {
  const apiUrl = buildSongApiUrl(source, id)
  if (!apiUrl)
    return ''
  const cacheOptions = noCache
    ? { cache: 'no-store' as const }
    : { cf: { cacheTtl: 60, cacheEverything: true } }
  try {
    const upstream: any = await fetch(apiUrl, {
      method: 'GET',
      headers: { 'User-Agent': UA, 'Referer': new URL(apiUrl).origin },
      ...cacheOptions,
    }).then(res => res.json()).catch(() => null)
    if (!upstream)
      return ''

    switch (source) {
      case 'netease': {
        // meting 主解析：lrc 字段是歌词 URL
        const lrcUrl = upstream?.[0]?.lrc
        if (lrcUrl) {
          const lrcRes = await fetch(lrcUrl, {
            method: 'GET',
            headers: { 'User-Agent': UA, 'Referer': new URL(lrcUrl).origin },
            ...cacheOptions,
          })
          const text = await lrcRes.text().catch(() => '')
          if (text)
            return text
        }
        // meting 没有或歌词拿不到 → musicjx 备用
        try {
          const fbRes = await fetch(buildNeteaseSongFallbackUrl(id), {
            headers: { 'User-Agent': UA },
            ...cacheOptions,
          })
          const fb: any = await fbRes.json()
          return fb?.song?.lyrics || ''
        } catch (_e) {
          return ''
        }
      }
      case 'qq':
        return upstream?.song_lyric || ''
      case 'mitu':
        return upstream?.data?.lrc || ''
      case 'manboyy': {
        // manboyy words 是 JSON 字符串：[{"time":"0.59","lineLyric":"..."}, ...]
        const rawWords = upstream?.words
        if (!rawWords)
          return ''
        try {
          const list = JSON.parse(rawWords)
          if (!Array.isArray(list))
            return ''
          return list.map((w: any) => {
            const t = Number(w?.time || 0)
            const m = Math.floor(t / 60)
            const s = (t % 60).toFixed(2).padStart(5, '0')
            return `[${String(m).padStart(2, '0')}:${s}]${w?.lineLyric || ''}`
          }).join('\n')
        } catch (_e) {
          return ''
        }
      }
      default:
        return ''
    }
  } catch (_e) {
    return ''
  }
}
