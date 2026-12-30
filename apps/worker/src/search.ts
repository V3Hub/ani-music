import { normalizeCoverUrl } from './db'
import { decodeId, ID_KIND } from './id'
import { jsonResp } from './http'
import { buildNeteaseSearchFallbackUrl, buildNeteaseSongFallbackUrl, buildSearchApiUrl, buildSongApiUrl } from './upstream'
import { isSourceEnabled, getSourceStatusMap } from './source'

export function normalizeSearchResults(source, data) {
  switch (source) {
    case 'netease': {
      // 网易云官方云搜索结构
      if (Array.isArray(data?.result?.songs)) {
        return data.result.songs.map(item => ({
          id: item.id,
          source,
          title: item.name || '',
          pic: normalizeCoverUrl(item.al?.picUrl),
          singer: (item.ar || []).map(a => a.name).filter(Boolean).join(' / '),
          album: item.al?.name || '',
          duration: item.dt > 0 ? Math.round(item.dt / 1000) : 0,
        }))
      }
      // 兜底聚合接口结构
      return Array.isArray(data?.data)
        ? data.data.map(item => ({
            id: item.id,
            source,
            title: item.song || '',
            pic: normalizeCoverUrl(item.cover),
            singer: item.singer || '',
            album: item.album || '',
          }))
        : []
    }
    case 'qq':
      return Array.isArray(data)
        ? data.map(item => ({
            id: item.song_mid || '',
            source,
            title: item.song_title || '',
            singer: item.singer_name || '',
          }))
        : []
    case 'mitu':
      return Array.isArray(data?.data)
        ? data.data.map(item => ({
            id: item.rid || '',
            source,
            title: item.name || '',
            pic: normalizeCoverUrl(item.pic),
            singer: item.artist || '',
          }))
        : []
    case 'manboyy':
      return Array.isArray(data)
        ? data.map(item => ({
            id: String(item.id || ''),
            source,
            title: item.name || '',
            pic: normalizeCoverUrl(item.img),
            singer: item.artist_name || '',
          }))
        : []
    default:
      return []
  }
}

/** 记录搜索词：写入 search_log 用于热门搜索；表未初始化等异常静默忽略 */
async function recordSearchKeyword(DB, keyword: string) {
  try {
    await DB.prepare(
      `INSERT INTO search_log (keyword, count, last_time) VALUES (?, 1, DATETIME('now'))
       ON CONFLICT(keyword) DO UPDATE SET count = count + 1, last_time = DATETIME('now')`,
    ).bind(keyword).run()
  } catch {}
}

/**
 * 热门搜索词 GET /api/search/hot?limit=10
 * 取近 30 天内搜索次数最多的词；search_log 未建表时返回空数组，不影响搜索
 */
export async function handleGetHotKeywords(request, env) {
  const url = new URL(request.url)
  const rawLimit = Number(url.searchParams.get('limit'))
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 10, 1), 20)
  try {
    const { results } = await env.DB.prepare(
      `
      SELECT keyword, count
      FROM search_log
      WHERE last_time >= DATETIME('now', '-30 day')
      ORDER BY count DESC, last_time DESC
      LIMIT ?
    `,
    ).bind(limit).all()
    const data = (results || []).map(row => ({
      keyword: String(row.keyword || ''),
      count: Number(row.count) || 0,
    }))
    return jsonResp({ code: 200, msg: '请求成功', data })
  } catch {
    return jsonResp({ code: 200, msg: '请求成功', data: [] })
  }
}

/**
 * 多音源搜索 GET /api/music/search
 * 按 source 请求不同上游接口，并把结果统一成 Song 字段结构
 */
export async function handleSearchMusic(request, env) {
  const url = new URL(request.url)
  const keyword = url.searchParams.get('keyword')?.trim() || ''
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const num = Math.max(1, Number(url.searchParams.get('num')) || 30)
  const source = url.searchParams.get('source') || ''
  if (!keyword) {
    return jsonResp({ code: 400, msg: 'keyword 不能为空' })
  }
  // 管理员已禁用的播放源不允许搜索
  if (!(await isSourceEnabled(env.DB, source))) {
    return jsonResp({ code: 400, msg: '该播放源已停用' })
  }
  const api = buildSearchApiUrl(source, keyword, page, num)
  if (!api) {
    return jsonResp({ code: 400, msg: '不支持的 source' })
  }

  // 只统计第一页的真实搜索，翻页不重复计数
  if (page === 1 && keyword.length <= 30)
    await recordSearchKeyword(env.DB, keyword)

  try {
    const fetchJson = async (target: string) => {
      const fetchRes = await fetch(target, {
        method: 'GET',
        signal: AbortSignal.timeout(25000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Referer': new URL(target).origin,
        },
      })
      return fetchRes.json()
    }

    let data: any = await fetchJson(api)
    // 网易云官方搜索可能因风控返回空，回退聚合接口兜底
    if (source === 'netease' && !(data?.result?.songs?.length))
      data = await fetchJson(buildNeteaseSearchFallbackUrl(keyword, page, num))
    return jsonResp({ code: 200, data: normalizeSearchResults(source, data) })
  } catch (err) {
    console.error('搜索接口异常', { source, keyword, api, err: err.message })
    return jsonResp({ code: 5001, msg: '服务繁忙', data: [] })
  }
}

/**
 * 直连播放地址 GET /api/song/direct-url?id=<歌曲id>
 * 直接返回解析后的上游直链，前端可在切歌前预取，切换时直接用直链播放。
 * 接口需要有效用户 token，解析请求不再通过公开音频地址暴露。
 */
export async function handleSongDirectUrl(request, env) {
  const url = new URL(request.url)
  // 对外 id 是编码串（s_xxx_xxxxxxx），需要先解码成数据库自增 id
  const songId = decodeId(ID_KIND.song, url.searchParams.get('id') || '')
  if (!songId) {
    return jsonResp({ code: 400, msg: 'id 不合法' })
  }
  const row = await env.DB.prepare(
    'SELECT id, title, artist, source, source_song_id FROM songs WHERE id = ?',
  ).bind(songId).first()
  if (!row) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  const source = String(row.source || '')
  const sourceId = String(row.source_song_id || '')
  const sourceStatus = await getSourceStatusMap(env.DB)
  const currentStatus = sourceStatus.get(source)
  // 管理员手动禁用的源不绕过；自动禁用 / 解析失败时尝试同名同歌手的其他启用源
  if (currentStatus === 0) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  const candidates: Array<{ source: string, id: string }> = []
  const seen = new Set<string>()
  const addCandidate = (src: any, sid: any) => {
    const s = String(src || '').trim()
    const id = String(sid || '').trim()
    if (!s || !id)
      return
    const key = `${s}\u0000${id}`
    if (seen.has(key))
      return
    seen.add(key)
    candidates.push({ source: s, id })
  }
  if (currentStatus === 1)
    addCandidate(source, sourceId)
  const artist = String(row.artist || '').trim()
  const title = String(row.title || '').trim()
  if (artist && title) {
    const { results } = await env.DB.prepare(
      `SELECT source, source_song_id FROM songs
       WHERE TRIM(artist) = ? AND TRIM(title) = ?
         AND source IS NOT NULL AND source != ''
         AND source_song_id IS NOT NULL AND source_song_id != ''
       ORDER BY id ASC LIMIT 8`,
    ).bind(artist, title).all()
    for (const alt of results || []) {
      const altSource = String(alt.source || '').trim()
      // 只用启用中的源替代
      if (sourceStatus.get(altSource) !== 1)
        continue
      addCandidate(altSource, alt.source_song_id)
      if (candidates.length >= 5)
        break
    }
  }
  let hasError = false
  // 并发解析候选源，谁先成功用谁，避免逐个等待导致前端超时
  const attempts = candidates
    .filter(candidate => !!buildSongApiUrl(candidate.source, candidate.id))
    .map(async (candidate) => {
      const directUrl = await resolveDirectUrl(env, candidate.source, candidate.id)
      if (!directUrl) {
        if (directUrl === null)
          hasError = true
        throw new Error('no direct url')
      }
      return directUrl
    })
  if (!attempts.length) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  try {
    const directUrl = await Promise.any(attempts)
    return jsonResp({ code: 200, data: { url: directUrl } })
  } catch {
    if (hasError) {
      return jsonResp({ code: 500, msg: '服务繁忙' })
    }
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
}

/**
 * 解析歌曲真实播放直链（含跳转后的最终地址）
 * 返回 '' 表示资源不存在，null 表示解析过程异常
 */
async function resolveDirectUrl(env, source: string, sourceId: string): Promise<string | null> {
  const apiUrl = buildSongApiUrl(source, sourceId)
  if (!apiUrl)
    return ''
  try {
    const fetchJson = async (target: string) => {
      const res = await fetch(target, {
        signal: AbortSignal.timeout(25000),
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Referer': new URL(target).origin,
        },
      })
      return res.json()
    }
    let finalUrl = ''
    const data: any = await fetchJson(apiUrl)
    switch (source) {
      case 'netease': {
        // meting 主解析：先拿 url 字段，若空则 musicjx 备用
        let originUrl = data?.[0]?.url
        if (!originUrl) {
          const fb: any = await fetchJson(buildNeteaseSongFallbackUrl(sourceId))
          originUrl = fb?.song?.audioUrl
        }
        if (!originUrl) break
        const resp = await fetch(originUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Referer': new URL(originUrl).origin,
          },
          signal: AbortSignal.timeout(10000),
          redirect: 'follow',
        })
        finalUrl = resp.url
        break
      }
      case 'qq':
        finalUrl = data?.song_play_url
        break
      case 'mitu':
        finalUrl = data?.data?.url
        break
      case 'manboyy': {
        // manboyy 详情接口直接返回 mp3 直链
        finalUrl = data?.url
        // 兜底：http 转 https
        if (finalUrl?.startsWith('http://'))
          finalUrl = finalUrl.replace(/^http:\/\//, 'https://')
        break
      }
    }
    return finalUrl
  } catch (err) {
    console.error('播放地址解析异常', { source, sourceId, apiUrl, err: err.message })
    return null
  }
}

/** 收藏列表 GET /api/favorite/list */
