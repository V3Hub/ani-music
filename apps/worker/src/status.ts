import { jsonResp } from './http'
import { invalidateSourceCache } from './source'
import { buildSongApiUrl } from './upstream'

/** 最轻量健康检查 GET /api/health：业务处理不查库、不探测上游，专用于接口测速 */
export async function handleHealthCheck() {
  return jsonResp({ code: 200, msg: 'ok', data: { status: 'ok', time: new Date().toISOString() } })
}

/**
 * 服务状态 GET /api/status
 *
 * 供公开的状态页展示：数据库、KV，以及各播放源的上游连通性与耗时。
 * 上游探测成本较高（每个源一次真实请求），所以在实例内缓存 30 秒，
 * 并发访问不会把探测压力放大到上游。
 *
 * 探测结果同时用于播放源熔断：连续失败自动禁用、恢复后自动启用。
 */
const PROBE_TIMEOUT = 4000
const STATUS_CACHE_TTL = 30 * 1000
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

/** 启用中 */
const SOURCE_ENABLED = 1
/** 自动禁用：与管理员手动禁用（0）区分，探测恢复后可自动重新启用 */
const SOURCE_AUTO_DISABLED = 2
/**
 * 连续探测失败多少次才熔断：上游偶发抖动不该直接把播放源摘掉。
 * 计数按实例内存统计（isolate 重启后重新累计），只会让熔断更保守，不会误禁用。
 */
const FAIL_DISABLE_THRESHOLD = 2
/** source → 连续失败次数 */
const probeFailCounts = new Map<string, number>()

interface ProbeResult {
  ok: boolean
  ms: number
  /** 上游 HTTP 状态码，0 表示没拿到响应 */
  code: number
  error: string
}

interface StatusPayload {
  status: 'ok' | 'degraded' | 'down'
  time: string
  region: string
  colo: string
  services: Array<{ key: string, name: string, ok: boolean, ms: number }>
  /** 播放源只下发标识与探测结果，真实平台名称不在前台暴露；enabled 用于区分禁用状态 */
  sources: Array<{ source: string, enabled: number, ok: boolean, ms: number, code: number, error: string }>
  cached: boolean
}

let cachedPayload: { data: StatusPayload, expireAt: number } | null = null

/** 计时执行一次上游请求；只要拿到响应就算连通，4xx/5xx 也计入耗时 */
async function probe(url: string): Promise<ProbeResult> {
  if (!url)
    return { ok: false, ms: 0, code: 0, error: '未配置解析地址' }
  const start = Date.now()
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    })
    // 不读正文，只要响应头就够判断连通性
    res.body?.cancel().catch(() => {})
    return { ok: true, ms: Date.now() - start, code: res.status, error: '' }
  } catch (err: any) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError'
    return { ok: false, ms: Date.now() - start, code: 0, error: timeout ? '请求超时' : '连接失败' }
  }
}

/** 数据库连通性：执行一条最轻量的查询并计时 */
async function probeDb(DB: any) {
  const start = Date.now()
  try {
    await DB.prepare('SELECT 1 AS ok').first()
    return { ok: true, ms: Date.now() - start }
  } catch {
    return { ok: false, ms: Date.now() - start }
  }
}

/** KV 连通性：读一个不存在的 key，能返回空值即视为正常 */
async function probeKv(KV?: any) {
  if (!KV)
    return { ok: false, ms: 0 }
  const start = Date.now()
  try {
    await KV.get('__status_probe__')
    return { ok: true, ms: Date.now() - start }
  } catch {
    return { ok: false, ms: Date.now() - start }
  }
}

/**
 * 探测结果回写播放源启停：
 *  - 启用中且连续多次探测失败 → 自动禁用（enabled = 2）
 *  - 自动禁用且探测恢复 → 自动重新启用（enabled = 1）
 *  - 管理员手动禁用（0）不参与，避免把人工决定覆盖掉
 */
async function syncSourceEnabled(
  env: any,
  sources: Array<{ source: string, enabled: number }>,
  probes: ProbeResult[],
) {
  const updates: Array<{ source: string, enabled: number, from: number }> = []
  sources.forEach((item, index) => {
    const probeOk = probes[index]?.ok ?? false
    // 成功即清零；失败累加，连续失败达到阈值才熔断
    const fails = probeOk ? 0 : (probeFailCounts.get(item.source) || 0) + 1
    probeFailCounts.set(item.source, fails)

    if (item.enabled === SOURCE_ENABLED && !probeOk && fails >= FAIL_DISABLE_THRESHOLD)
      updates.push({ source: item.source, enabled: SOURCE_AUTO_DISABLED, from: SOURCE_ENABLED })
    else if (item.enabled === SOURCE_AUTO_DISABLED && probeOk)
      updates.push({ source: item.source, enabled: SOURCE_ENABLED, from: SOURCE_AUTO_DISABLED })
  })
  if (!updates.length)
    return

  try {
    for (const item of updates) {
      await env.DB.prepare(
        'UPDATE song_sources SET enabled = ? WHERE source = ? AND enabled = ?',
      ).bind(item.enabled, item.source, item.from).run()
    }
    invalidateSourceCache()
    console.warn('[status] 播放源状态已自动调整', updates.map(item => `${item.source}→${item.enabled === SOURCE_ENABLED ? '启用' : '禁用'}`))
  } catch (err) {
    // 状态页是只读展示，回写失败不影响本次探测结果
    console.error('[status] 播放源状态回写失败', err)
  }
}

async function buildStatus(request: Request, env: any): Promise<StatusPayload> {
  // 全部播放源都探测：启用（1）用于整体状态，自动禁用（2）恢复后可自动启用，
  // 管理员手动禁用（0）仅展示连通性，不参与整体状态与自动恢复
  const { results } = await env.DB.prepare(
    'SELECT source, enabled FROM song_sources ORDER BY sort ASC, source ASC',
  ).all()
  const sources = (results || []).map((row: any) => ({
    source: String(row.source || ''),
    enabled: Number(row.enabled) || 0,
  }))

  const [db, kv] = await Promise.all([probeDb(env.DB), probeKv(env.HOT_KV)])
  // 用 id=1 打一次解析接口：这就是真实的播放地址解析链路，最能反映「能不能播」
  const probes = await Promise.all(
    sources.map(item => probe(buildSongApiUrl(item.source, '1') || '')),
  )
  await syncSourceEnabled(env, sources, probes)

  const sourceRows = sources.map((item, index) => {
    const result = probes[index]
    return {
      source: item.source,
      enabled: item.enabled,
      ok: result?.ok ?? false,
      ms: result?.ms ?? 0,
      code: result?.code ?? 0,
      error: result?.error ?? '',
    }
  })

  // 管理员手动禁用（0）不参与整体状态判定
  const activeRows = sourceRows.filter(item => item.enabled !== 0)
  const okSources = activeRows.filter(item => item.ok).length
  let status: StatusPayload['status'] = 'ok'
  if (!db.ok || (activeRows.length > 0 && okSources === 0))
    status = 'down'
  else if (okSources < activeRows.length)
    status = 'degraded'

  const cf = (request as any).cf || {}
  return {
    status,
    time: new Date().toISOString(),
    region: String(cf.country || cf.continent || ''),
    colo: String(cf.colo || ''),
    services: [
      { key: 'db', name: '数据库 D1', ok: db.ok, ms: db.ms },
      { key: 'kv', name: '缓存 KV', ok: kv.ok, ms: kv.ms },
    ],
    sources: sourceRows,
    cached: false,
  }
}

export async function handleServerStatus(request, env) {
  if (cachedPayload && cachedPayload.expireAt > Date.now()) {
    return jsonResp({ code: 200, data: { ...cachedPayload.data, cached: true } })
  }
  const data = await buildStatus(request, env)
  cachedPayload = { data, expireAt: Date.now() + STATUS_CACHE_TTL }
  return jsonResp({ code: 200, data })
}
