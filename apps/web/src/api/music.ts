/**
 * 音乐 API —— 推荐 / 收藏 / 播放记录 / 歌单 / 歌曲详情 / 搜索。
 *
 * 统一用 request 封装（axios）：
 *   - baseURL = VITE_API_BASE_URL
 *   - 自动携带 Bearer Token（来自 stores/user）
 *   - 响应 { code: 200, data } 由 unwrap 自动解包
 */
import type { AxiosRequestConfig } from 'axios'
import type { PlaybackSource } from '@/constants/player-ui'
import type { LyricLine, PlaylistItem, Song, SongComment } from '@/types/music'
import { request } from '@/utils/request'

/**
 * 解析 LRC 格式歌词为时间轴数组。
 * 支持 [mm:ss.xx] 时间戳；同一行多个时间戳会拆成多行。
 */
export function getLyricList(lrc?: string): LyricLine[] {
  if (!lrc)
    return []
  const lines = lrc.split(/\r?\n/)
  const result: LyricLine[] = []
  const timeReg = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g

  for (const line of lines) {
    const matches = [...line.matchAll(timeReg)]
    if (matches.length === 0)
      continue
    // 去掉时间标签与零宽字符；只有时间、没有内容的行属于脏数据，直接丢弃
    const text = line.replace(timeReg, '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
    if (!text)
      continue
    for (const m of matches) {
      const mm = Number(m[1])
      const ss = Number(m[2])
      const ms = m[3] ? Number(m[3].padEnd(3, '0')) / 1000 : 0
      const time = mm * 60 + ss + ms
      result.push({ time, txt: text })
    }
  }
  return result
}

/** 批量给歌曲挂载解析后的歌词（列表接口不再返回歌词，只有自带 lrc 时才解析） */
function attachLyrics<T extends { lrc?: string, lyricList?: LyricLine[] }>(list: T[]): T[] {
  list.forEach((item) => {
    if (item.lrc)
      item.lyricList = getLyricList(item.lrc)
  })
  return list
}

// ==================== 推荐 ====================

/**
 * 最热歌曲（听歌模式共用）
 * @param mode 听歌模式 / 场景标识，后端按模式调整热度排序：
 *   default 默认、familiar 熟悉、fresh 新鲜、library / emo / dj / sleep 场景
 * @param excludeIds 需要排除的歌曲 id：一轮 30 首播完后换新批次，避免重复
 */
export async function getRecommendList(mode = 'default', excludeIds: Array<number | string> = []): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/recommend/hot', {
    params: {
      mode,
      _t: Date.now(),
      ...(excludeIds.length ? { exclude: excludeIds.join(',') } : {}),
    },
  })
  return attachLyrics(data || [])
}

/**
 * 每日推荐 / 私人电台：按收藏、播放历史与歌曲标签生成。
 * 后端用当天日期做种子，同一天内多次请求顺序一致，跨天自动换一批。
 * 不传 limit 时由后端按会员等级给满（普通 30 / VIP 50 / SVIP 80）。
 */
export async function getDailyRecommend(limit?: number): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/recommend/daily', {
    params: { ...(limit ? { limit } : {}), _t: Date.now() },
  })
  return attachLyrics(data || [])
}

/** 排行榜类型：周榜 / 新歌榜 / 飙升榜 */
export type RankType = 'week' | 'new' | 'rising'

/**
 * 排行榜：周榜按近 7 天播放次数，新歌榜按入库时间，飙升榜按近 3 天收藏与播放增量。
 * 全局数据，后端缓存 5 分钟。
 */
export async function getRankList(type: RankType = 'week', limit = 30): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/recommend/rank', {
    params: { type, limit, _t: Date.now() },
  })
  return attachLyrics(data || [])
}

/**
 * 相似歌曲：后端按同歌手 / 同曲风 / 同标签在本地曲库打分，不走上游推荐接口。
 * 用作「相似电台」的续歌来源。
 */
export async function getSimilarSongs(id: number | string, limit = 20): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/song/similar', {
    params: { id, limit, _t: Date.now() },
  })
  return attachLyrics(data || [])
}

/** 听歌画像：由收藏与播放历史聚合出的常听歌手、曲风分布与标签 */
export interface ListenReport {
  favoriteCount: number
  historyCount: number
  topArtists: Array<{ name: string, count: number }>
  topGenres: Array<{ name: string, count: number, percent: number }>
  topTags: Array<{ name: string, count: number }>
}

export async function getListenReport(): Promise<ListenReport> {
  return request.get<ListenReport>('/api/user/listen-report')
}

/** 年度报告：来自按天聚合的播放统计（表按天累计，无需明细流水） */
export interface YearReport {
  year: number
  /** 全年总播放次数 */
  totalPlays: number
  /** 全年累计收听时长（秒） */
  totalSeconds: number
  /** 听过的不同歌曲数 */
  songCount: number
  /** 有播放的天数 */
  activeDays: number
  /** 当年新增收藏数 */
  favoriteCount: number
  topSongs: Array<{ id: string, title: string, artist: string, cover: string, plays: number }>
  topArtists: Array<{ name: string, plays: number }>
  topGenres: Array<{ name: string, plays: number, percent: number }>
  /** 12 个月的播放次数与时长，索引 0 为 1 月 */
  months: Array<{ month: number, plays: number, seconds: number }>
}

export async function getYearReport(year?: number): Promise<YearReport> {
  return request.get<YearReport>('/api/user/year-report', {
    params: year ? { year } : undefined,
  })
}

/** 上报收听时长：播放页按片段累计后批量提交，用于年度报告统计 */
export async function reportPlayDuration(songId: string, seconds: number) {
  await request.post('/api/playRecord/duration', { songId, seconds })
}

// ==================== 收藏 ====================

export async function getFavoriteList(): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/favorite/list')
  return attachLyrics(data || [])
}

export async function addSongToFavorite(songId: number | string): Promise<boolean> {
  try {
    await request.post('/api/favorite/add', { songId })
    return true
  } catch {
    return false
  }
}

export async function removeSongFromFavorite(songId: number | string): Promise<boolean> {
  try {
    await request.post('/api/favorite/remove', { songId })
    return true
  } catch {
    return false
  }
}

// ==================== 播放记录 ====================

export async function getPlayRecordList(): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/playRecord/list')
  return attachLyrics(data || [])
}

export async function addSongToPlayRecord(songId: number | string): Promise<boolean> {
  try {
    await request.post('/api/playRecord/add', { songId })
    return true
  } catch {
    return false
  }
}

export async function removeSongFromPlayRecord(songId: string): Promise<boolean> {
  try {
    await request.post('/api/playRecord/remove', { songId })
    return true
  } catch {
    return false
  }
}

// ==================== 歌单 ====================

export async function createPlaylist(name: string, desc: string): Promise<boolean> {
  try {
    await request.post('/api/playlist/create', { name, desc })
    return true
  } catch {
    return false
  }
}

/** 编辑歌单名称与描述（仅歌单拥有者） */
export async function updatePlaylist(id: string, name: string, desc: string): Promise<boolean> {
  try {
    await request.post('/api/playlist/update', { id, name, desc })
    return true
  } catch {
    return false
  }
}

/** 从网易云歌单链接导入：后端解析并批量入库，返回新建歌单 */
export async function importNeteasePlaylist(url: string): Promise<{ id: string, name: string, count: number }> {
  return request.post<{ id: string, name: string, count: number }>('/api/playlist/import', { url })
}

export async function createSubPlaylist(id: number | string): Promise<boolean> {
  try {
    await request.post('/api/subPlaylist/create', { id })
    return true
  } catch {
    return false
  }
}

export async function getPlaylistOwner(): Promise<PlaylistItem[]> {
  return request.get<PlaylistItem[]>('/api/playlist/owner')
}

export async function getPlaylistDetail(id: number | string): Promise<Song[]> {
  const data = await request.get<Song[]>('/api/playlist/detail', { params: { id } })
  return attachLyrics(data || [])
}

/** 添加到歌单：existed 表示歌曲本来就在该歌单中 */
export async function addSongToPlaylist(id: string, playlistId: string): Promise<{ ok: boolean, existed: boolean }> {
  try {
    const data = await request.post<{ existed?: boolean } | null>('/api/playlist/add-song', { id, playlistId })
    return { ok: true, existed: !!data?.existed }
  } catch {
    return { ok: false, existed: false }
  }
}

export async function removeSongFromPlaylist(id: string, playlistId: string): Promise<boolean> {
  try {
    await request.post('/api/playlist/remove-song', { id, playlistId })
    return true
  } catch {
    return false
  }
}

/** 歌单拥有者手动调整歌曲顺序，list 为调整后的完整歌曲数组 */
export async function sortPlaylistSongs(playlistId: string, list: Song[]): Promise<void> {
  await request.post('/api/playlist/sort-song', {
    playlistId,
    list: list.map(song => ({ id: song.id })),
  })
}

export async function deletePlaylist(id: string): Promise<boolean> {
  try {
    await request.post('/api/playlist/delete', { id })
    return true
  } catch {
    return false
  }
}

export async function deleteSubPlaylist(id: string): Promise<boolean> {
  try {
    await request.post('/api/subPlaylist/delete', { id })
    return true
  } catch {
    return false
  }
}

// ==================== 发现 ====================

export async function getPlaylistDiscover(): Promise<PlaylistItem[]> {
  return request.get<PlaylistItem[]>('/api/playlist/discover')
}

/** 搜索歌单（仅按歌单名称匹配） */
export async function searchPlaylists(keyword: string): Promise<PlaylistItem[]> {
  return request.get<PlaylistItem[]>('/api/playlist/search', { params: { keyword } })
}

/** 获取单个歌单信息（分享链接打开时使用） */
export async function getPlaylistInfo(id: number | string): Promise<PlaylistItem> {
  return request.get<PlaylistItem>('/api/playlist/info', { params: { id } })
}

/** 生成分享 token（加密后的 id，避免通过数字顺序刷取） */
export async function createShareToken(type: 'song' | 'playlist', id: number | string): Promise<{ token: string }> {
  return request.get<{ token: string }>('/api/share/token', { params: { type, id } })
}

/** 解析分享 token */
export async function resolveShareToken(token: string): Promise<{ type: 'song' | 'playlist', id: string }> {
  return request.get<{ type: 'song' | 'playlist', id: string }>('/api/share/resolve', { params: { token } })
}

/** 查询歌曲分享人数 */
export async function getSongShareCount(id: number | string): Promise<{ count: number }> {
  return request.get<{ count: number }>('/api/song/share', { params: { id } })
}

/** 记录一次分享，返回最新分享人数 */
export async function reportSongShare(id: number | string): Promise<{ count: number }> {
  return request.post<{ count: number }>('/api/song/share', { id })
}

/** 查询歌单分享人数 */
export async function getPlaylistShareCount(id: number | string): Promise<{ count: number }> {
  return request.get<{ count: number }>('/api/playlist/share', { params: { id } })
}

/** 记录一次歌单分享，返回最新分享人数 */
export async function reportPlaylistShare(id: number | string): Promise<{ count: number }> {
  return request.post<{ count: number }>('/api/playlist/share', { id })
}

// ==================== 评论 ====================

/** 评论列表；传 parentId 时返回该顶层评论下的回复 */
export async function getSongComments(params: {
  songId: number | string
  parentId?: string
  sort?: 'default' | 'latest'
  page?: number
  pageSize?: number
}): Promise<SongComment[]> {
  return request.get<SongComment[]>('/api/song/comment', { params })
}

/** 歌曲评论总数（含回复） */
export async function getSongCommentCount(songId: number | string): Promise<{ count: number }> {
  return request.get<{ count: number }>('/api/song/comment/count', { params: { songId } })
}

/** 发布评论 / 回复 */
export async function addSongComment(payload: {
  songId: number | string
  content: string
  parentId?: string
}): Promise<SongComment> {
  return request.post<SongComment>('/api/song/comment', payload)
}

/** 点赞 / 取消点赞 */
export async function toggleCommentLike(id: string): Promise<{ liked: boolean, likeCount: number }> {
  return request.post<{ liked: boolean, likeCount: number }>('/api/song/comment/like', { id })
}

/** 删除自己的评论（连同回复），返回删除条数 */
export async function deleteSongComment(id: string): Promise<{ count: number }> {
  return request.post<{ count: number }>('/api/song/comment/delete', { id })
}

// ==================== 歌曲 ====================

export async function getSongDetail(id: number | string): Promise<Song> {
  return request.get<Song>('/api/song/detail', { params: { id } })
}

/** 获取需登录态解析的上游音频直连地址；config 可透传 signal（取消）/ _silent（静默）等 */
export async function getSongDirectUrl(id: number | string, config?: AxiosRequestConfig): Promise<{ url: string }> {
  return request.get<{ url: string }>('/api/song/direct-url', { params: { id }, ...config })
}

/** 后端解析出的封面主题色（worker 内自行解码图片，无第三方依赖） */
export interface SongThemeColor {
  id: string
  pic: string
  color: string
  rgb: [number, number, number]
  /** true 表示取色失败、返回的是兜底调色板颜色 */
  fallback: boolean
}

/** 取歌曲封面主题色；失败返回 null，由调用方自行兜底 */
export async function getSongThemeColor(id: string | number): Promise<SongThemeColor | null> {
  try {
    // 后端需要下载并解码封面，放宽超时避免慢图被前端提前中断
    return await request.get<SongThemeColor>('/api/song/theme-color', { params: { id }, timeout: 20000 })
  } catch {
    return null
  }
}

/**
 * 上报歌曲缺失的元信息（总时长）
 * 后端只在字段为空时补写，失败静默，不影响播放；主题色由后端统一处理
 */
export async function reportSongMeta(
  id: number | string,
  meta: { duration?: number },
): Promise<boolean> {
  try {
    await request.post('/api/song/meta', { id, ...meta })
    return true
  } catch {
    return false
  }
}

/**
 * 上报浏览器端提取的封面主题色（后端无法解码 WebP 等格式时的兜底）。
 * 后端会归一化到内置调色板并入库，返回归一化后的颜色；失败返回空串。
 */
export async function reportSongThemeColor(id: number | string, themeColor: string): Promise<string> {
  try {
    const data = await request.post<{ themeColor?: string }>(
      '/api/song/meta',
      { id, themeColor },
      { _silent: true } as AxiosRequestConfig,
    )
    return data?.themeColor || ''
  } catch {
    return ''
  }
}

/**
 * VIP 补充歌曲未知信息（曲风 / 发行时间）
 * 后端仅允许 VIP 且只在字段为空时写入，失败会抛错（由 request 统一提示）
 */
export async function updateSongExtra(
  id: number | string,
  payload: { genre?: string, releaseTime?: string },
): Promise<boolean> {
  await request.post('/api/song/meta', { id, ...payload })
  return true
}

/** 歌词：播放时按需拉取，与歌曲详情分离 */
export async function getSongLyric(id: number | string): Promise<string> {
  try {
    const data = await request.get<{ lrc: string }>('/api/song/lyric', { params: { id } })
    return data?.lrc || ''
  } catch (err) {
    console.warn('[music] getSongLyric 失败', err)
    return ''
  }
}

/** 保存矫正后的歌词 */
export async function saveSongLyric(id: number | string, lrc: string): Promise<string> {
  const data = await request.post<{ lrc: string }>('/api/song/lyric', { id, lrc })
  return data?.lrc || lrc
}

/** 远程重新拉取歌词并覆盖当前歌词 */
export async function refetchSongLyric(id: number | string): Promise<string> {
  const data = await request.post<{ lrc: string }>('/api/song/lyric/refetch', { id })
  return data?.lrc || ''
}

/** 歌曲互动统计：仅详情页使用，与高频的歌曲详情接口分离 */
export interface SongStats {
  /** 听过的去重用户数 */
  listenerCount: number
  /** 被分享次数 */
  shareCount: number
  /** 评论数 */
  commentCount: number
  /** 被收录进歌单次数 */
  playlistCount: number
}

export async function getSongStats(id: number | string): Promise<SongStats> {
  return request.get<SongStats>('/api/song/stats', { params: { id } })
}

export async function addSearchSong(item: Song): Promise<Song> {
  const data = await request.post<Song>('/api/song/add', item)
  return data
}

/** 播放失败上报：后端按播放源统计，短时间内多首不同歌曲失败会自动禁用该源 */
export async function reportPlayFail(id: number | string) {
  try {
    await request.post('/api/song/play-fail', { id })
  } catch {
    // 上报失败不影响播放
  }
}

// ==================== 搜索 ====================

/** 热门搜索词（后端按近 30 天搜索次数统计） */
export async function getHotKeywords(limit = 10): Promise<string[]> {
  try {
    const data = await request.get<Array<{ keyword: string, count: number }>>('/api/search/hot', {
      params: { limit, _t: Date.now() },
    })
    return (data || []).map(item => item.keyword).filter(Boolean)
  } catch {
    return []
  }
}

export async function searchMusic(
  keyword: string,
  source: PlaybackSource,
  page = 1,
  num = 10,
): Promise<Song[]> {
  try {
    const data = await request.get<Song[]>('/api/music/search', {
      params: { keyword: keyword.trim(), source, page, num },
    })
    return data || []
  } catch (e) {
    console.error('音乐搜索失败:', e)
    return []
  }
}

// ==================== 兼容别名（供其他模块调用） ====================

/** fetchSongs 等价于 getRecommendList */
export const fetchSongs = getRecommendList

/** 搜索歌曲，按当前播放源请求对应音源；默认每页 10 条 */
export async function searchSongs(
  keyword: string,
  source: PlaybackSource = 'netease',
  page = 1,
  num = 10,
): Promise<Song[]> {
  return searchMusic(keyword, source, page, num)
}
