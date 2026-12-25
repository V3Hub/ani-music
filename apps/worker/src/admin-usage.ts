import { requireAdmin } from './auth'
import { jsonResp } from './http'

/** Cloudflare 免费版官方限额（每日 / 总量），用于展示已用占比 */
const CF_FREE_LIMITS = {
  workersRequestsPerDay: 100_000,
  workersCpuMsPerInvocation: 10,
  d1RowsReadPerDay: 5_000_000,
  d1RowsWrittenPerDay: 100_000,
  d1StorageBytes: 5 * 1024 ** 3,
  kvReadsPerDay: 100_000,
  kvWritesPerDay: 1_000,
  kvDeletesPerDay: 1_000,
  kvListsPerDay: 1_000,
}

/** 聚合达到 100 次或最早一条超过 30 秒就批量落库，避免每个请求都写 D1 */
const FLUSH_CALLS = 100
const FLUSH_AGE = 30_000
const pending = new Map<string, any>()
let pendingCalls = 0
let firstPendingAt = 0
let flushing: Promise<void> | null = null

function beijingDay(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
}

function metricStatement(DB, row) {
  return DB.prepare(
    `INSERT INTO api_request_stat (day, path, method, calls, errors, total_ms, max_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(day, path, method) DO UPDATE SET
       calls = calls + excluded.calls,
       errors = errors + excluded.errors,
       total_ms = total_ms + excluded.total_ms,
       max_ms = MAX(max_ms, excluded.max_ms)`,
  ).bind(row.day, row.path, row.method, row.calls, row.errors, row.totalMs, row.maxMs)
}

/** 把当前实例累计的数据批量写入；实例回收前未刷新的尾部数据允许丢失 */
export async function flushApiMetrics(env) {
  if (flushing) return flushing
  if (!pending.size) return
  const rows = [...pending.values()]
  pending.clear()
  pendingCalls = 0
  firstPendingAt = 0
  flushing = env.DB.batch(rows.map(row => metricStatement(env.DB, row)))
    .catch((err) => {
      // 表未建或写入失败不能影响业务请求
      console.warn('[api-metric] 写入失败', err?.message || err)
    })
    .finally(() => { flushing = null })
  return flushing
}

/** 在响应完成后异步统计，不记录 query、IP、用户与请求体 */
export function recordApiRequest(path: string, method: string, status: number, ms: number, env, ctx: ExecutionContext) {
  if (method === 'OPTIONS' || path === '/api/admin/usage') return
  const safePath = path.slice(0, 160)
  const day = beijingDay()
  const key = `${day}\n${method}\n${safePath}`
  const row = pending.get(key) || { day, path: safePath, method, calls: 0, errors: 0, totalMs: 0, maxMs: 0 }
  row.calls += 1
  if (status >= 400) row.errors += 1
  row.totalMs += ms
  row.maxMs = Math.max(row.maxMs, ms)
  pending.set(key, row)
  if (!firstPendingAt) firstPendingAt = Date.now()
  pendingCalls += 1
  if (pendingCalls >= FLUSH_CALLS || Date.now() - firstPendingAt >= FLUSH_AGE)
    ctx.waitUntil(flushApiMetrics(env))
}

async function graphQl(env, query: string, variables: Record<string, any>) {
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.CF_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  })
  const body: any = await res.json()
  if (!res.ok || body.errors?.length)
    throw new Error(body.errors?.[0]?.message || `Cloudflare HTTP ${res.status}`)
  return body.data?.viewer?.accounts?.[0] || {}
}

function emptyDayMap(days: string[]) {
  return new Map(days.map(day => [day, { day, requests: 0, errors: 0 }]))
}

/** 官方 Workers / D1 / KV 用量；没有只读 token 时只返回 configured=false */
async function getCloudflareUsage(env) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID)
    return { configured: false }

  const end = new Date()
  const start = new Date(end.getTime() - 6 * 86400_000)
  start.setUTCHours(0, 0, 0, 0)
  const startDate = start.toISOString().slice(0, 10)
  const endDate = end.toISOString().slice(0, 10)
  const todayUtc = endDate
  const days = Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * 86400_000).toISOString().slice(0, 10))
  const accountTag = env.CF_ACCOUNT_ID
  const errors: string[] = []

  const workerQuery = `query ($accountTag: string, $datetimeStart: string, $datetimeEnd: string, $scriptName: string) {
    viewer { accounts(filter: { accountTag: $accountTag }) {
      workersInvocationsAdaptive(limit: 10000, filter: {
        scriptName: $scriptName, datetime_geq: $datetimeStart, datetime_leq: $datetimeEnd
      }) {
        sum { requests errors subrequests }
        quantiles { cpuTimeP50 cpuTimeP99 }
        dimensions { datetime }
      }
    } }
  }`
  const d1Query = `query ($accountTag: string, $start: Date, $end: Date, $databaseId: String) {
    viewer { accounts(filter: { accountTag: $accountTag }) {
      d1AnalyticsAdaptiveGroups(limit: 10000, filter: {
        databaseId: $databaseId, date_geq: $start, date_leq: $end
      }) {
        sum { readQueries writeQueries queryBatchResponseBytes rowsRead rowsWritten }
        quantiles { queryBatchTimeMsP90 }
        dimensions { date }
      }
    } }
  }`
  const kvQuery = `query ($accountTag: string!, $namespaceId: string, $start: Date, $end: Date) {
    viewer { accounts(filter: { accountTag: $accountTag }) {
      kvOperationsAdaptiveGroups(limit: 10000, filter: {
        namespaceId: $namespaceId, date_geq: $start, date_leq: $end
      }) {
        sum { requests }
        dimensions { date actionType }
      }
    } }
  }`

  const settled = await Promise.allSettled([
    graphQl(env, workerQuery, {
      accountTag,
      datetimeStart: start.toISOString(),
      datetimeEnd: end.toISOString(),
      scriptName: 'music-core-worker',
    }),
    graphQl(env, d1Query, { accountTag, start: startDate, end: endDate, databaseId: env.D1_DATABASE_ID }),
    graphQl(env, kvQuery, { accountTag, namespaceId: env.KV_NAMESPACE_ID, start: startDate, end: endDate }),
    fetch(`https://api.cloudflare.com/client/v4/accounts/${accountTag}/d1/database/${env.D1_DATABASE_ID}`, {
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` },
      signal: AbortSignal.timeout(8000),
    }).then(res => res.json()),
  ])

  const workers = {
    requests: 0,
    errors: 0,
    subrequests: 0,
    cpuP50: 0,
    cpuP99: 0,
    todayRequests: 0,
    todayErrors: 0,
    trend: [...emptyDayMap(days).values()],
  }
  const d1 = {
    readQueries: 0,
    writeQueries: 0,
    responseBytes: 0,
    p90Ms: 0,
    sizeBytes: 0,
    rowsReadToday: 0,
    rowsWrittenToday: 0,
  }
  const kv = {
    requests: 0,
    reads: 0,
    writes: 0,
    deletes: 0,
    lists: 0,
    todayRequests: 0,
    todayReads: 0,
    todayWrites: 0,
    todayDeletes: 0,
    todayLists: 0,
  }

  if (settled[0].status === 'fulfilled') {
    const trend = emptyDayMap(days)
    let p50Weight = 0
    for (const row of settled[0].value.workersInvocationsAdaptive || []) {
      const sum = row.sum || {}
      const requests = Number(sum.requests) || 0
      workers.requests += requests
      workers.errors += Number(sum.errors) || 0
      workers.subrequests += Number(sum.subrequests) || 0
      const day = String(row.dimensions?.datetime || '').slice(0, 10)
      const target = trend.get(day)
      if (target) {
        target.requests += requests
        target.errors += Number(sum.errors) || 0
      }
      const p50 = Number(row.quantiles?.cpuTimeP50) || 0
      workers.cpuP50 += p50 * requests
      p50Weight += requests
      workers.cpuP99 = Math.max(workers.cpuP99, Number(row.quantiles?.cpuTimeP99) || 0)
    }
    workers.cpuP50 = p50Weight ? Math.round(workers.cpuP50 / p50Weight) : 0
    workers.cpuP99 = Math.round(workers.cpuP99)
    workers.trend = [...trend.values()]
    const todayBucket = trend.get(todayUtc)
    workers.todayRequests = todayBucket?.requests || 0
    workers.todayErrors = todayBucket?.errors || 0
  } else errors.push(`Workers：${settled[0].reason?.message || '查询失败'}`)

  if (settled[1].status === 'fulfilled') {
    for (const row of settled[1].value.d1AnalyticsAdaptiveGroups || []) {
      const sum = row.sum || {}
      d1.readQueries += Number(sum.readQueries) || 0
      d1.writeQueries += Number(sum.writeQueries) || 0
      d1.responseBytes += Number(sum.queryBatchResponseBytes) || 0
      d1.p90Ms = Math.max(d1.p90Ms, Number(row.quantiles?.queryBatchTimeMsP90) || 0)
      if (String(row.dimensions?.date || '').slice(0, 10) === todayUtc) {
        d1.rowsReadToday += Number(sum.rowsRead) || 0
        d1.rowsWrittenToday += Number(sum.rowsWritten) || 0
      }
    }
    d1.p90Ms = Math.round(d1.p90Ms * 10) / 10
  } else errors.push(`D1：${settled[1].reason?.message || '查询失败'}`)

  if (settled[2].status === 'fulfilled') {
    for (const row of settled[2].value.kvOperationsAdaptiveGroups || []) {
      const count = Number(row.sum?.requests) || 0
      kv.requests += count
      const action = String(row.dimensions?.actionType || '').toLowerCase()
      const isToday = String(row.dimensions?.date || '').slice(0, 10) === todayUtc
      if (isToday) {
        kv.todayRequests += count
        if (action === 'read') kv.todayReads += count
        else if (action === 'write') kv.todayWrites += count
        else if (action === 'delete') kv.todayDeletes += count
        else if (action === 'list') kv.todayLists += count
      }
      if (action === 'read') kv.reads += count
      else if (action === 'write') kv.writes += count
      else if (action === 'delete') kv.deletes += count
      else if (action === 'list') kv.lists += count
    }
  } else errors.push(`KV：${settled[2].reason?.message || '查询失败'}`)

  if (settled[3].status === 'fulfilled') {
    const info: any = settled[3].value
    const result = info?.result || {}
    // D1 REST 接口实际返回 file_size，旧字段 database_size 仅作兼容兜底
    d1.sizeBytes = Number(result.file_size ?? result.database_size) || 0
    if (!info?.success) errors.push(`D1 存储：${info?.errors?.[0]?.message || '查询失败'}`)
  } else errors.push('D1 存储：查询失败')

  return { configured: true, plan: 'free', limits: CF_FREE_LIMITS, days, workers, d1, kv, errors }
}

/** 管理员：服务用量与逐接口统计 GET /api/admin/usage */
export async function handleAdminUsage(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId) return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  await flushApiMetrics(env)

  const end = new Date()
  const start = new Date(end.getTime() - 6 * 86400_000)
  const startDay = beijingDay(start)
  const days = Array.from({ length: 7 }, (_, i) => beijingDay(new Date(start.getTime() + i * 86400_000)))
  const today = beijingDay(end)

  const [trendRes, routeRes, cloudflare] = await Promise.all([
    env.DB.prepare(
      `SELECT day, SUM(calls) AS calls, SUM(errors) AS errors, SUM(total_ms) AS totalMs
       FROM api_request_stat WHERE day >= ? GROUP BY day ORDER BY day`,
    ).bind(startDay).all(),
    env.DB.prepare(
      `SELECT path, method, SUM(calls) AS calls, SUM(errors) AS errors,
              SUM(total_ms) AS totalMs, MAX(max_ms) AS maxMs
       FROM api_request_stat WHERE day >= ?
       GROUP BY path, method ORDER BY calls DESC LIMIT 100`,
    ).bind(startDay).all(),
    getCloudflareUsage(env).catch(err => ({ configured: true, errors: [err?.message || '官方用量查询失败'] })),
  ])

  const trendMap = new Map<string, any>((trendRes.results || []).map((row: any) => [row.day, row]))
  const todayRow: any = trendMap.get(today)
  const calls = Number(todayRow?.calls) || 0
  const errorCount = Number(todayRow?.errors) || 0
  return jsonResp({
    code: 200,
    data: {
      today: {
        calls,
        errors: errorCount,
        errorRate: calls ? Math.round(errorCount / calls * 1000) / 10 : 0,
        avgMs: calls ? Math.round(Number(todayRow?.totalMs || 0) / calls) : 0,
      },
      trends: {
        days,
        calls: days.map(day => Number(trendMap.get(day)?.calls) || 0),
        errors: days.map(day => Number(trendMap.get(day)?.errors) || 0),
      },
      routes: (routeRes.results || []).map(row => ({
        path: row.path,
        method: row.method,
        calls: Number(row.calls) || 0,
        errors: Number(row.errors) || 0,
        avgMs: row.calls ? Math.round(Number(row.totalMs || 0) / Number(row.calls)) : 0,
        maxMs: Number(row.maxMs) || 0,
      })),
      cloudflare,
    },
  })
}
