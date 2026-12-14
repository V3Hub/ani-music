import { jsonResp } from './http'
import { buildSongApiUrl } from './upstream'

/**
 * 服务状态 GET /api/status
 *
 * 供公开的状态页展示：接口自身、数据库、KV，以及各启用播放源的上游连通性与耗时。
 * 上游探测成本较高（每个源一次真实请求），所以在实例内缓存 30 秒，
 * 并发访问不会把探测压力放大到上游。
 */
const PROBE_TIMEOUT = 4000
const STATUS_CACHE_TTL = 30 * 1000
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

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
  sources: Array<{ source: string, name: string, ok: boolean, ms: number, code: number, error: string }>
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

async function buildStatus(request: Request, env: any): Promise<StatusPayload> {
  const { results } = await env.DB.prepare(
    'SELECT source, name FROM song_sources WHERE enabled = 1 ORDER BY sort ASC, source ASC',
  ).all()
  const sources = (results || []).map((row: any) => ({
    source: String(row.source || ''),
    name: String(row.name || row.source || ''),
  }))

  const [db, kv] = await Promise.all([probeDb(env.DB), probeKv(env.HOT_KV)])
  // 用 id=1 打一次解析接口：这就是真实的播放地址解析链路，最能反映「能不能播」
  const probes = await Promise.all(
    sources.map(item => probe(buildSongApiUrl(item.source, '1') || '')),
  )

  const sourceRows = sources.map((item, index) => {
    const result = probes[index]
    return {
      source: item.source,
      name: item.name,
      ok: result?.ok ?? false,
      ms: result?.ms ?? 0,
      code: result?.code ?? 0,
      error: result?.error ?? '',
    }
  })

  const okSources = sourceRows.filter(item => item.ok).length
  let status: StatusPayload['status'] = 'ok'
  if (!db.ok || (sourceRows.length > 0 && okSources === 0))
    status = 'down'
  else if (okSources < sourceRows.length)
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
