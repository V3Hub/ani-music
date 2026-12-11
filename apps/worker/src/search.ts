import { decodeId, ID_KIND } from './id'
import { jsonResp } from './http'
import { buildNeteaseSearchFallbackUrl, buildNeteaseSongFallbackUrl, buildSearchApiUrl, buildSongApiUrl } from './upstream'
import { isSourceEnabled } from './source'

export function normalizeSearchResults(source, data) {
  switch (source) {
    case 'netease': {
      // 网易云官方云搜索结构
      if (Array.isArray(data?.result?.songs)) {
        return data.result.songs.map(item => ({
          id: item.id,
          source,
          title: item.name || '',
          pic: String(item.al?.picUrl || '').replace(/^http:\/\//, 'https://'),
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
            pic: item.cover || '',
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
            pic: item.pic || '',
            singer: item.artist || '',
          }))
        : []
    case 'manboyy':
      return Array.isArray(data)
        ? data.map(item => ({
            id: String(item.id || ''),
            source,
            title: item.name || '',
            pic: String(item.img || '').replace(/^http:\/\//, 'https://'),
            singer: item.artist_name || '',
          }))
        : []
    default:
      return []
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
 * 播放地址 GET /api/song/stream/<加密歌曲id>
 * 路径携带加密后的歌曲 id，播放源与上游 id 从 songs 表读取
 * 解析上游直链后 302 跳转（netease 需二次请求拿真实地址）
 * 该地址会写入 songs.audio_url 供 audio 元素直接播放，浏览器无法携带 Authorization，必须免 token
 */
export async function handleSongStreamRedirect(request, env) {
  const url = new URL(request.url)
  const code = decodeURIComponent(url.pathname.slice('/api/song/stream/'.length))
  const songId = decodeId(ID_KIND.song, code)
  if (!songId) {
    return jsonResp({ code: 400, msg: '资源不存在' })
  }
  const row = await env.DB.prepare(
    'SELECT source, source_song_id FROM songs WHERE id = ?',
  ).bind(songId).first()
  if (!row) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  const source = String(row.source || '')
  const sourceId = String(row.source_song_id || '')
  if (!source || !sourceId) {
    return jsonResp({ code: 400, msg: '资源不存在' })
  }
  // 禁用播放源的歌曲不再提供播放地址
  if (!(await isSourceEnabled(env.DB, source))) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  if (!buildSongApiUrl(source, sourceId)) {
    return jsonResp({ code: 400, msg: '不支持的 source' })
  }
  const finalUrl = await resolveDirectUrl(env, source, sourceId)
  if (finalUrl === null) {
    return jsonResp({ code: 500, msg: '服务繁忙' })
  }
  if (!finalUrl) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  return Response.redirect(finalUrl, 302)
}

/**
 * 直连播放地址 GET /api/song/direct-url?id=<歌曲id>
 * 直接返回解析后的上游直链，前端可在切歌前预取，切换时直接用直链播放，
 * 省掉「请求 stream → 上游解析 → 302」这段首包耗时。免 token，与 stream 接口一致。
 */
export async function handleSongDirectUrl(request, env) {
  const url = new URL(request.url)
  // 对外 id 是编码串（s_xxx_xxxxxxx），需要先解码成数据库自增 id
  const songId = decodeId(ID_KIND.song, url.searchParams.get('id') || '')
  if (!songId) {
    return jsonResp({ code: 400, msg: 'id 不合法' })
  }
  const row = await env.DB.prepare(
    'SELECT source, source_song_id FROM songs WHERE id = ?',
  ).bind(songId).first()
  if (!row) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  const source = String(row.source || '')
  const sourceId = String(row.source_song_id || '')
  if (!source || !sourceId) {
    return jsonResp({ code: 400, msg: '资源不存在' })
  }
  if (!(await isSourceEnabled(env.DB, source))) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  if (!buildSongApiUrl(source, sourceId)) {
    return jsonResp({ code: 400, msg: '不支持的 source' })
  }
  const directUrl = await resolveDirectUrl(env, source, sourceId)
  if (directUrl === null) {
    return jsonResp({ code: 500, msg: '服务繁忙' })
  }
  if (!directUrl) {
    return jsonResp({ code: 404, msg: '资源不存在' })
  }
  return jsonResp({ code: 200, data: { url: directUrl } })
}

/**
 * 解析歌曲真实播放直链（含跳转后的最终地址）
 * 由 stream 的 302 跳转与 direct-url 的 JSON 返回共用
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
