import { requireActiveUser } from './auth'
import { getHotCacheTtl, getVipTier } from './config'
import { getUserVipLevel, mapSongRow, normalizeCoverUrl } from './db'
import { jsonResp } from './http'
import { decodeId, decodeIdList, encodeId, ID_KIND } from './id'
import { filterEnabledSourceRows, getEnabledSourceKeys } from './source'

/**
 * 艺人字符串拆成数组：上游常把合作曲写成「A / B」「A、B」「A feat. B」，
 * 统计画像时必须拆开，否则同一歌手会被算成不同的名字。
 */
function splitArtistNames(artist) {
  return String(artist || '')
    .split(/\s*(?:\/|、|,|，|;|；|&|\+|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)
    .map(item => item.trim())
    .filter(Boolean)
}

export const HOT_MODE_PROFILES = {
  default: { playedPenalty: 10, playedBonus: 0, affinityWeight: 2, freshWeight: 1, genres: [] },
  familiar: { playedPenalty: 0, playedBonus: 8, affinityWeight: 3, freshWeight: 0.6, genres: [] },
  fresh: { playedPenalty: 22, playedBonus: 0, affinityWeight: 1, freshWeight: 2.4, genres: [] },
  library: { playedPenalty: 10, playedBonus: 0, affinityWeight: 2, freshWeight: 1, genres: ['acoustic', 'folk', 'piano', 'lofi', 'light', 'instrumental', 'jazz'] },
  emo: { playedPenalty: 6, playedBonus: 2, affinityWeight: 2, freshWeight: 0.8, genres: ['ballad', 'sad', 'emo', 'r&b', 'rnb', 'love', 'soul'] },
  dj: { playedPenalty: 8, playedBonus: 3, affinityWeight: 1.5, freshWeight: 0.8, genres: ['dance', 'electronic', 'edm', 'remix', 'house', 'dj', 'rap', 'hip-hop', 'hiphop'] },
  sleep: { playedPenalty: 12, playedBonus: 0, affinityWeight: 1.5, freshWeight: 1.2, genres: ['ambient', 'sleep', 'piano', 'lofi', 'instrumental', 'light', 'acoustic'] },
}

/**
 * 热门推荐 GET /api/recommend/hot?mode=xxx&exclude=1,2,3
 * 综合热度、偏好与新鲜度打分：
 *  - 热度：日榜权重高于周榜，避免旧热歌长期占位
 *  - 偏好：收藏过的歌手 > 常听歌手，收藏过的歌曲小幅加权
 *  - 去重：听过的歌降权，同一歌手最多两首
 *  - 兜底：热度为 0 的新歌按 id 新鲜度加分，保证冷启动也有内容
 *  - 模式：mode 决定降权 / 曲风偏好策略，切换模式即刷新为对应榜单
 *  - 换批：exclude 传入已播放的歌曲 id，30 首放完后取下一批不重复的歌
 */
export async function handleGetHotList(request, env) {
  const DB = env.DB
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const url = new URL(request.url)
  const rawMode = String(url.searchParams.get('mode') || 'default')
  // 标签模式：mode=tag:标签名，大小写敏感，不能整体转小写
  const tagFilter = rawMode.startsWith('tag:') ? rawMode.slice(4).trim() : ''
  const mode = tagFilter ? 'default' : rawMode.toLowerCase()
  const profile = HOT_MODE_PROFILES[mode] || HOT_MODE_PROFILES.default
  // 稳定模式扰动种子：保证同一批热歌在不同模式下排序有差异，且结果可复现
  const seedText = tagFilter || mode
  const modeSeed = [...seedText].reduce((sum, char) => sum + char.charCodeAt(0), 0)
  const excludeIds = new Set(decodeIdList(ID_KIND.song, url.searchParams.get('exclude')))

  // 候选池：只取当前启用播放源的歌曲，带上近 7 天实时热度，最多取 300 首参与排序。
  // 缓存 key 带启用源版本，管理员禁用某个源后立即命中新缓存，不再返回旧源歌曲。
  const enabledSourceKeys = await getEnabledSourceKeys(DB)
  const enabledSources = new Set<string>(enabledSourceKeys)
  if (!enabledSources.size)
    return jsonResp({ code: 200, msg: '请求成功', data: [] })
  const cacheKey = `hot:candidates:v3:${enabledSourceKeys.join(',')}:${tagFilter || 'all'}`
  let results = null
  if (env.HOT_KV) {
    const cached = await env.HOT_KV.get(cacheKey, { type: 'json' })
    if (cached) results = cached
  }
  if (!results) {
    const query = await DB.prepare(
      `
      SELECT s.id, s.title, s.artist, s.cover_url, s.duration,
             s.album, s.genre, s.release_time, s.theme_color, s.source,
             COALESCE(h.day_plays, 0) AS day_plays,
             COALESCE(h.week_plays, 0) AS week_plays
      FROM songs s
      LEFT JOIN (
        SELECT song_id,
               COUNT(*) AS week_plays,
               SUM(CASE
                 WHEN last_play_time >= DATETIME(DATE('now', '-1 day'))
                  AND last_play_time < DATETIME('now') THEN 1 ELSE 0
               END) AS day_plays
        FROM user_song_state
        WHERE play_sort > 0 AND last_play_time >= DATETIME(DATE('now', '-6 day'))
        GROUP BY song_id
      ) h ON h.song_id = s.id
      WHERE s.source IN (${enabledSourceKeys.map(() => '?').join(', ')})
        AND (? = '' OR EXISTS (
          SELECT 1 FROM song_tag t WHERE t.song_id = s.id AND t.tag = ?
        ))
      ORDER BY (COALESCE(h.day_plays, 0) * 3 + COALESCE(h.week_plays, 0)) DESC,
               s.id DESC
      LIMIT 300
    `,
    ).bind(...enabledSourceKeys, tagFilter, tagFilter).all()
    results = query.results || []
    if (env.HOT_KV) {
      // 异步写入缓存，不阻塞响应
      env.HOT_KV.put(cacheKey, JSON.stringify(results), { expirationTtl: getHotCacheTtl(env) }).catch(() => {})
    }
  }
  // 换批次：排除已播放过的歌曲，并再次过滤禁用源，兼容缓存命中期间源状态变化
  const rows = filterEnabledSourceRows(results, enabledSources)
    .filter(row => !excludeIds.has(Number(row.id)))
  if (!rows.length)
    return jsonResp({ code: 200, msg: '请求成功', data: [] })

  const maxIdRow = await DB.prepare('SELECT COALESCE(MAX(id), 1) AS maxId FROM songs').first()
  const maxId = Number(maxIdRow?.maxId) || 1

  // 用户偏好信号：收藏歌曲、历史播放、歌手权重
  const favoriteIds = new Set()
  const playedIds = new Set()
  const artistWeight = new Map()
  if (userId) {
    const [favSongs, historySongs] = await Promise.all([
      DB.prepare(
        `
        SELECT s.id, s.artist
        FROM user_song_state f
        JOIN songs s ON s.id = f.song_id
        WHERE f.user_id = ? AND f.favorite = 1
      `,
      ).bind(userId).all(),
      DB.prepare(
        `
        SELECT s.id, s.artist
        FROM user_song_state p
        JOIN songs s ON s.id = p.song_id
        WHERE p.user_id = ? AND p.play_sort > 0
      `,
      ).bind(userId).all(),
    ])
    for (const row of favSongs.results || []) {
      favoriteIds.add(row.id)
      if (row.artist)
        artistWeight.set(row.artist, (artistWeight.get(row.artist) || 0) + 3)
    }
    for (const row of historySongs.results || []) {
      playedIds.add(row.id)
      if (row.artist)
        artistWeight.set(row.artist, (artistWeight.get(row.artist) || 0) + 1)
    }
  }

  const scored = rows.map((row) => {
    const day = Number(row.day_plays) || 0
    const week = Number(row.week_plays) || 0
    // 新鲜度：越新加分越高，最多 12 分，帮助零播放的新歌进入榜单
    const freshness = (Number(row.id) / maxId) * 12
    const affinity = row.artist ? (artistWeight.get(row.artist) || 0) * profile.affinityWeight : 0
    const favoriteBonus = favoriteIds.has(row.id) ? 6 : 0
    // 已经听过的歌按模式降权 / 加权：熟悉模式反而不降权，新鲜模式重罚
    const played = playedIds.has(row.id)
    const playedPenalty = played ? profile.playedPenalty : 0
    const playedBonus = played ? profile.playedBonus : 0
    // 场景模式偏好对应曲风：命中标签的歌曲额外加权
    const genreText = String(row.genre || '').toLowerCase()
    const genreBoost = profile.genres.some(genre => genreText.includes(genre)) ? 15 : 0
    // 模式扰动：同一批热歌在不同模式下顺序不同，切换模式后榜单不会完全一样
    const jitter = ((Number(row.id) * 31 + modeSeed * 17) % 23) / 23 * 3
    const score = day * 3 + week + freshness * profile.freshWeight + affinity + favoriteBonus - playedPenalty + playedBonus + genreBoost + jitter
    return { row, score }
  })

  scored.sort((a, b) => b.score - a.score)

  // 同一歌手最多两首，避免整页都是同一个人的歌
  const artistCount = new Map()
  const data = []
  for (const { row } of scored) {
    const artist = row.artist || ''
    if (artist) {
      const used = artistCount.get(artist) || 0
      if (used >= 2) continue
      artistCount.set(artist, used + 1)
    }
    data.push(mapSongRow(row))
    if (data.length >= 30) break
  }

  return jsonResp({ code: 200, msg: '请求成功', data })
}

/** 日期种子对应的伪随机扰动：同一天同一首歌结果固定，跨天自动变化 */
function dailyNoise(seed: number, songId: number) {
  let hash = (seed ^ Math.imul(songId, 2654435761)) >>> 0
  hash ^= hash << 13
  hash >>>= 0
  hash ^= hash >> 17
  hash ^= hash << 5
  hash >>>= 0
  return (hash % 1000) / 1000
}

/**
 * 每日推荐 / 私人电台 GET /api/recommend/daily?limit=30
 *
 * 与热门榜的区别：结果只由「我的口味」决定，同一天内刷新顺序不变，跨天自动换一批。
 * 打分信号：
 *  - 标签：收藏 / 播放过的歌曲上的标签，以及自己打的标签
 *  - 歌手：收藏过的歌手权重高于播放过的
 *  - 热度：近 7 天全体播放量作为兜底，避免冷门歌全部占满
 *  - 去重：最近听过的歌降权，同一歌手最多两首
 */
export async function handleGetDailyRecommend(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const url = new URL(request.url)
  const rawLimit = Number(url.searchParams.get('limit'))
  // 每日推荐条数按会员等级放开：默认按当前档位给满，显式传参也不超过本档上限
  const tier = getVipTier(await getUserVipLevel(DB, userId))
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 10), tier.dailyLimit)
    : tier.dailyLimit

  // 候选池：按近 7 天热度取前 600 首，只使用当前启用播放源，冷启动时也有内容
  const enabledSourceKeys = await getEnabledSourceKeys(DB)
  const enabledSources = new Set<string>(enabledSourceKeys)
  if (!enabledSources.size)
    return jsonResp({ code: 200, msg: '请求成功', data: [] })
  const { results } = await DB.prepare(
    `
    SELECT s.id, s.title, s.artist, s.cover_url, s.duration,
           s.album, s.genre, s.release_time, s.theme_color, s.source,
           COALESCE(h.week_plays, 0) AS week_plays
    FROM songs s
    LEFT JOIN (
      SELECT song_id, COUNT(*) AS week_plays
      FROM user_song_state
      WHERE play_sort > 0 AND last_play_time >= DATETIME(DATE('now', '-6 day'))
      GROUP BY song_id
    ) h ON h.song_id = s.id
    WHERE s.source IN (${enabledSourceKeys.map(() => '?').join(', ')})
    ORDER BY COALESCE(h.week_plays, 0) DESC, s.id DESC
    LIMIT 600
  `,
  ).bind(...enabledSourceKeys).all()
  const rows = filterEnabledSourceRows(results, enabledSources)
  if (!rows.length)
    return jsonResp({ code: 200, msg: '请求成功', data: [] })

  // 口味信号：收藏、最近播放、歌曲标签
  const [favRes, historyRes, tagRes] = await Promise.all([
    DB.prepare(
      `
      SELECT s.id, s.artist
      FROM user_song_state f
      JOIN songs s ON s.id = f.song_id
      WHERE f.user_id = ? AND f.favorite = 1
    `,
    ).bind(userId).all(),
    DB.prepare(
      `
      SELECT s.id, s.artist, p.last_play_time AS create_time
      FROM user_song_state p
      JOIN songs s ON s.id = p.song_id
      WHERE p.user_id = ? AND p.play_sort > 0
      ORDER BY p.play_sort DESC
      LIMIT 80
    `,
    ).bind(userId).all(),
    DB.prepare('SELECT song_id, tag, user_id FROM song_tag').all(),
  ])

  const favoriteIds = new Set()
  const playedAt = new Map()
  const artistWeight = new Map()
  const tagWeights = new Map()
  /** 歌曲 id → 标签集合，用于给候选歌曲打分 */
  const songTags = new Map()
  const bump = (map, key, delta) => map.set(key, (map.get(key) || 0) + delta)

  for (const row of tagRes.results || []) {
    const songId = Number(row.song_id)
    const tag = String(row.tag || '').trim().toLowerCase()
    if (!songId || !tag)
      continue
    if (!songTags.has(songId))
      songTags.set(songId, new Set())
    songTags.get(songId).add(tag)
    // 自己打的标签最能代表口味
    if (userId && String(row.user_id) === String(userId))
      bump(tagWeights, tag, 3)
  }

  /** 把某首歌的标签按权重累加到口味画像 */
  const collectSongTags = (songId, weight) => {
    const tags = songTags.get(Number(songId))
    if (!tags)
      return
    for (const tag of tags)
      bump(tagWeights, tag, weight)
  }

  for (const row of favRes.results || []) {
    const songId = Number(row.id)
    favoriteIds.add(songId)
    if (row.artist)
      bump(artistWeight, row.artist, 5)
    collectSongTags(songId, 2)
  }
  for (const row of historyRes.results || []) {
    const songId = Number(row.id)
    const at = Date.parse(String(row.create_time || '').replace(' ', 'T') + 'Z')
    playedAt.set(songId, Number.isFinite(at) ? at : 0)
    if (row.artist)
      bump(artistWeight, row.artist, 1.5)
    collectSongTags(songId, 1)
  }

  // 当天种子：YYYY-MM-DD + 用户，保证同一天内结果稳定
  const dayKey = new Date().toISOString().slice(0, 10)
  const seedBase = [...`${dayKey}|${userId || 'guest'}`]
    .reduce((sum, char) => sum + char.charCodeAt(0), 0)
  const freshCutoff = Date.now() - 3 * 24 * 60 * 60 * 1000
  const maxId = rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 1)

  const scored = rows.map((row) => {
    const songId = Number(row.id)
    const artist = String(row.artist || '')
    const genre = String(row.genre || '').toLowerCase()
    const tags = songTags.get(songId)

    let tagScore = 0
    if (tags) {
      for (const tag of tags) {
        tagScore += tagWeights.get(tag) || 0
        // 曲风字段与标签重合时一并加权，兼容没有标签的老歌
        if (genre && tag && genre.includes(tag))
          tagScore += tagWeights.get(tag) || 0
      }
    }
    else if (genre) {
      for (const [tag, weight] of tagWeights) {
        if (genre.includes(tag))
          tagScore += weight
      }
    }

    const artistScore = artist ? (artistWeight.get(artist) || 0) : 0
    const weekPlays = Number(row.week_plays) || 0
    // 新鲜度：越新加分越高，最多 6 分，避免冷门新歌永远排不上
    const freshness = (songId / maxId) * 6
    // 收藏过的歌已经属于「我的歌单」，推荐里降低优先级，留出发现空间
    const favoritePenalty = favoriteIds.has(songId) ? 8 : 0
    const lastPlayedAt = playedAt.get(songId)
    const playedPenalty = lastPlayedAt
      ? (lastPlayedAt >= freshCutoff ? 28 : 10)
      : 0
    const noise = dailyNoise(seedBase + songId, songId) * 7

    const score = tagScore * 5 + artistScore * 4 + weekPlays * 0.4 + freshness + noise - favoritePenalty - playedPenalty
    return { row, score }
  })

  scored.sort((a, b) => b.score - a.score)

  // 同一歌手最多两首；主循环取不满时再放宽补足
  const picked = []
  const pickedIds = new Set()
  const artistCount = new Map()
  const push = (row) => {
    picked.push(mapSongRow(row))
    pickedIds.add(Number(row.id))
  }
  for (const { row } of scored) {
    if (picked.length >= limit)
      break
    const artist = String(row.artist || '')
    if (artist) {
      const used = artistCount.get(artist) || 0
      if (used >= 2)
        continue
      artistCount.set(artist, used + 1)
    }
    push(row)
  }
  if (picked.length < limit) {
    for (const { row } of scored) {
      if (picked.length >= limit)
        break
      if (!pickedIds.has(Number(row.id)))
        push(row)
    }
  }

  return jsonResp({ code: 200, msg: '请求成功', data: picked })
}

/** 排行榜类型 */
const RANK_TYPES = new Set(['week', 'new', 'rising'])

/** 各榜单的取数 SQL：榜单是全局数据，不需要用户维度 */
const RANK_SQL = {
  // 周榜：近 7 天播放次数
  week: `
    SELECT s.id, s.title, s.artist, s.cover_url, s.duration,
           s.album, s.genre, s.release_time, s.theme_color, s.source,
           COALESCE(w.week_plays, 0) AS score
    FROM songs s
    LEFT JOIN (
      SELECT song_id, COUNT(*) AS week_plays
      FROM user_song_state
      WHERE play_sort > 0 AND last_play_time >= DATETIME(DATE('now', '-6 day'))
      GROUP BY song_id
    ) w ON w.song_id = s.id
    ORDER BY score DESC, s.id DESC
    LIMIT ?
  `,
  // 新歌榜：最近入库的歌曲
  new: `
    SELECT s.id, s.title, s.artist, s.cover_url, s.duration,
           s.album, s.genre, s.release_time, s.theme_color, s.source,
           0 AS score
    FROM songs s
    ORDER BY s.id DESC
    LIMIT ?
  `,
  // 飙升榜：近 3 天收藏 ×3 + 播放次数
  rising: `
    SELECT s.id, s.title, s.artist, s.cover_url, s.duration,
           s.album, s.genre, s.release_time, s.theme_color, s.source,
           COALESCE(f.cnt, 0) * 3 + COALESCE(p.cnt, 0) AS score
    FROM songs s
    LEFT JOIN (
      SELECT song_id, COUNT(*) AS cnt
      FROM user_song_state
      WHERE favorite = 1 AND favorite_time >= DATETIME(DATE('now', '-3 day'))
      GROUP BY song_id
    ) f ON f.song_id = s.id
    LEFT JOIN (
      SELECT song_id, COUNT(*) AS cnt
      FROM user_song_state
      WHERE play_sort > 0 AND last_play_time >= DATETIME(DATE('now', '-3 day'))
      GROUP BY song_id
    ) p ON p.song_id = s.id
    ORDER BY score DESC, s.id DESC
    LIMIT ?
  `,
}

/**
 * 排行榜 GET /api/recommend/rank?type=week|new|rising&limit=30
 *  - week：近 7 天播放次数
 *  - new：最近入库的新歌
 *  - rising：近 3 天收藏与播放增量
 * 全局数据，KV 缓存 5 分钟
 */
export async function handleGetRankList(request, env) {
  const { errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const url = new URL(request.url)
  const type = String(url.searchParams.get('type') || 'week').toLowerCase()
  if (!RANK_TYPES.has(type))
    return jsonResp({ code: 400, msg: '不支持的排行榜类型' })
  const rawLimit = Number(url.searchParams.get('limit'))
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 30, 1), 50)

  const enabledSourceKeys = await getEnabledSourceKeys(DB)
  const enabledSources = new Set<string>(enabledSourceKeys)
  if (!enabledSources.size)
    return jsonResp({ code: 200, msg: '请求成功', data: [] })
  const fetchLimit = limit * 5 + 50
  const cacheKey = `rank:v2:${enabledSourceKeys.join(',')}:${type}:${limit}`
  let rows = null
  if (env.HOT_KV) {
    const cached = await env.HOT_KV.get(cacheKey, { type: 'json' })
    if (cached) rows = cached
  }
  if (!rows) {
    const sql = RANK_SQL[type as keyof typeof RANK_SQL]
    const query = await DB.prepare(sql).bind(fetchLimit).all()
    rows = query.results || []
    if (env.HOT_KV)
      env.HOT_KV.put(cacheKey, JSON.stringify(rows), { expirationTtl: getHotCacheTtl(env) }).catch(() => {})
  }

  const data = filterEnabledSourceRows(rows, enabledSources)
    .slice(0, limit)
    .map((row: any) => mapSongRow(row))
  return jsonResp({ code: 200, msg: '请求成功', data })
}

/** 最近播放列表 GET /api/playRecord/list：按 sort 倒序，只返回基础信息 */
export async function handleGetRecentPlay(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const { results } = await DB.prepare(
    `
    SELECT
      q.song_id AS queue_id,
      q.play_sort AS sort,
      s.id, s.title, s.artist, s.cover_url, s.duration,
      s.album, s.genre, s.release_time, s.theme_color, s.source
    FROM user_song_state q
    LEFT JOIN songs s ON q.song_id = s.id
    WHERE q.user_id = ? AND q.play_sort > 0
    ORDER BY q.play_sort DESC
  `,
  )
    .bind(userId)
    .all()
  const enabledSources = new Set(await getEnabledSourceKeys(DB))
  const data = results.map(item =>
    mapSongRow(item, { unavailable: !enabledSources.has(String(item.source || '')) }),
  )
  return jsonResp({ code: 200, msg: '请求成功', data })
}

/**
 * 加入最近播放 POST /api/playRecord/add
 * 超出上限时淘汰最早一条；同一首歌重复加入只刷新时间
 */
export async function handleAddRecentPlay(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const songId = decodeId(ID_KIND.song, body.songId)

  // 参数校验
  if (!songId) {
    return jsonResp({ code: 400, msg: 'userId、songId 不能为空' })
  }
  const DB = env.DB

  try {
    const stat = await DB.prepare(
      `SELECT COUNT(*) AS total, COALESCE(MAX(play_sort), -1) AS maxIdx
       FROM user_song_state WHERE user_id = ? AND play_sort > 0`,
    )
      .bind(userId)
      .first()
    // 超限只清掉最老的「最近播放」标记（上限按 VIP 等级区分），播放次数保留
    const { listLimit } = getVipTier(await getUserVipLevel(DB, userId))
    if (Number(stat.total) >= listLimit) {
      await DB.prepare(
        `UPDATE user_song_state SET play_sort = 0
         WHERE user_id = ? AND song_id = (
           SELECT song_id FROM user_song_state
           WHERE user_id = ? AND play_sort > 0
           ORDER BY play_sort ASC LIMIT 1
         )`,
      )
        .bind(userId, userId)
        .run()
    }
    await DB.prepare(
      `
      INSERT INTO user_song_state (user_id, song_id, play_count, play_sort, last_play_time)
      VALUES (?, ?, 1, ?, DATETIME('now'))
      ON CONFLICT(user_id, song_id) DO UPDATE SET
        play_count = play_count + 1,
        play_sort = excluded.play_sort,
        last_play_time = DATETIME('now')
    `,
    )
      .bind(userId, songId, Number(stat.maxIdx) + 1)
      .run()
    // 年度报告：按天聚合播放次数，日期按东八区，避免凌晨播放算到前一天
    try {
      await DB.prepare(
        `INSERT INTO user_play_daily (user_id, song_id, play_date, plays)
         VALUES (?, ?, DATE('now', '+8 hours'), 1)
         ON CONFLICT(user_id, song_id, play_date) DO UPDATE SET plays = plays + 1`,
      )
        .bind(userId, songId)
        .run()
    } catch { /* 年度统计失败不影响播放 */ }
    // 歌曲累计播放次数：热门榜可用真实总量（表未加列时静默跳过）
    try {
      await DB.prepare('UPDATE songs SET play_count = COALESCE(play_count, 0) + 1 WHERE id = ?')
        .bind(songId)
        .run()
    } catch { /* 老库没有该列时忽略 */ }
  } catch {
    return jsonResp({ code: 500, msg: '操作失败，请稍后重试' })
  }

  return jsonResp({ code: 200, msg: '添加成功' })
}

/**
 * 上报收听时长 POST /api/playRecord/duration { songId, seconds }
 * 播放页按片段累计后批量上报，写入 user_play_daily.seconds，用于年度报告的时长统计
 */
export async function handleAddPlayDuration(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const songId = decodeId(ID_KIND.song, body.songId)
  // 单次上报限制一小时，防止异常参数污染统计
  const seconds = Math.min(Math.max(Math.floor(Number(body.seconds) || 0), 0), 3600)
  if (!songId || !seconds)
    return jsonResp({ code: 400, msg: '参数不全' })
  try {
    await env.DB.prepare(
      `INSERT INTO user_play_daily (user_id, song_id, play_date, plays, seconds)
       VALUES (?, ?, DATE('now', '+8 hours'), 0, ?)
       ON CONFLICT(user_id, song_id, play_date) DO UPDATE SET seconds = COALESCE(seconds, 0) + ?`,
    )
      .bind(userId, songId, seconds, seconds)
      .run()
  } catch {
    // 表未升级时静默忽略，不影响播放
  }
  return jsonResp({ code: 200, msg: 'ok' })
}

/** 从最近播放移除 POST /api/playRecord/remove */export async function handleRemoveRecentPlay(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const songId = decodeId(ID_KIND.song, body.songId)
  if (!songId) {
    return jsonResp({ code: 400, msg: 'userId、songId 不能为空' })
  }
  const DB = env.DB
  // 从最近播放移除：只清历史标记，累计播放次数保留
  await DB.prepare(
    `
    UPDATE user_song_state SET play_sort = 0, last_play_time = NULL
    WHERE user_id = ? AND song_id = ?
  `,
  )
    .bind(userId, songId)
    .run()
  return jsonResp({ code: 200, msg: '移除成功' })
}

/**
 * 把各上游搜索结果统一成前端 Song 结构
 * @returns {Array} 统一字段：id / source / title / singer / pic / album / lrc / url
 */

/** 曲风字段可能是「pop/rock」「流行,摇滚」这类组合，拆开分别统计 */
function parseGenres(raw) {
  return String(raw || '')
    .split(/[/,，、&|]/)
    .map(item => item.trim().toLowerCase())
    .filter(item => item && item !== 'unknown')
}

/** Map → 按分数倒序取前 N 项 */
function topEntries(map: Map<string, number>, limit: number): Array<[string, number]> {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
}

/**
 * 听歌画像 GET /api/user/listen-report
 *
 * 只聚合已有数据（收藏 + 最近播放 + 歌曲标签），不新增播放流水表：
 *  - 常听歌手：收藏权重 2、播放权重 1
 *  - 曲风分布：同上权重，返回带占比的 Top 6
 *  - 常听标签：所收藏 / 播放歌曲上的标签，自己打的标签额外加权
 */
export async function handleGetListenReport(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  // 会员专属：听歌画像只对 VIP 开放
  if ((await getUserVipLevel(DB, userId)) <= 0)
    return jsonResp({ code: 403, msg: '听歌画像为会员功能' }, 403)

  const [favRes, playRes, tagRes] = await Promise.all([
    DB.prepare(
      `
      SELECT s.id, s.artist, s.genre
      FROM user_song_state f
      JOIN songs s ON s.id = f.song_id
      WHERE f.user_id = ? AND f.favorite = 1
    `,
    ).bind(userId).all(),
    DB.prepare(
      `
      SELECT s.id, s.artist, s.genre
      FROM user_song_state p
      JOIN songs s ON s.id = p.song_id
      WHERE p.user_id = ? AND p.play_sort > 0
    `,
    ).bind(userId).all(),
    // 只取「我收藏过 / 听过」的歌曲上的标签，避免把全站标签都算进口味
    DB.prepare(
      `
      SELECT song_id, tag, user_id
      FROM song_tag
      WHERE song_id IN (
        SELECT song_id FROM user_song_state WHERE user_id = ? AND favorite = 1
        UNION
        SELECT song_id FROM user_song_state WHERE user_id = ? AND play_sort > 0
      )
    `,
    ).bind(userId, userId).all(),
  ])

  const favoriteRows = favRes.results || []
  const playRows = playRes.results || []
  /** 歌曲 id → 权重（收藏 2 / 播放 1），用于给标签计权 */
  const songWeight = new Map<number, number>()
  const artistScore = new Map<string, number>()
  const genreScore = new Map<string, number>()
  const bump = (map: Map<string, number>, key: string, delta: number) => {
    map.set(key, (map.get(key) || 0) + delta)
  }

  const collect = (row, weight: number) => {
    const songId = Number(row.id)
    if (!songId)
      return
    songWeight.set(songId, weight)
    // 合作曲拆开计权，避免「A / B」这种写法把 A 和 B 各自的数据稀释掉
    for (const artist of splitArtistNames(row.artist))
      bump(artistScore, artist, weight)
    for (const genre of parseGenres(row.genre))
      bump(genreScore, genre, weight)
  }
  playRows.forEach(row => collect(row, 1))
  favoriteRows.forEach(row => collect(row, 2))

  const tagScore = new Map<string, number>()
  for (const row of tagRes.results || []) {
    const tag = String(row.tag || '').trim().toLowerCase()
    if (!tag)
      continue
    // 自己打的标签最能代表口味，额外 +3
    const weight = (songWeight.get(Number(row.song_id)) || 0)
      + (String(row.user_id) === String(userId) ? 3 : 0)
    if (weight > 0)
      bump(tagScore, tag, weight)
  }

  const genreTotal = [...genreScore.values()].reduce((sum, value) => sum + value, 0)
  const topGenres = topEntries(genreScore, 6).map(([name, count]) => ({
    name,
    count,
    percent: genreTotal ? Math.round((count / genreTotal) * 100) : 0,
  }))

  return jsonResp({
    code: 200,
    msg: '请求成功',
    data: {
      favoriteCount: favoriteRows.length,
      historyCount: playRows.length,
      topArtists: topEntries(artistScore, 8).map(([name, count]) => ({ name, count })),
      topGenres,
      topTags: topEntries(tagScore, 12).map(([name, count]) => ({ name, count })),
    },
  })
}

/**
 * 相似歌曲 GET /api/song/similar?id=<encoded>&limit=20
 *
 * 纯本地聚合（上游 simiSong 匿名不可用）：
 *  - 同歌手 +40、同曲风 +20、每个相同标签 +12
 *  - 同分时按入库新旧排序，冷启动也有内容
 *  - 播放源已禁用的歌曲保留返回并置灰，由前端跳过
 */
export async function handleGetSimilarSongs(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  const url = new URL(request.url)
  const songId = decodeId(ID_KIND.song, url.searchParams.get('id'))
  if (!songId)
    return jsonResp({ code: 400, msg: '缺少歌曲id' })
  // 会员专属：相似电台（含自动续歌）只对 VIP 开放
  if ((await getUserVipLevel(DB, userId)) <= 0)
    return jsonResp({ code: 403, msg: '相似电台为会员功能' }, 403)
  const rawLimit = Number(url.searchParams.get('limit'))
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 20, 5), 50)
  const enabledSourceKeys = await getEnabledSourceKeys(DB)
  const enabledSources = new Set<string>(enabledSourceKeys)
  if (!enabledSources.size)
    return jsonResp({ code: 200, msg: '请求成功', data: [] })
  const candidateLimit = limit * 3 + 30

  const base = await DB.prepare('SELECT id, artist, genre FROM songs WHERE id = ?').bind(songId).first()
  if (!base)
    return jsonResp({ code: 404, msg: '歌曲不存在' }, 404)
  const artist = String(base.artist || '').trim()
  const genreText = String(base.genre || '').trim()

  // 当前歌曲的标签：命中越多越相似，最多取 50 个避免 SQL 参数过长
  const tagRes = await DB.prepare('SELECT tag FROM song_tag WHERE song_id = ?').bind(songId).all()
  const tags = [...new Set(
    (tagRes.results || [])
      .map(row => String(row.tag || '').trim().toLowerCase())
      .filter(Boolean),
  )].slice(0, 50)

  const tagJoin = tags.length
    ? `LEFT JOIN (
         SELECT song_id, COUNT(*) AS hits
         FROM song_tag
         WHERE LOWER(tag) IN (${tags.map(() => '?').join(', ')})
         GROUP BY song_id
       ) t ON t.song_id = s.id`
    : 'LEFT JOIN (SELECT song_id, 0 AS hits FROM song_tag WHERE 0) t ON t.song_id = s.id'

  const { results } = await DB.prepare(
    `
    SELECT s.id, s.title, s.artist, s.cover_url, s.duration,
           s.album, s.genre, s.release_time, s.theme_color, s.source
    FROM songs s
    ${tagJoin}
    WHERE s.id != ?
    ORDER BY
      (CASE WHEN ? != '' AND s.artist = ? THEN 40 ELSE 0 END)
      + (CASE WHEN ? != '' AND s.genre IS NOT NULL AND s.genre != ''
              AND s.genre LIKE '%' || ? || '%' THEN 20 ELSE 0 END)
      + COALESCE(t.hits, 0) * 12 DESC,
      s.id DESC
    LIMIT ?
  `,
  )
    .bind(...tags, songId, artist, artist, genreText, genreText, candidateLimit)
    .all()

  const data = filterEnabledSourceRows(results, enabledSources)
    .slice(0, limit)
    .map(row => mapSongRow(row))
  return jsonResp({ code: 200, msg: '请求成功', data })
}

/**
 * 年度报告 GET /api/user/year-report?year=2026
 *
 * 轻量方案：只依赖按天聚合的 user_play_daily（播放记录写入时顺带累计），
 * 不存明细流水也能给出全年总播放、最常听歌曲 / 歌手 / 曲风、月度分布与活跃天数。
 * 会员专属；表建立当天的播放开始累计。
 */
export async function handleGetYearReport(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const DB = env.DB
  // 会员专属：年度报告只对 VIP 开放
  if ((await getUserVipLevel(DB, userId)) <= 0)
    return jsonResp({ code: 403, msg: '年度报告为会员功能' }, 403)

  const url = new URL(request.url)
  const nowYear = new Date().getUTCFullYear()
  const rawYear = Number(url.searchParams.get('year'))
  const year = Number.isFinite(rawYear) && rawYear >= 2000 && rawYear <= nowYear
    ? Math.floor(rawYear)
    : nowYear
  const from = `${year}-01-01`
  const to = `${year}-12-31`

  const [sumRow, songRes, monthRes, favRow] = await Promise.all([
    DB.prepare(
      `
      SELECT COALESCE(SUM(plays), 0) AS total_plays,
             COALESCE(SUM(COALESCE(seconds, 0)), 0) AS total_seconds,
             COUNT(DISTINCT song_id) AS song_count,
             COUNT(DISTINCT play_date) AS active_days
      FROM user_play_daily
      WHERE user_id = ? AND play_date BETWEEN ? AND ?
    `,
    ).bind(userId, from, to).first(),
    DB.prepare(
      `
      SELECT d.song_id, SUM(d.plays) AS plays,
             s.title, s.artist, s.genre, s.cover_url, s.source
      FROM user_play_daily d
      LEFT JOIN songs s ON s.id = d.song_id
      WHERE d.user_id = ? AND d.play_date BETWEEN ? AND ?
      GROUP BY d.song_id
      ORDER BY plays DESC
      LIMIT 300
    `,
    ).bind(userId, from, to).all(),
    DB.prepare(
      `
      SELECT SUBSTR(play_date, 6, 2) AS month, SUM(plays) AS plays,
             COALESCE(SUM(COALESCE(seconds, 0)), 0) AS seconds
      FROM user_play_daily
      WHERE user_id = ? AND play_date BETWEEN ? AND ?
      GROUP BY month
    `,
    ).bind(userId, from, to).all(),
    DB.prepare(
      `SELECT COUNT(*) AS total FROM user_song_state
       WHERE user_id = ? AND favorite = 1 AND favorite_time >= ? AND favorite_time < ?`,
    ).bind(userId, from, `${year + 1}-01-01`).first(),
  ])

  const songRows = songRes.results || []
  const artistScore = new Map<string, number>()
  const genreScore = new Map<string, number>()
  const bump = (map: Map<string, number>, key: string, delta: number) => {
    map.set(key, (map.get(key) || 0) + delta)
  }
  for (const row of songRows) {
    const plays = Number(row.plays) || 0
    for (const artist of splitArtistNames(row.artist))
      bump(artistScore, artist, plays)
    for (const genre of parseGenres(row.genre))
      bump(genreScore, genre, plays)
  }
  const genreTotal = [...genreScore.values()].reduce((sum, value) => sum + value, 0)

  // 月度分布补零：前端直接按 12 根柱子画图
  const monthPlays = new Map(
    (monthRes.results || []).map(row => [String(row.month), Number(row.plays) || 0]),
  )
  const monthSeconds = new Map(
    (monthRes.results || []).map(row => [String(row.month), Number(row.seconds) || 0]),
  )
  const months = Array.from({ length: 12 }, (_, index) => {
    const key = String(index + 1).padStart(2, '0')
    return {
      month: index + 1,
      plays: monthPlays.get(key) || 0,
      seconds: monthSeconds.get(key) || 0,
    }
  })

  return jsonResp({
    code: 200,
    msg: '请求成功',
    data: {
      year,
      totalPlays: Number(sumRow?.total_plays) || 0,
      totalSeconds: Number(sumRow?.total_seconds) || 0,
      songCount: Number(sumRow?.song_count) || 0,
      activeDays: Number(sumRow?.active_days) || 0,
      favoriteCount: Number(favRow?.total) || 0,
      topSongs: songRows.slice(0, 10).map(row => ({
        id: encodeId(ID_KIND.song, row.song_id),
        title: row.title || '',
        artist: row.artist || '',
        cover: normalizeCoverUrl(row.cover_url),
        plays: Number(row.plays) || 0,
      })),
      topArtists: topEntries(artistScore, 6).map(([name, plays]) => ({ name, plays })),
      topGenres: topEntries(genreScore, 4).map(([name, plays]) => ({
        name,
        plays,
        percent: genreTotal ? Math.round((plays / genreTotal) * 100) : 0,
      })),
      months,
    },
  })
}
