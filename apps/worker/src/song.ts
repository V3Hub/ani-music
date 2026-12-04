import { requireActiveUser } from './auth'
import { mapSongRow } from './db'
import { jsonResp } from './http'
import { decodeId, ID_KIND } from './id'
import { isSourceEnabled } from './source'
import { buildSongApiUrl, buildSongStreamUrl } from './upstream'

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
    `SELECT id, title, artist, cover_url, audio_url, lyric, album FROM songs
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
            const lrcRes = await fetch(upstream[0].lrc, {
              method: 'GET',
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': new URL(upstream[0].lrc).origin,
              },
              cf: { cacheTtl: 60, cacheEverything: true },
            })
            fetchLrc = await lrcRes.text().catch(() => null)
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
        }
      }
    } catch (fetchErr) {
      console.error('音源接口请求失败：', source, apiUrl, fetchErr)
    }
  }

  const insertResult = await DB.prepare(`
    INSERT INTO songs
    (title, artist, cover_url, audio_url, lyric, duration, album, genre, release_time, source_song_id, source)
    VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      String(title).trim(),
      String(singer).trim(),
      fetchPic,
      fetchLrc,
      duration,
      fetchAlbum,
      genre,
      releaseTime,
      String(id),
      String(source),
    )
    .run()

  // 播放地址依赖自增 id 的加密串，插入拿到 id 后再回填
  const songId = Number(insertResult.meta.last_row_id)
  const audioUrl = buildSongStreamUrl(songId)
  await DB.prepare('UPDATE songs SET audio_url = ? WHERE id = ?').bind(audioUrl, songId).run()

  const inserted = {
    id: songId,
    title: String(title).trim(),
    artist: String(singer).trim(),
    cover_url: fetchPic,
    audio_url: audioUrl,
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
      `SELECT id, title, artist, cover_url, audio_url, lyric, duration,
              album, genre, release_time, theme_color, source
       FROM songs WHERE id = ?`,
    ).bind(id).first()
    if (!meta?.id) {
      return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)
    }
    rememberSongMeta(id, meta)
  }

  // 禁用播放源的歌曲仍可展示（前端置灰），仅播放地址被拦截、播放时自动跳过
  const unavailable = !(await isSourceEnabled(DB, meta.source))

  // 2. 收藏状态与收藏数：实时查（随用户操作变化，不缓存）
  const favRow = await DB.prepare(
    `SELECT EXISTS(SELECT 1 FROM user_favorite WHERE user_id = ? AND song_id = ?) AS fav,
            (SELECT COUNT(*) FROM user_favorite WHERE song_id = ?) AS cnt`,
  ).bind(userId, id, id).first()

  const results = {
    ...meta,
    favorite: favRow?.fav ? 1 : 0,
    favorite_count: Number(favRow?.cnt) || 0,
  }
  return jsonResp({ code: 200, msg: '请求成功', data: mapSongRow(results, { withLyric: true, withFavorite: true, unavailable }) })
}

/** 规范化标签文本：压缩空白并限制长度，非法时返回空串 */
