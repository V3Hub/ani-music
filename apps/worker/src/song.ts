import { requireActiveUser } from './auth'
import { b2GetText, b2PutText, isValidObjectKey } from './b2'
import { mapSongRow, normalizeCoverUrl, normalizeGenre } from './db'
import { jsonResp } from './http'
import { decodeId, ID_KIND } from './id'
import { isSourceEnabled } from './source'
import { buildNeteaseSongFallbackUrl, buildSongApiUrl, fetchUpstreamLyric } from './upstream'

/** 歌曲元信息缓存：Worker 实例级，按 songId 存，TTL 10 分钟（歌曲入库后元信息几乎不变） */
const SONG_META_TTL = 10 * 60 * 1000
const SONG_META_MAX = 2000
const songMetaCache = new Map<number, { row: any, expireAt: number }>()

function rememberSongMeta(id: number, row: any) {
  if (songMetaCache.size >= SONG_META_MAX) songMetaCache.clear()
  songMetaCache.set(id, { row, expireAt: Date.now() + SONG_META_TTL })
}

function getSongMeta(id: number): any | null {
  const cached = songMetaCache.get(id)
  if (!cached) return null
  if (cached.expireAt <= Date.now()) {
    songMetaCache.delete(id)
    return null
  }
  return cached.row
}

/** 歌曲元信息被修改后清掉实例缓存，避免详情页继续返回旧数据 */
export function invalidateSongMeta(id: number) {
  songMetaCache.delete(id)
}

/** 歌词缓存键：按 (歌手, 歌名) 归一，同名同歌手跨播放源共享同一份缓存 */
function lyricCacheKey(artist: string, title: string) {
  return `${artist}\u0000${title}`
}

const LYRIC_MAX_LENGTH = 100000

/**
 * 按当前歌曲上游拉取歌词；失败时尝试同名同歌手的其他播放源。
 * @param noCache 远程重新拉取时绕过上游缓存
 */
async function fetchLyricFromSongSources(env, song: any, artist: string, title: string, noCache = false) {
  const candidates: Array<{ source: string, id: string }> = []
  const seen = new Set<string>()
  const add = (source: any, id: any) => {
    const s = String(source || '').trim()
    const sid = String(id || '').trim()
    if (!s || !sid)
      return
    const key = `${s}\u0000${sid}`
    if (seen.has(key))
      return
    seen.add(key)
    candidates.push({ source: s, id: sid })
  }
  add(song?.source, song?.source_song_id)
  if (artist && title) {
    const rows = await env.DB.prepare(
      `SELECT source, source_song_id FROM songs
       WHERE TRIM(artist) = ? AND TRIM(title) = ?
         AND source IS NOT NULL AND source != ''
         AND source_song_id IS NOT NULL AND source_song_id != ''
       ORDER BY id ASC LIMIT 12`,
    ).bind(artist, title).all()
    for (const row of rows.results || [])
      add(row.source, row.source_song_id)
  }
  for (const candidate of candidates) {
    const lrc = String(await fetchUpstreamLyric(candidate.source, candidate.id, noCache) || '').trim()
    if (lrc)
      return lrc
  }
  return ''
}

/** 保存歌词并写入 (artist, title) 唯一记录，同时清理实例级缓存 */
async function saveSongLyricRow(env, artist: string, title: string, lrc: string) {
  const lyricKey = await b2PutText(env, 'lyric', lrc, '.lrc')
  await env.DB.prepare(
    `INSERT INTO song_lyric (artist, title, lyric) VALUES (?, ?, ?)
     ON CONFLICT(artist, title) DO UPDATE SET lyric = excluded.lyric, updated_at = DATETIME('now')`,
  ).bind(artist, title, lyricKey || lrc).run()
  songLyricCache.delete(lyricCacheKey(artist, title))
}

export async function handleUpsertSong(request, env) {
  const body = await request.json().catch(() => ({}))
  const { lrc = '', pic = '', singer = '', title = '', source = '', id = '', album = '' } = body
  if (!source || !String(title).trim()) {
    return jsonResp({ code: 400, msg: 'source、title 不能为空' })
  }
  const DB = env.DB

  // 管理员已禁用的播放源不再接受入库
  if (!(await isSourceEnabled(DB, source))) {
    return jsonResp({ code: 400, msg: '该播放源已停用' })
  }

  // 已入库直接复用（同一上游 id 可能出现在不同音源，按播放源区分）
  const existRow = await DB.prepare(
    `SELECT id, title, artist, cover_url, album, duration, genre, release_time, theme_color, source FROM songs
     WHERE source_song_id = ? AND (source = ? OR source IS NULL OR source = '')`,
  )
    .bind(String(id), String(source))
    .first()
  if (existRow?.id) {
    return jsonResp({ code: 200, msg: '请求成功', data: mapSongRow(existRow) })
  }

  // 首次入库：回源补全元信息（失败则沿用请求参数）
  const apiUrl = buildSongApiUrl(source, id)
  let fetchLrc = lrc
  let fetchPic = pic
  let duration = 0
  let fetchAlbum = album
  let genre = ''
  let releaseTime = null
  if (apiUrl) {
    try {
      const upstream: any = await fetch(apiUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Referer': new URL(apiUrl).origin,
        },
        cf: { cacheTtl: 60, cacheEverything: true },
      })
        .then(res => res.json())
        .catch(() => null)
      if (upstream) {
        switch (source) {
          case 'netease': {
            // meting 主解析：lrc 字段是歌词 URL
            const lrcUrl = upstream?.[0]?.lrc
            if (lrcUrl) {
              const lrcRes = await fetch(lrcUrl, {
                method: 'GET',
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                  'Referer': new URL(lrcUrl).origin,
                },
                cf: { cacheTtl: 60, cacheEverything: true },
              })
              fetchLrc = await lrcRes.text().catch(() => null)
            }
            // meting 没有或歌词拿不到 → musicjx 备用（直接返回 LRC 文本）
            if (!fetchLrc) {
              try {
                const fbRes = await fetch(buildNeteaseSongFallbackUrl(id), {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                  },
                  cf: { cacheTtl: 60, cacheEverything: true },
                })
                const fb: any = await fbRes.json()
                fetchLrc = fb?.song?.lyrics || ''
                fetchPic = fetchPic || fb?.song?.cover || ''
                fetchAlbum = fetchAlbum || fb?.song?.album || ''
              } catch (_e) { /* 备用也失败则沿用空 */ }
            }
            // meting 不返回时长：用网易详情接口补齐，避免落库成 0
            try {
              const detailRes = await fetch(
                `https://music.163.com/api/song/detail?ids=[${id}]`,
                {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Referer': 'https://music.163.com/',
                  },
                  cf: { cacheTtl: 3600, cacheEverything: true },
                },
              )
              const detail: any = await detailRes.json()
              const ms = Number(detail?.songs?.[0]?.duration || 0)
              if (ms > 0) duration = Math.round(ms / 1000)
            } catch (_e) { /* 详情失败则时长保持 0（未知） */ }
            break
          }
          case 'qq':
            fetchPic = upstream?.album_pic
            fetchLrc = upstream?.song_lyric
            duration = Number(upstream?.song_play_time || 0)
            fetchAlbum = upstream?.album_name || ''
            genre = upstream?.genre || ''
            releaseTime = upstream?.public_time || null
            break
          case 'mitu':
            fetchLrc = upstream?.data?.lrc
            break
          case 'manboyy': {
            // manboyy words 是 JSON 字符串：[{"time":"0.59","lineLyric":"..."}, ...]
            const rawWords = upstream?.words
            if (rawWords) {
              try {
                const list = JSON.parse(rawWords)
                if (Array.isArray(list)) {
                  fetchLrc = list.map((w: any) => {
                    const t = Number(w?.time || 0)
                    const m = Math.floor(t / 60)
                    const s = (t % 60).toFixed(2).padStart(5, '0')
                    return `[${String(m).padStart(2, '0')}:${s}]${w?.lineLyric || ''}`
                  }).join('\n')
                }
              } catch (_e) { /* 格式不对则跳过 */ }
            }
            fetchPic = upstream?.img || fetchPic
            duration = Number(upstream?.duration || 0)
            break
          }
        }
      }
    } catch (fetchErr) {
      console.error('音源接口请求失败：', source, apiUrl, fetchErr)
    }
  }

  const normalizedPic = normalizeCoverUrl(fetchPic)
  const insertResult = await DB.prepare(`
    INSERT INTO songs
    (title, artist, cover_url, duration, album, genre, release_time, source_song_id, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      String(title).trim(),
      String(singer).trim(),
      normalizedPic,
      duration,
      fetchAlbum,
      normalizeGenre(genre),
      releaseTime,
      String(id),
      String(source),
    )
    .run()

  const songId = Number(insertResult.meta.last_row_id)
  // 歌词按 (歌手, 歌名) 唯一存储：同名同歌手跨播放源只存一份，忽略播放源差异
  const artist = String(singer).trim()
  const titleTrimmed = String(title).trim()
  if (fetchLrc && artist && titleTrimmed) {
    // 已有歌词直接复用，避免重复上传 B2 与覆盖
    const existing = await DB.prepare(
      'SELECT 1 AS x FROM song_lyric WHERE artist = ? AND title = ?',
    ).bind(artist, titleTrimmed).first()
    if (!existing) {
      const lyricKey = await b2PutText(env, 'lyric', fetchLrc, '.lrc')
      await DB.prepare(
        `INSERT INTO song_lyric (artist, title, lyric) VALUES (?, ?, ?)
         ON CONFLICT(artist, title) DO NOTHING`,
      ).bind(artist, titleTrimmed, lyricKey || fetchLrc).run()
    }
  }
  const inserted = {
    id: songId,
    title: String(title).trim(),
    artist: String(singer).trim(),
    cover_url: normalizedPic,
    lyric: fetchLrc,
    duration,
    album: fetchAlbum,
    publish_time: releaseTime,
  }
  return jsonResp({ code: 200, msg: '请求成功', data: mapSongRow(inserted) })
}

/**
 * 听歌模式排序策略：切换模式时前端会带着 mode 重新请求热门推荐，
 * 这里按模式调整「最热歌曲」的打分，让榜单与听歌模式联动。
 *  - default：默认热度榜，听过的歌降权
 *  - familiar：熟悉模式，收藏 / 常听歌手加权，听过的歌不再降权
 *  - fresh：新鲜模式，听过的歌重罚，新歌与新鲜度加权
 *  - library / emo / dj / sleep：在热度基础上偏好对应曲风
 */
export async function handleGetSongDetail(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const url = new URL(request.url)
  const id = decodeId(ID_KIND.song, url.searchParams.get('id'))
  if (!id) {
    return jsonResp({ code: 400, msg: '资源不存在' })
  }
  const DB = env.DB

  // 1. 歌曲元信息：命中缓存直接用，未命中查库并回填（不含收藏状态）
  let meta = getSongMeta(id)
  if (!meta) {
    meta = await DB.prepare(
      `SELECT id, title, artist, cover_url, duration,
              album, genre, release_time, theme_color, source, create_time
       FROM songs WHERE id = ?`,
    ).bind(id).first()
    if (!meta?.id) {
      return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)
    }
    rememberSongMeta(id, meta)
  }

  // 禁用播放源的歌曲仍可展示（前端置灰），仅播放地址被拦截、播放时自动跳过
  const unavailable = !(await isSourceEnabled(DB, meta.source))

  // 2. 收藏状态：随用户操作变化，实时查（歌词与统计已拆分到独立接口）
  const favRow = await DB.prepare(
    `SELECT EXISTS(SELECT 1 FROM user_song_state WHERE user_id = ? AND song_id = ? AND favorite = 1) AS fav,
            (SELECT COUNT(*) FROM user_song_state WHERE song_id = ? AND favorite = 1) AS cnt`,
  ).bind(userId, id, id).first()

  const results = {
    ...meta,
    favorite: favRow?.fav ? 1 : 0,
    favorite_count: Number(favRow?.cnt) || 0,
  }
  const data = mapSongRow(results, { withFavorite: true, unavailable })
  // 详情页额外展示的元信息：播放源、曲风、发行时间、入库时间
  data.source = meta.source || ''
  data.genre = meta.genre || ''
  data.releaseTime = meta.release_time || ''
  data.createTime = meta.create_time || ''
  return jsonResp({ code: 200, msg: '请求成功', data })
}

/** 歌词缓存：实例级 30 分钟，按 (歌手, 歌名) 缓存，同名同歌手跨播放源共享 */
const SONG_LYRIC_TTL = 30 * 60 * 1000
const SONG_LYRIC_MAX = 1000
const songLyricCache = new Map<string, { lyric: string, expireAt: number }>()

/** 歌词 GET /api/song/lyric?id=xx（从歌曲详情拆出，仅播放时按需拉取） */
export async function handleGetSongLyric(request, env) {
  const id = decodeId(ID_KIND.song, new URL(request.url).searchParams.get('id'))
  if (!id)
    return jsonResp({ code: 400, msg: '资源不存在' })

  // 先取 (歌手, 歌名)，歌词缓存按该键共享，命中即返回、跳过读库与 B2
  const song = await env.DB.prepare(
    'SELECT id, artist, title, source, source_song_id FROM songs WHERE id = ?',
  ).bind(id).first()
  if (!song)
    return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)

  // (歌手, 歌名) 统一 trim 后匹配，避免历史数据前后空格导致查不到歌词
  const artist = String(song.artist || '').trim()
  const title = String(song.title || '').trim()
  const key = lyricCacheKey(artist, title)
  const cached = songLyricCache.get(key)
  if (cached && cached.expireAt > Date.now())
    return jsonResp({ code: 200, data: { lrc: cached.lyric } })

  const lrow = await env.DB.prepare(
    'SELECT lyric FROM song_lyric WHERE artist = ? AND title = ?',
  ).bind(artist, title).first()
  let lyric = lrow?.lyric || ''

  // 先解析 B2 对象键为真实歌词；对象丢失 / 读取失败按无词处理
  if (isValidObjectKey(lyric)) {
    const text = await b2GetText(env, lyric, SONG_LYRIC_TTL / 1000)
    if (text != null)
      lyric = text
    else
      lyric = ''
  }

  // 歌词缺失（无记录 / 首次抓取失败 / B2 对象丢失）时回源补抓一次并落库
  // 当前播放源拿不到歌词时，会继续尝试同名同歌手的其他播放源
  if (!lyric && artist && title) {
    const fetched = await fetchLyricFromSongSources(env, song, artist, title)
    if (fetched) {
      await saveSongLyricRow(env, artist, title, fetched)
      lyric = fetched
    }
  }
  if (songLyricCache.size >= SONG_LYRIC_MAX)
    songLyricCache.clear()
  songLyricCache.set(key, { lyric, expireAt: Date.now() + SONG_LYRIC_TTL })
  return jsonResp({ code: 200, data: { lrc: lyric } })
}

/** 保存矫正后的歌词 POST /api/song/lyric */
export async function handleSaveSongLyric(request, env) {
  const { errResp } = await requireActiveUser(request, env)
  if (errResp)
    return errResp
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.song, body.id)
  if (!id)
    return jsonResp({ code: 400, msg: 'id不能为空' })
  const lrc = typeof body.lrc === 'string' ? body.lrc.trim() : ''
  if (!lrc)
    return jsonResp({ code: 400, msg: '歌词内容不能为空' })
  if (lrc.length > LYRIC_MAX_LENGTH)
    return jsonResp({ code: 400, msg: '歌词内容过长' })
  const song = await env.DB.prepare(
    'SELECT id, artist, title FROM songs WHERE id = ?',
  ).bind(id).first()
  if (!song)
    return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)
  const artist = String(song.artist || '').trim()
  const title = String(song.title || '').trim()
  if (!artist || !title)
    return jsonResp({ code: 400, msg: '歌曲信息不完整，无法保存歌词' })
  await saveSongLyricRow(env, artist, title, lrc)
  return jsonResp({ code: 200, msg: '歌词已保存', data: { lrc } })
}

/** 远程重新拉取歌词并覆盖 POST /api/song/lyric/refetch */
export async function handleRefetchSongLyric(request, env) {
  const { errResp } = await requireActiveUser(request, env)
  if (errResp)
    return errResp
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.song, body.id)
  if (!id)
    return jsonResp({ code: 400, msg: 'id不能为空' })
  const song = await env.DB.prepare(
    'SELECT id, artist, title, source, source_song_id FROM songs WHERE id = ?',
  ).bind(id).first()
  if (!song)
    return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)
  const artist = String(song.artist || '').trim()
  const title = String(song.title || '').trim()
  if (!artist || !title)
    return jsonResp({ code: 400, msg: '歌曲信息不完整，无法保存歌词' })
  if (!song.source && !song.source_song_id) {
    const other = await env.DB.prepare(
      `SELECT 1 AS x FROM songs
       WHERE TRIM(artist) = ? AND TRIM(title) = ?
         AND source IS NOT NULL AND source != ''
         AND source_song_id IS NOT NULL AND source_song_id != ''
       LIMIT 1`,
    ).bind(artist, title).first()
    if (!other)
      return jsonResp({ code: 400, msg: '该歌曲缺少上游信息，无法重新拉取歌词' })
  }
  const fetched = await fetchLyricFromSongSources(env, song, artist, title, true)
  if (!fetched)
    return jsonResp({ code: 400, msg: '当前播放源及其他同名同歌手播放源均未拉取到可用歌词' })
  if (fetched.length > LYRIC_MAX_LENGTH)
    return jsonResp({ code: 400, msg: '歌词内容过长' })
  await saveSongLyricRow(env, artist, title, fetched)
  return jsonResp({ code: 200, msg: '歌词已重新拉取并覆盖', data: { lrc: fetched } })
}

/** 歌曲互动统计 GET /api/song/stats?id=xx（从歌曲详情拆出，仅详情页使用） */
export async function handleGetSongStats(request, env) {
  const id = decodeId(ID_KIND.song, new URL(request.url).searchParams.get('id'))
  if (!id)
    return jsonResp({ code: 400, msg: '资源不存在' })
  const DB = env.DB
  const [playRow, shareRow, commentRow, playlistRow] = await Promise.all([
    // 听过人数按去重用户数统计；播放记录每个用户同一首歌只保留一条
    DB.prepare(
      'SELECT COUNT(DISTINCT user_id) AS users FROM user_song_state WHERE song_id = ? AND play_sort > 0',
    ).bind(id).first(),
    DB.prepare(
      'SELECT COUNT(*) AS cnt FROM share_user WHERE target_type = \'song\' AND target_id = ?',
    ).bind(id).first(),
    DB.prepare('SELECT COUNT(*) AS cnt FROM song_comment WHERE song_id = ?').bind(id).first(),
    DB.prepare('SELECT COUNT(*) AS cnt FROM playlist_song WHERE song_id = ?').bind(id).first(),
  ])
  return jsonResp({
    code: 200,
    data: {
      listenerCount: Number(playRow?.users) || 0,
      shareCount: Number(shareRow?.cnt) || 0,
      commentCount: Number(commentRow?.cnt) || 0,
      playlistCount: Number(playlistRow?.cnt) || 0,
    },
  })
}

/** 规范化标签文本：压缩空白并限制长度，非法时返回空串 */
