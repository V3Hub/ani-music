import { requireActiveUser } from './auth'
import { mapSongRow } from './db'
import { jsonResp } from './http'
import { decodeId, ID_KIND } from './id'
import { buildSongApiUrl, buildSongStreamUrl, parseSourceFromAudioUrl } from './upstream'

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
  const fetchPic = pic
  const duration = 0
  const fetchAlbum = album
  const genre = ''
  const releaseTime = null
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
 * 临时：把历史歌曲播放地址迁移为「路径加密 id」格式，并回填播放源
 * GET /api/admin/song/stream-migrate?offset=0（免鉴权，迁移完成后删除）
 * 每次最多处理 1000 条，nextOffset 为 null 表示全部完成；可重复调用（幂等）
 */
export async function handleAdminMigrateSongStreams(request, env) {
  const DB = env.DB
  // 兼容还没手动执行 ALTER 的环境；列已存在时报错忽略
  try {
    await DB.prepare('ALTER TABLE songs ADD COLUMN source TEXT').run()
  } catch {}

  const offset = Math.max(0, Number(new URL(request.url).searchParams.get('offset')) || 0)
  const PAGE = 100
  const MAX_ROWS = 1000
  let scanned = 0
  let updated = 0
  let cursor = offset
  while (scanned < MAX_ROWS) {
    const { results } = await DB.prepare(
      'SELECT id, audio_url, source FROM songs ORDER BY id LIMIT ? OFFSET ?',
    ).bind(PAGE, cursor).all()
    const rows = results || []
    if (!rows.length)
      return jsonResp({ code: 200, msg: '迁移完成', data: { scanned, updated, nextOffset: null } })
    const batch = []
    for (const row of rows) {
      const source = row.source || parseSourceFromAudioUrl(row.audio_url)
      const audioUrl = buildSongStreamUrl(row.id)
      if (row.audio_url === audioUrl && row.source === source)
        continue
      batch.push(
        DB.prepare('UPDATE songs SET source = ?, audio_url = ? WHERE id = ?')
          .bind(source || '', audioUrl, row.id),
      )
      updated += 1
    }
    if (batch.length)
      await DB.batch(batch)
    scanned += rows.length
    cursor += rows.length
  }
  return jsonResp({ code: 200, msg: '本批次已迁移', data: { scanned, updated, nextOffset: cursor } })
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
              album, genre, release_time, theme_color
       FROM songs WHERE id = ?`,
    ).bind(id).first()
    if (!meta?.id) {
      return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)
    }
    rememberSongMeta(id, meta)
  }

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
  return jsonResp({ code: 200, msg: '请求成功', data: mapSongRow(results, { withLyric: true, withFavorite: true }) })
}

/** 规范化标签文本：压缩空白并限制长度，非法时返回空串 */
