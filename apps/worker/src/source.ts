import { requireAdmin } from './auth'
import { jsonResp } from './http'

/**
 * 播放源配置：管理员可启用 / 禁用
 * enabled 取值：1 启用，0 管理员手动禁用，2 自动禁用（播放失败熔断或探测失败，
 * 恢复后由 /api/status 的探测自动改回 1，手动禁用不受影响）
 * 表结构需手动执行 SQL 创建；启用列表在 Worker 实例内缓存 60 秒，启停后立即失效
 */
const ENABLED_TTL = 60 * 1000
let enabledCache: { keys: string[], expireAt: number } | null = null

/** 当前启用的播放源标识列表 */
export async function getEnabledSourceKeys(DB) {
  if (enabledCache && enabledCache.expireAt > Date.now())
    return enabledCache.keys
  const { results } = await DB.prepare(
    'SELECT source FROM song_sources WHERE enabled = 1 ORDER BY sort ASC, source ASC',
  ).all()
  const keys = (results || []).map(row => String(row.source))
  enabledCache = { keys, expireAt: Date.now() + ENABLED_TTL }
  return keys
}

/** 播放源状态表：source → enabled（1 启用 / 0 管理员禁用 / 2 自动禁用） */
export async function getSourceStatusMap(DB) {
  const { results } = await DB.prepare(
    'SELECT source, enabled FROM song_sources',
  ).all()
  const map = new Map<string, number>()
  for (const row of results || [])
    map.set(String(row.source), Number(row.enabled))
  return map
}

/** 仅保留启用播放源的歌曲行，用于后台计算的热歌 / 推荐 / 榜单等列表 */
export function filterEnabledSourceRows(rows, enabledSources: Set<string>) {
  return (rows || []).filter(row => enabledSources.has(String(row?.source || '')))
}

/** 判断播放源是否启用（未配置过的音源按禁用处理） */
export async function isSourceEnabled(DB, source) {
  const keys = await getEnabledSourceKeys(DB)
  return keys.includes(String(source || ''))
}

/** 播放源标识对应的展示名称，未配置时回退为标识本身 */
export async function getSourceName(DB, source) {
  const key = String(source || '')
  if (!key)
    return ''
  const row = await DB.prepare('SELECT name FROM song_sources WHERE source = ?').bind(key).first()
  return row?.name || key
}

/** 启停后清空实例内缓存 */
export function invalidateSourceCache() {
  enabledCache = null
}

/**
 * enabled → 状态语义：
 *  - 1 启用
 *  - 0 管理员手动禁用（不参与自动恢复）
 *  - 2 自动禁用（播放失败熔断 / 探测失败，恢复后自动启用）
 */
function sourceStatus(enabled: number): 'enabled' | 'admin_disabled' | 'auto_disabled' {
  if (enabled === 0)
    return 'admin_disabled'
  if (enabled === 2)
    return 'auto_disabled'
  return 'enabled'
}

/** 全部播放源 GET /api/song/sources（含禁用的，前端置灰不可选；不返回名称） */
export async function handleGetSongSources(_request, env) {
  const { results } = await env.DB.prepare(
    'SELECT source, enabled, sort FROM song_sources ORDER BY sort ASC, source ASC',
  ).all()
  const data = (results || []).map(row => ({
    source: row.source,
    enabled: row.enabled,
    sort: row.sort,
    status: sourceStatus(Number(row.enabled)),
  }))
  return jsonResp({ code: 200, data })
}

/** 管理员：全部播放源列表 GET /api/admin/song-sources（含名称，供管理页展示） */
export async function handleAdminListSongSources(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const { results } = await env.DB.prepare(
    'SELECT source, name, enabled, sort FROM song_sources ORDER BY sort ASC, source ASC',
  ).all()
  const data = (results || []).map(row => ({
    ...row,
    status: sourceStatus(Number(row.enabled)),
  }))
  return jsonResp({ code: 200, data })
}

/** 管理员：启用 / 禁用播放源 POST /api/admin/song-source/toggle body: { source, enabled } */
export async function handleAdminToggleSongSource(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const source = String(body.source || '').trim()
  if (!source)
    return jsonResp({ code: 400, msg: '缺少播放源标识' })
  const enabled = body.enabled ? 1 : 0
  const result = await env.DB.prepare(
    'UPDATE song_sources SET enabled = ? WHERE source = ?',
  ).bind(enabled, source).run()
  if (!result.meta.changes)
    return jsonResp({ code: 404, msg: '播放源不存在' }, 404)
  invalidateSourceCache()
  return jsonResp({ code: 200, msg: enabled ? '已启用' : '已禁用' })
}
