import { requireActiveUser, requireAdmin } from './auth'
import { toFileUrl } from './b2'
import { getVipTier, MAX_PLAYLIST_COUNT } from './config'
import { getUserVipLevel, mapSongRow, normalizeCoverUrl } from './db'
import { jsonResp } from './http'
import { decodeId, encodeId, ID_KIND } from './id'
import { getEnabledSourceKeys, getSourceStatusMap } from './source'

/** 歌单行统一编码：主键与作者 id 不对外暴露明文 */
function encodePlaylistRow(row) {
  return {
    ...row,
    id: encodeId(ID_KIND.playlist, row.id),
    user_id: encodeId(ID_KIND.user, row.user_id),
    avatar: toFileUrl(row.avatar),
    ...(row.pic !== undefined ? { pic: normalizeCoverUrl(row.pic) } : {}),
  }
}

export async function handleGetFavorites(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const { results } = await DB.prepare(
    `
      SELECT q.song_id AS queue_id, q.favorite_sort AS sort,
      s.id, s.title, s.artist, s.cover_url, s.duration,
      s.album, s.genre, s.release_time, s.theme_color, s.source
      FROM user_song_state q
      LEFT JOIN songs s ON q.song_id = s.id
      WHERE q.user_id = ? AND q.favorite = 1
      ORDER BY q.favorite_sort DESC`,
  )
    .bind(userId)
    .all()
  const enabledSources = new Set(await getEnabledSourceKeys(DB))
  const data = results.map(item =>
    mapSongRow(item, { unavailable: !enabledSources.has(String(item.source || '')) }),
  )
  return jsonResp({ code: 200, data })
}
/**
 * 收藏歌曲 POST /api/favorite/add
 * 超出上限时淘汰最早收藏；重复收藏走失败提示
 */
export async function handleAddFavorite(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const songId = decodeId(ID_KIND.song, body.songId)
  // 参数校验
  if (!songId) {
    return jsonResp({ code: 400, msg: 'userId、songId 不能为空' })
  }
  const DB = env.DB
  // 已收藏过直接提示，避免 upsert 把收藏顺序刷新掉
  const existed = await DB.prepare(
    'SELECT 1 AS hit FROM user_song_state WHERE user_id = ? AND song_id = ? AND favorite = 1',
  ).bind(userId, songId).first()
  if (existed)
    return jsonResp({ code: 500, msg: '已收藏该歌曲' })

  try {
    const stat = await DB.prepare(
      `SELECT COUNT(*) AS total, COALESCE(MAX(favorite_sort), -1) AS maxIdx
       FROM user_song_state WHERE user_id = ? AND favorite = 1`,
    )
      .bind(userId)
      .first()
    // 超限把最早收藏的标记清掉（上限按 VIP 等级区分），播放统计保留不删行
    const { listLimit } = getVipTier(await getUserVipLevel(DB, userId))
    if (Number(stat.total) >= listLimit) {
      await DB.prepare(
        `UPDATE user_song_state SET favorite = 0, favorite_sort = 0, favorite_time = NULL
         WHERE user_id = ? AND song_id = (
           SELECT song_id FROM user_song_state
           WHERE user_id = ? AND favorite = 1
           ORDER BY favorite_sort ASC LIMIT 1
         )`,
      )
        .bind(userId, userId)
        .run()
    }
    await DB.prepare(
      `
      INSERT INTO user_song_state (user_id, song_id, favorite, favorite_sort, favorite_time)
      VALUES (?, ?, 1, ?, DATETIME('now'))
      ON CONFLICT(user_id, song_id) DO UPDATE SET
        favorite = 1,
        favorite_sort = excluded.favorite_sort,
        favorite_time = DATETIME('now')
    `,
    )
      .bind(userId, songId, Number(stat.maxIdx) + 1)
      .run()
  } catch {
    return jsonResp({ code: 500, msg: '收藏失败，请稍后重试' })
  }
  return jsonResp({ code: 200, msg: `收藏成功` })
}
/** 取消收藏 POST /api/favorite/remove */
export async function handleRemoveFavorite(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const songId = decodeId(ID_KIND.song, body.songId)
  if (!songId) {
    return jsonResp({ code: 400, msg: 'userId、songId 不能为空' })
  }
  const DB = env.DB
  // 取消收藏只清标记，播放统计保留
  await DB.prepare(
    `
    UPDATE user_song_state SET favorite = 0, favorite_sort = 0, favorite_time = NULL
    WHERE user_id = ? AND song_id = ?
  `,
  )
    .bind(userId, songId)
    .run()
  return jsonResp({ code: 200, msg: '取消收藏成功' })
}

/** 我的歌单 GET /api/playlist/owner：我创建的 + 我收藏的，带第一首封面与歌曲数 */
export async function handleGetMyPlaylists(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const { results } = await DB.prepare(
    `
    SELECT
      p.*,
      s.create_time as sub_create_time,
      CASE WHEN s.id IS NOT NULL THEN 0 ELSE 1 END AS owner,
      COALESCE(s.create_time, p.create_time) as sort_time,
      (
        SELECT songs.cover_url
        FROM playlist_song ps
        LEFT JOIN songs ON ps.song_id = songs.id
        WHERE ps.playlist_id = p.id
        ORDER BY ps.sort
        LIMIT 1
      ) as pic,
      (
        SELECT COUNT(*)
        FROM playlist_song ps
        WHERE ps.playlist_id = p.id
      ) as count,
      u.nickname as nickname,
      u.avatar_url as avatar,
      u.vip_level as vip_level
    FROM user_playlist p
    LEFT JOIN user_playlist_sub s
      ON p.id = s.playlist_id AND s.user_id = ?
    LEFT JOIN users u ON u.id = p.user_id
    WHERE p.user_id = ? OR s.user_id = ?
    ORDER BY sort_time DESC
  `,
  )
    .bind(userId, userId, userId)
    .all()
  results.forEach(item => (item.owner = Boolean(item.owner)))
  return jsonResp({ code: 200, msg: '获取成功', data: results.map(encodePlaylistRow) })
}

/** 创建歌单 POST /api/playlist/create */
export async function handleCreatePlaylist(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const { name, desc } = await request.json()
  if (!name?.trim()) {
    return jsonResp({ code: 400, msg: '歌单名称不能为空' })
  }
  // 与库里的 CHECK 保持一致，先给出可读提示
  if (name.trim().length > 30) {
    return jsonResp({ code: 400, msg: '歌单名称最多 30 字' })
  }
  if (String(desc ?? '').length > 100) {
    return jsonResp({ code: 400, msg: '歌单描述最多 100 字' })
  }
  const DB = env.DB
  const res = await DB.prepare(`INSERT INTO user_playlist (user_id, name, desc) VALUES (?, ?, ?)`)
    .bind(userId, name.trim(), desc ?? null)
    .run()
  if (!res.success) {
    return jsonResp({ code: 500, msg: '创建失败' })
  }
  return jsonResp({ code: 200, msg: '创建成功', data: { id: encodeId(ID_KIND.playlist, res.meta.last_row_id) } })
}
/** 编辑歌单名称与描述 POST /api/playlist/update：仅歌单拥有者可用 */
export async function handleUpdatePlaylist(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.playlist, body.id)
  const name = String(body.name || '').trim()
  const desc = String(body.desc || '').trim()
  if (!id) return jsonResp({ code: 400, msg: '缺少歌单id' })
  if (!name) return jsonResp({ code: 400, msg: '歌单名称不能为空' })
  if (name.length > 30) return jsonResp({ code: 400, msg: '歌单名称最多 30 字' })
  if (desc.length > 100) return jsonResp({ code: 400, msg: '歌单描述最多 100 字' })
  const DB = env.DB
  const row = await DB.prepare(`SELECT user_id FROM user_playlist WHERE id = ?`).bind(id).first()
  if (!row) return jsonResp({ code: 404, msg: '歌单不存在' })
  if (row.user_id !== userId) return jsonResp({ code: 403, msg: '无权限修改该歌单' })
  const res = await DB.prepare(
    `UPDATE user_playlist SET name = ?, desc = ?, updated_at = DATETIME('now') WHERE id = ?`,
  )
    .bind(name, desc || null, id)
    .run()
  if (!res.success) return jsonResp({ code: 500, msg: '保存失败' })
  return jsonResp({ code: 200, msg: '已保存' })
}

/** 收藏他人歌单 POST /api/subPlaylist/create，不能收藏自己创建的歌单 */
export async function handleSubscribePlaylist(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json()
  const id = decodeId(ID_KIND.playlist, body.id)
  if (!id) return jsonResp({ code: 400, msg: '歌单id不能为空' })
  const DB = env.DB
  const row = await DB.prepare(`SELECT user_id FROM user_playlist WHERE id = ?`).bind(id).first()
  if (!row) {
    return jsonResp({ code: 404, msg: '歌单不存在' })
  }
  const ownerId = row.user_id
  if (ownerId === userId) {
    return jsonResp({ code: 400, msg: '不可收藏自己创建的歌单' })
  }
  try {
    await DB.prepare(`INSERT INTO user_playlist_sub (user_id, playlist_id) VALUES (?, ?)`)
      .bind(userId, id)
      .run()
    return jsonResp({ code: 200, msg: '收藏成功' })
  } catch {
    return jsonResp({ code: 400, msg: '该歌单已收藏' })
  }
}
/** 歌单详情 GET /api/playlist/detail?id=xx：歌曲列表 + 收藏状态 */
export async function handleGetPlaylistDetail(request, env) {
  const url = new URL(request.url)
  const id = decodeId(ID_KIND.playlist, url.searchParams.get('id'))
  if (!id) return jsonResp({ code: 400, msg: '缺少歌单id' })
  const DB = env.DB
  const { results } = await DB.prepare(
    `
    SELECT ps.song_id, ps.sort,
    s.id, s.title, s.artist, s.cover_url, s.duration,
    s.album, s.genre, s.release_time, s.theme_color, s.source
    FROM playlist_song ps
    LEFT JOIN songs s ON ps.song_id = s.id
    WHERE ps.playlist_id = ?
    ORDER BY ps.sort
  `,
  )
    .bind(id)
    .all()
  const sourceStatus = await getSourceStatusMap(DB)
  // 自定义歌单里，自动禁用源 / 解析失败的歌曲若存在同名同歌手的启用源可替代，不标记为不可播放；
  // 管理员手动禁用的播放源仍然不可播放
  const fallbackPairs = new Set<string>()
  const needFallbackPairs = new Set<string>()
  for (const item of results) {
    const status = sourceStatus.get(String(item.source || ''))
    if (status === 1)
      continue
    if (status === 0)
      continue
    const artist = String(item.artist || '').trim()
    const title = String(item.title || '').trim()
    if (artist && title)
      needFallbackPairs.add(`${artist}\u0000${title}`)
  }
  if (needFallbackPairs.size) {
    const artists = [...new Set([...needFallbackPairs].map(pair => pair.split('\u0000')[0]))]
    // 分批查询启用源中存在的同名同歌手歌曲，避免单条 SQL 变量过多
    for (let i = 0; i < artists.length; i += 50) {
      const chunk = artists.slice(i, i + 50)
      const placeholders = chunk.map(() => '?').join(',')
      const { results: altRows } = await DB.prepare(
        `SELECT DISTINCT TRIM(s.artist) AS artist, TRIM(s.title) AS title
         FROM songs s
         JOIN song_sources ss ON ss.source = s.source AND ss.enabled = 1
         WHERE TRIM(s.artist) IN (${placeholders})`,
      ).bind(...chunk).all()
      for (const row of altRows || []) {
        const pair = `${String(row.artist || '').trim()}\u0000${String(row.title || '').trim()}`
        if (needFallbackPairs.has(pair))
          fallbackPairs.add(pair)
      }
    }
  }
  const data = results.map((item) => {
    const status = sourceStatus.get(String(item.source || ''))
    let unavailable = status !== 1
    if (unavailable && status !== 0) {
      const pair = `${String(item.artist || '').trim()}\u0000${String(item.title || '').trim()}`
      unavailable = !fallbackPairs.has(pair)
    }
    return mapSongRow(item, { unavailable })
  })
  return jsonResp({ code: 200, msg: '获取成功', data })
}
/** 歌单添加歌曲 POST /api/playlist/add-song：新歌追加到末尾，仅歌单拥有者可用 */
export async function handleAddPlaylistSong(request, env) {
  const body = await request.json()
  const playlistId = decodeId(ID_KIND.playlist, body.playlistId)
  const id = decodeId(ID_KIND.song, body.id)
  if (!playlistId || !id) return jsonResp({ code: 400, msg: '参数不全' })
  const DB = env.DB
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const owner = await DB.prepare('SELECT user_id FROM user_playlist WHERE id = ?').bind(playlistId).first()
  if (!owner) return jsonResp({ code: 404, msg: '歌单不存在' })
  if (String(owner.user_id) !== String(userId))
    return jsonResp({ code: 403, msg: '仅歌单拥有者可添加歌曲' }, 403)

  // 已在歌单中：直接返回标记，前端据此提示，避免重复插入
  const existed = await DB.prepare(
    'SELECT 1 AS hit FROM playlist_song WHERE playlist_id = ? AND song_id = ? LIMIT 1',
  ).bind(playlistId, id).first()
  if (existed)
    return jsonResp({ code: 200, msg: '已在歌单中', data: { existed: true } })

  const maxRow = await DB.prepare(
    `
    SELECT MAX(sort) as maxSort FROM playlist_song WHERE playlist_id = ?
  `,
  )
    .bind(playlistId)
    .first()
  const nextSort = (maxRow?.maxSort ?? -1) + 1
  try {
    await DB.prepare(
      `
      INSERT INTO playlist_song (playlist_id, song_id, sort, added_by) VALUES (?, ?, ?, ?)
    `,
    )
      .bind(playlistId, id, nextSort, userId)
      .run()
  } catch {
    return jsonResp({ code: 500, msg: '添加失败' })
  }
  return jsonResp({ code: 200, msg: '添加成功', data: { existed: false } })
}

/** 歌单歌曲排序 POST /api/playlist/sort-song：仅歌单拥有者可用，按数组顺序批量更新 sort */
export async function handleSortPlaylistSongs(request, env) {
  const body = await request.json()
  const playlistId = decodeId(ID_KIND.playlist, body.playlistId)
  const list = body.list
  if (!playlistId || !Array.isArray(list)) return jsonResp({ code: 400, msg: '参数不全' })
  const DB = env.DB
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const owner = await DB.prepare('SELECT user_id FROM user_playlist WHERE id = ?').bind(playlistId).first()
  if (!owner) return jsonResp({ code: 404, msg: '歌单不存在' })
  if (String(owner.user_id) !== String(userId))
    return jsonResp({ code: 403, msg: '仅歌单拥有者可调整顺序' })
  // 先把该歌单的 sort 整体上移，再批量写入目标顺序：
  // playlist_song 上有 UNIQUE(playlist_id, sort)，直接改会撞唯一约束；
  // 又因为 sort 有 CHECK (sort >= 0)，这里只能加不能减
  await DB.prepare('UPDATE playlist_song SET sort = sort + 100000 WHERE playlist_id = ?').bind(playlistId).run()
  const stmt = DB.prepare(`UPDATE playlist_song SET sort = ? WHERE song_id = ? AND playlist_id = ?`)
  const batch = list.map((item, index) => stmt.bind(index + 1, decodeId(ID_KIND.song, item.id), playlistId))
  await DB.batch(batch)
  return jsonResp({ code: 200, msg: '排序已更新' })
}

/** 歌单移除歌曲 POST /api/playlist/remove-song：仅歌单拥有者可用 */
export async function handleRemovePlaylistSong(request, env) {
  const body = await request.json()
  const playlistId = decodeId(ID_KIND.playlist, body.playlistId)
  const id = decodeId(ID_KIND.song, body.id)
  if (!playlistId || !id) return jsonResp({ code: 500, msg: '参数不全' })
  const DB = env.DB
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const owner = await DB.prepare('SELECT user_id FROM user_playlist WHERE id = ?').bind(playlistId).first()
  if (!owner) return jsonResp({ code: 404, msg: '歌单不存在' })
  if (String(owner.user_id) !== String(userId))
    return jsonResp({ code: 403, msg: '仅歌单拥有者可移除歌曲' }, 403)

  await DB.prepare(`DELETE FROM playlist_song WHERE song_id=? AND playlist_id=?`)
    .bind(id, playlistId)
    .run()

  return jsonResp({ code: 200, msg: '已移除' })
}

/** 删除歌单 POST /api/playlist/delete：作者本人或管理员 */
export async function handleDeletePlaylist(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json()
  const id = decodeId(ID_KIND.playlist, body.id)
  if (!id) return jsonResp({ code: 400, msg: '缺少歌单id' })
  const DB = env.DB
  const adminId = await requireAdmin(request, env)
  if (adminId) {
    await DB.prepare(`DELETE FROM user_playlist WHERE id=?`).bind(id).run()
  } else {
    await DB.prepare(`DELETE FROM user_playlist WHERE id=? AND user_id=?`).bind(id, userId).run()
  }
  return jsonResp({ code: 200, msg: '歌单已删除' })
}
/** 取消收藏歌单 POST /api/subPlaylist/delete */
export async function handleUnsubscribePlaylist(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json()
  const id = decodeId(ID_KIND.playlist, body.id)
  if (!id) return jsonResp({ code: 400, msg: '缺少歌单id' })
  const DB = env.DB
  // user_playlist_sub 的主键是订阅记录 id，这里要用歌单 id 匹配
  await DB.prepare(`DELETE FROM user_playlist_sub WHERE playlist_id=? AND user_id=?`).bind(id, userId).run()
  return jsonResp({ code: 200, msg: '已取消收藏' })
}

/** 发现歌单 GET /api/playlist/discover：按订阅人数倒序，最多返回 MAX_PLAYLIST_COUNT 条 */
export async function handleGetDiscoverPlaylists(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const { results } = await DB.prepare(
    `
    SELECT
      p.*,
      COALESCE(sub.subscribe_count, 0) + 1 AS subscribe_count,
      CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS owner,
      (
        SELECT songs.cover_url
        FROM playlist_song ps
        LEFT JOIN songs ON ps.song_id = songs.id
        WHERE ps.playlist_id = p.id
        ORDER BY ps.sort
        LIMIT 1
      ) as pic,
      (
        SELECT COUNT(*)
        FROM playlist_song ps
        WHERE ps.playlist_id = p.id
      ) as count,
      u.nickname as nickname,
      u.avatar_url as avatar,
      u.vip_level as vip_level
    FROM user_playlist p
    LEFT JOIN (
      SELECT playlist_id, COUNT(*) AS subscribe_count
      FROM user_playlist_sub
      GROUP BY playlist_id
    ) sub ON p.id = sub.playlist_id
    LEFT JOIN users u ON u.id = p.user_id
    ORDER BY subscribe_count DESC, p.create_time DESC
    LIMIT ?
  `,
  )
    .bind(userId, MAX_PLAYLIST_COUNT)
    .all()
  results.forEach(item => (item.owner = Boolean(item.owner)))
  return jsonResp({ code: 200, msg: '获取发现歌单列表成功', data: results.map(encodePlaylistRow) })
}

/** 搜索歌单 GET /api/playlist/search?keyword=xx：仅按歌单名称模糊匹配，最多返回 30 条 */
export async function handleSearchPlaylists(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const keyword = (new URL(request.url).searchParams.get('keyword') || '').trim()
  if (!keyword) {
    return jsonResp({ code: 200, msg: '搜索歌单成功', data: [] })
  }
  const DB = env.DB
  const { results } = await DB.prepare(
    `
    SELECT
      p.*,
      COALESCE(sub.subscribe_count, 0) + 1 AS subscribe_count,
      CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS owner,
      (
        SELECT songs.cover_url
        FROM playlist_song ps
        LEFT JOIN songs ON ps.song_id = songs.id
        WHERE ps.playlist_id = p.id
        ORDER BY ps.sort
        LIMIT 1
      ) as pic,
      (
        SELECT COUNT(*)
        FROM playlist_song ps
        WHERE ps.playlist_id = p.id
      ) as count,
      u.nickname as nickname,
      u.avatar_url as avatar,
      u.vip_level as vip_level
    FROM user_playlist p
    LEFT JOIN (
      SELECT playlist_id, COUNT(*) AS subscribe_count
      FROM user_playlist_sub
      GROUP BY playlist_id
    ) sub ON p.id = sub.playlist_id
    LEFT JOIN users u ON u.id = p.user_id
    WHERE p.name LIKE ?
    ORDER BY subscribe_count DESC, p.create_time DESC
    LIMIT 30
  `,
  )
    .bind(userId, `%${keyword}%`)
    .all()
  results.forEach(item => (item.owner = Boolean(item.owner)))
  return jsonResp({ code: 200, msg: '搜索歌单成功', data: results.map(encodePlaylistRow) })
}

/** 歌单信息 GET /api/playlist/info?id=xx：分享链接打开时使用，返回单条歌单信息 */
export async function handleGetPlaylistInfo(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const id = decodeId(ID_KIND.playlist, new URL(request.url).searchParams.get('id'))
  if (!id) {
    return jsonResp({ code: 400, msg: '歌单不存在' })
  }
  const DB = env.DB
  const { results } = await DB.prepare(
    `
    SELECT
      p.*,
      COALESCE(sub.subscribe_count, 0) + 1 AS subscribe_count,
      CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS owner,
      (
        SELECT songs.cover_url
        FROM playlist_song ps
        LEFT JOIN songs ON ps.song_id = songs.id
        WHERE ps.playlist_id = p.id
        ORDER BY ps.sort
        LIMIT 1
      ) as pic,
      (
        SELECT COUNT(*)
        FROM playlist_song ps
        WHERE ps.playlist_id = p.id
      ) as count,
      u.nickname as nickname,
      u.avatar_url as avatar,
      u.vip_level as vip_level
    FROM user_playlist p
    LEFT JOIN (
      SELECT playlist_id, COUNT(*) AS subscribe_count
      FROM user_playlist_sub
      GROUP BY playlist_id
    ) sub ON p.id = sub.playlist_id
    LEFT JOIN users u ON u.id = p.user_id
    WHERE p.id = ?
  `,
  )
    .bind(userId, id)
    .all()
  const item = results[0]
  if (!item) {
    return jsonResp({ code: 404, msg: '歌单不存在' })
  }
  item.owner = Boolean(item.owner)
  return jsonResp({ code: 200, msg: '获取歌单信息成功', data: encodePlaylistRow(item) })
}

/** 单次导入的歌曲上限：避免一个超长歌单把接口拖到超时 */
const IMPORT_LIMIT = 200
/** 网易云接口要求带 UA 与 Referer，否则返回空歌单 */
const NETEASE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  'Referer': 'https://music.163.com/',
}

/** 数组分片：D1 单条语句最多 100 个绑定参数，按列数换算每批行数 */
function chunkList<T>(list: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < list.length; i += size)
    chunks.push(list.slice(i, i + size))
  return chunks
}

/** 从网易云歌单链接 / 纯数字里取歌单 id */
function parseNeteasePlaylistId(text: string) {
  const raw = String(text || '').trim()
  if (/^\d+$/.test(raw))
    return raw
  return raw.match(/[?&#]id=(\d+)/)?.[1] || ''
}

/**
 * 导入网易云歌单 POST /api/playlist/import { url }
 *
 * 流程：解析链接 → 拉歌单基本信息与全部 trackIds → 批量补全歌曲元信息 →
 * 按 source_song_id 复用已入库歌曲、补插新歌 → 建歌单并按原顺序写入歌曲。
 * 只支持网易云（上游匿名接口可用），单次最多 200 首。
 */
export async function handleImportNeteasePlaylist(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const listId = parseNeteasePlaylistId(body.url)
  if (!listId)
    return jsonResp({ code: 400, msg: '请粘贴网易云歌单链接' })
  const DB = env.DB
  // 会员专属：歌单导入只对 VIP 开放
  if ((await getUserVipLevel(DB, userId)) <= 0)
    return jsonResp({ code: 403, msg: '歌单导入为会员功能' }, 403)

  let detail: any = null
  try {
    const res = await fetch(`https://music.163.com/api/v6/playlist/detail?id=${listId}`, {
      headers: NETEASE_HEADERS,
      cf: { cacheTtl: 60, cacheEverything: true },
    })
    detail = await res.json()
  } catch {
    detail = null
  }
  const info = detail?.playlist
  if (!info)
    return jsonResp({ code: 400, msg: '没有解析到该歌单，请检查链接是否有效' })

  // trackIds 可能是对象数组（{ id }）或纯数字数组，两种都兼容
  const trackIds: number[] = (Array.isArray(info.trackIds) ? info.trackIds : [])
    .map((item: any) => Number(typeof item === 'object' ? item?.id : item))
    .filter((id: number) => id > 0)
    .slice(0, IMPORT_LIMIT)
  if (!trackIds.length)
    return jsonResp({ code: 400, msg: '该歌单没有可导入的歌曲' })

  // 歌单详情只带前几首歌，其余按 id 批量补元信息
  const metaMap = new Map<number, { title: string, artist: string, cover: string, album: string, duration: number }>()
  for (const chunk of chunkList(trackIds, 100)) {
    try {
      const res = await fetch(`https://music.163.com/api/song/detail?ids=[${chunk.join(',')}]`, {
        headers: NETEASE_HEADERS,
        cf: { cacheTtl: 60, cacheEverything: true },
      })
      const data: any = await res.json()
      for (const item of data?.songs || []) {
        metaMap.set(Number(item.id), {
          title: String(item.name || '').trim(),
          artist: (item.ar || []).map((a: any) => a?.name).filter(Boolean).join(' / '),
          cover: normalizeCoverUrl(item.al?.picUrl),
          album: item.al?.name || '',
          duration: item.dt > 0 ? Math.round(item.dt / 1000) : 0,
        })
      }
    } catch {
      // 单批失败不中断，能导入多少算多少
    }
  }
  const ordered = trackIds
    .filter((id: number) => metaMap.get(id)?.title)
    .map((id: number) => ({ id, meta: metaMap.get(id)! }))
  if (!ordered.length)
    return jsonResp({ code: 400, msg: '歌曲信息解析失败，请稍后重试' })

  /** 网易云歌曲 id → 本站 songs.id，已入库的直接复用 */
  const songIdMap = new Map<number, number>()
  const loadExisting = async (ids: number[]) => {
    for (const chunk of chunkList(ids, 100)) {
      const { results } = await DB.prepare(
        `SELECT id, source_song_id FROM songs
         WHERE source_song_id IN (${chunk.map(() => '?').join(', ')})
           AND (source = 'netease' OR source IS NULL OR source = '')`,
      ).bind(...chunk.map(String)).all()
      for (const row of results || [])
        songIdMap.set(Number(row.source_song_id), Number(row.id))
    }
  }
  await loadExisting(ordered.map(item => item.id))

  // 新歌按每批 10 行插入（9 列 × 10 行 = 90 个参数），歌词单独存表故不在列表
  const missing = ordered.filter(item => !songIdMap.has(item.id))
  const insertSongs = chunkList(missing, 10).map((chunk) => {
    const params: any[] = []
    for (const item of chunk) {
      params.push(
        item.meta.title,
        item.meta.artist,
        item.meta.cover,
        item.meta.duration,
        item.meta.album,
        '',
        null,
        String(item.id),
        'netease',
      )
    }
    return DB.prepare(
      `INSERT INTO songs
       (title, artist, cover_url, duration, album, genre, release_time, source_song_id, source)
       VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
    ).bind(...params)
  })
  if (insertSongs.length) {
    await DB.batch(insertSongs)
    // 重新查一次拿到新入库歌曲的自增 id
    await loadExisting(missing.map(item => item.id))
  }

  const songIds = ordered
    .map(item => songIdMap.get(item.id))
    .filter((id): id is number => typeof id === 'number' && id > 0)
  if (!songIds.length)
    return jsonResp({ code: 500, msg: '歌曲入库失败，请稍后重试' })

  const name = String(info.name || '导入的歌单').trim().slice(0, 30)
  const desc = `导入自网易云 · ${String(info.creator?.nickname || '网易云音乐')}`.slice(0, 100)
  const created = await DB.prepare(
    `INSERT INTO user_playlist (user_id, name, desc) VALUES (?, ?, ?)`,
  ).bind(userId, name, desc).run()
  if (!created.success)
    return jsonResp({ code: 500, msg: '创建歌单失败' })
  const playlistId = created.meta.last_row_id

  // 歌单歌曲按原歌单顺序写入，每批 20 行（4 列 × 20 行 = 80 个参数）
  const insertSongsInPlaylist = chunkList(songIds, 20).map((chunk, chunkIndex) => {
    const params: any[] = []
    chunk.forEach((songId, index) => {
      params.push(playlistId, songId, chunkIndex * 20 + index, userId)
    })
    return DB.prepare(
      `INSERT INTO playlist_song (playlist_id, song_id, sort, added_by)
       VALUES ${chunk.map(() => '(?, ?, ?, ?)').join(', ')}`,
    ).bind(...params)
  })
  if (insertSongsInPlaylist.length)
    await DB.batch(insertSongsInPlaylist)

  return jsonResp({
    code: 200,
    msg: `已导入 ${songIds.length} 首歌曲`,
    data: {
      id: encodeId(ID_KIND.playlist, playlistId),
      name,
      count: songIds.length,
    },
  })
}

/**
 * 分享 token：6 位 base62 短码
 * 前 4 位承载「id * 2 + 类型」，后 2 位是 HMAC 校验位
 * 校验位由 SECRET_KEY 派生，保证链接无法被随意枚举，同时长度保持简短
 */
