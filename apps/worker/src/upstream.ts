import { encodeId, ID_KIND } from './id'

/** 本站播放直链前缀：audio 元素直接请求，免 token */
const SONG_STREAM_BASE = 'https://musapi.v3hub.site/api/song/stream'

/** 生成对外播放地址：路径携带加密后的歌曲 id，避免暴露真实 id 与上游参数 */
export function buildSongStreamUrl(songId: unknown) {
  return `${SONG_STREAM_BASE}/${encodeId(ID_KIND.song, songId)}`
}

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

/**
 * 数据库歌曲行 → 前端统一 Song 结构
 * 默认只返回列表所需的基础信息，不含歌词与收藏状态：
 * 歌词、收藏都在歌曲开始播放时通过 /api/song/detail 拉取
 * @param {object} item 查询结果行
 * @param {{ withLyric?: boolean, withFavorite?: boolean }} [options]
 */
