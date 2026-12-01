// proxifly/free-proxy-list CN HTTP 代理池
//
// 流程（只有一条路径，不做任何降级）：
//   1. 拉取 proxifly CN 代理列表（jsdelivr 单源，内存缓存 5 分钟）
//   2. 用百度做嗅探，只保留 300ms 内有响应的代理，并按响应耗时升序排列
//   3. 优先用最快的代理打目标，失败后顺序往后试，首个成功即返回
//   4. 胜出代理按目标 host 缓存 30 分钟，后续同类请求优先复用
//   5. 网络层失败的代理标记失效（10 分钟内不再使用）
//
// 任何一步失败都直接抛错并带上具体错误原因，由调用方记日志，不静默降级

const { env: procEnv } = require('node:process')
const { ProxyAgent, fetch: undiciFetch } = require('undici')

/** 原始代理列表缓存时长：proxifly 每 5 分钟更新一次，这里同步 5 分钟 */
const LIST_TTL_MS = 5 * 60 * 1000
/** 单个目标 host 的胜出代理缓存时长 */
const WINNER_TTL_MS = 30 * 60 * 1000
/** 失效代理的忽略时长：期间不再参与嗅探与竞速 */
const DEAD_TTL_MS = 10 * 60 * 1000

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

// 仅保留 CN 代理：多国混池会引入大量非中国出口，命中率反而下降
const PROXY_COUNTRY = 'CN'

/** 候选上限，避免列表过大拖慢嗅探 */
const CANDIDATE_CAP = 120

// 免费列表里混了不少「TCP 能连但不是 HTTP 代理」的端口（SSH / SOCKS / 数据库等），
// 它们会一直挂到超时才失败，白占样本，直接剔除
const BOGUS_PORTS = new Set([
  21,
  22,
  23,
  25,
  53,
  110,
  143,
  465,
  587,
  993,
  995,
  1080,
  4145,
  3306,
  5432,
  6379,
  27017,
])

// 仅使用 jsdelivr：raw.githubusercontent 在不同边缘节点会返回新旧不一的快照
function listUrls(code) {
  // 只用 jsdelivr（国内可达性更好）；加 5 分钟粒度的版本参数，避开陈旧缓存。
  // 免费代理寿命极短，旧快照里基本都是死代理
  const bucket = Math.floor(Date.now() / (5 * 60 * 1000))
  return [
    `https://cdn.jsdelivr.net/gh/proxifly/free-proxy-list@main/proxies/countries/${code}/data.json?v=${bucket}`,
  ]
}

/** 竞速默认参数：整体预算 20s，单代理 8s，每批 5 并发（按嗅探耗时从快到慢取） */
const DEFAULTS = {
  deadlineMs: 20000,
  attemptMs: 8000,
  // 只取最快的一小批并发打目标，谁先成功用谁，避免冷启动时开太多外连
  batchSize: 5,
}

const state = {
  /** 嗅探通过的代理：[{ proxy, ms }]，按 ms 升序 */
  raw: [],
  rawFetchedAt: 0,
  fetching: false,
  attempts: 0,
  winners: new Map(),
  /** 失效代理：proxy -> 失效截止时间戳，期间忽略 */
  dead: new Map(),
}

/** 标记代理失效，在 DEAD_TTL_MS 内不再使用 */
function markDead(proxy) {
  if (proxy)
    state.dead.set(proxy, Date.now() + DEAD_TTL_MS)
}

/** 判断代理是否仍在失效期内；顺带清理过期项 */
function isDead(proxy) {
  const until = state.dead.get(proxy)
  if (!until)
    return false
  if (Date.now() >= until) {
    state.dead.delete(proxy)
    return false
  }
  return true
}

/** 进行中的列表拉取（并发请求共享同一个 Promise） */
let inflight = null

/** 归一化错误描述：区分超时 / 具体系统错误码（undici 把原因包在 err.cause 里） */
function describeError(err) {
  const cause = err && err.cause
  const name = (cause && cause.name) || (err && err.name) || ''
  if (name === 'AbortError' || name === 'TimeoutError')
    return 'timeout'
  const code = (cause && cause.code) || (err && err.code)
  if (code)
    return code
  return (cause && cause.message) || (err && err.message) || 'unknown'
}

/** 把失败原因聚合成 `timeoutx58, ECONNREFUSEDx2` 这种一眼能看的摘要（错误格式：`代理地址 原因`） */
function summarizeErrors(errors) {
  const counts = new Map()
  for (const line of errors) {
    const reason = line.slice(line.indexOf(' ') + 1)
    counts.set(reason, (counts.get(reason) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => `${reason}x${count}`)
    .join(', ')
}

/** Fisher-Yates 洗牌（返回新数组） */
function shuffle(list) {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

/**
 * 用指定代理请求一次目标，读完 body 后立即关闭 agent
 * @returns {Promise<{ status: number, headers: Headers, body: Uint8Array, proxy: string }>} 上游响应
 */
async function attempt(proxyUrl, target, headers, attemptMs) {
  const agent = new ProxyAgent(proxyUrl)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), attemptMs)
  try {
    const res = await undiciFetch(target, {
      dispatcher: agent,
      signal: controller.signal,
      redirect: 'follow',
      headers,
    })
    const body = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, headers: res.headers, body, proxy: proxyUrl }
  } finally {
    clearTimeout(timer)
    agent.close().catch(() => {})
  }
}

/**
 * 并发跑一批请求，第一个成功即返回；全部失败返回 { ok: false, errors }
 * 传入的 Promise 只会 resolve 成 { ok, res } 或 { ok: false, err }，不会 reject
 */
function firstSuccess(promises) {
  return new Promise((resolve) => {
    let pending = promises.length
    const errors = []
    if (pending === 0) {
      resolve({ ok: false, errors })
      return
    }
    for (const promise of promises) {
      promise.then((result) => {
        if (result.ok) {
          resolve(result)
          return
        }
        errors.push(result.err)
        pending -= 1
        if (pending === 0)
          resolve({ ok: false, errors })
      })
    }
  })
}

// 嗅探目标：默认百度首页（可用 env.PROBE_URL 覆盖）
const PROBE_URL = procEnv.PROBE_URL || 'https://www.baidu.com/'
/** 只保留 300ms 内能响应的代理 */
const PROBE_MAX_MS = 300
const PROBE_CONCURRENCY = 40
/** 嗅探阶段最多占用多少毫秒，剩下的预算留给竞速 */
const PROBE_BUDGET_MS = 5000

/** 拉取代理列表（jsdelivr 单源），失败直接抛错 */
async function fetchList(code) {
  const [url] = listUrls(code)
  const resp = await undiciFetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(8000),
  })
  if (!resp.ok)
    throw new Error(`拉取 ${code} 列表失败: HTTP ${resp.status}`)
  const data = await resp.json()
  if (!Array.isArray(data))
    throw new TypeError(`拉取 ${code} 列表失败: 响应格式异常`)
  return data
    .filter(p => p
      // 只要 http 代理：https 代理在 undici 下对 IP 主机做 TLS SNI 会抛
      // ERR_INVALID_ARG_VALUE，实测全部不可用
      && p.protocol === 'http'
      && typeof p.ip === 'string'
      && typeof p.port === 'number'
      && p.port > 0
      && p.port < 65536
      && !BOGUS_PORTS.has(p.port))
    .map(p => `${p.protocol}://${p.ip}:${p.port}`)
}

/**
 * 用单个代理嗅探百度：PROBE_MAX_MS 内拿到响应才算可用
 * @returns {Promise<number>} 响应耗时（ms），失败返回 0
 */
async function probeOne(proxyUrl) {
  const agent = new ProxyAgent(proxyUrl)
  const controller = new AbortController()
  const startedAt = Date.now()
  const timer = setTimeout(() => controller.abort(), PROBE_MAX_MS)
  try {
    const res = await undiciFetch(PROBE_URL, {
      dispatcher: agent,
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': UA, 'Accept': 'text/html' },
    })
    if (res.status <= 0)
      return 0
    // 不吃 body，直接释放连接
    res.body?.cancel().catch(() => {})
    return Date.now() - startedAt
  } catch {
    return 0
  } finally {
    clearTimeout(timer)
    agent.close().catch(() => {})
  }
}

/** 并发嗅探，只返回 300ms 内有响应的代理及耗时；到 deadline 提前收工 */
async function probeProxies(list, deadline) {
  const ok = []
  let cursor = 0
  const stopAt = deadline || Infinity

  async function worker() {
    while (cursor < list.length && Date.now() < stopAt) {
      const proxy = list[cursor++]
      const ms = await probeOne(proxy)
      if (ms > 0)
        ok.push({ proxy, ms })
    }
  }

  await Promise.all(Array.from({ length: PROBE_CONCURRENCY }, worker))
  return ok
}

/** 拉取候选代理并嗅探，只返回 300ms 内有响应的代理（按耗时升序）；任一环节失败直接抛错 */
async function buildList(deadline) {
  const candidates = shuffle([...new Set(await fetchList(PROXY_COUNTRY))])
    .filter(proxy => !isDead(proxy))
    .slice(0, CANDIDATE_CAP)
  if (candidates.length === 0)
    throw new Error('候选代理为空')

  const probeDeadline = Math.min(deadline || Infinity, Date.now() + PROBE_BUDGET_MS)
  const verified = await probeProxies(candidates, probeDeadline)
  verified.sort((a, b) => a.ms - b.ms)
  console.info(`[proxy-pool] 候选=${candidates.length} 嗅探通过=${verified.length} 最快=${verified[0] ? `${verified[0].ms}ms` : '-'}`)

  if (verified.length === 0)
    throw new Error(`嗅探全部失败（候选 ${candidates.length} 个，均未在 ${PROBE_MAX_MS}ms 内响应）`)

  return verified
}

/** 取代理池；超过 5 分钟或强制时重建，失败直接抛错 */
async function getRawList(force = false, deadline) {
  const fresh = state.raw.length > 0 && Date.now() - state.rawFetchedAt < LIST_TTL_MS
  if (!force && fresh)
    return state.raw
  // 并发请求共享同一次拉取，避免冷启动时多个请求各拉一遍
  if (inflight)
    return inflight

  state.fetching = true
  inflight = buildList(deadline)
    .then((raw) => {
      state.raw = raw
      state.rawFetchedAt = Date.now()
      console.info(`[proxy-pool] 列表已更新 count=${raw.length}`)
      return raw
    })
    .finally(() => {
      inflight = null
      state.fetching = false
    })
  return inflight
}

/**
 * 通过 CN 代理竞速请求目标地址
 *
 * @param {string} target 目标 URL
 * @param {object} [options]
 * @param {number} [options.deadlineMs] 整体时间预算
 * @param {number} [options.attemptMs] 单次尝试超时
 * @param {number} [options.batchSize] 每批并发数
 * @param {object} [options.headers] 透传到目标的请求头
 * @param {(status: number) => boolean} [options.accept] 判定响应是否可接受
 * @returns {Promise<{ status: number, headers: Headers, body: Uint8Array, proxy: string }>} 竞速胜出的上游响应
 */
async function raceProxies(target, options = {}) {
  const { deadlineMs, attemptMs, batchSize, headers, accept } = { ...DEFAULTS, ...options }
  const parsed = new URL(target)
  const host = parsed.host
  const isAcceptable = accept || (status => status >= 200 && status < 400)
  const reqHeaders = headers || {
    'User-Agent': UA,
    'Referer': `${parsed.origin}/`,
    'Origin': parsed.origin,
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  }

  // 整体预算从进入函数就开始计时，列表拉取也算在内
  const deadline = Date.now() + deadlineMs
  const remainMs = () => deadline - Date.now()

  // 1. 命中缓存的胜出代理 → 单次尝试，省掉竞速开销
  const winner = state.winners.get(host)
  if (winner && Date.now() - winner.ts < WINNER_TTL_MS && !isDead(winner.proxy)) {
    try {
      const res = await attempt(winner.proxy, target, reqHeaders, Math.min(attemptMs, Math.max(1000, remainMs())))
      state.attempts += 1
      if (isAcceptable(res.status))
        return res
    } catch {
      // 缓存代理网络层不可用：标记失效，走下面的竞速
      markDead(winner.proxy)
    }
    state.winners.delete(host)
  }

  // 2. 取嗅探最快的一批（已按 300ms 内的耗时升序），跳过已标记失效的
  const raw = (await getRawList(false, deadline)).filter(item => !isDead(item.proxy))

  if (raw.length === 0)
    throw new Error(`没有可用代理（${state.dead.size} 个已标记失效，等待 ${Math.round(DEAD_TTL_MS / 60000)} 分钟后再试）`)

  const errors = []
  let tried = 0
  let cursor = 0

  while (cursor < raw.length) {
    const remain = remainMs()
    if (remain <= 1000)
      break
    const batch = raw.slice(cursor, cursor + batchSize)
    cursor += batch.length
    const perAttempt = Math.min(attemptMs, remain)

    const result = await firstSuccess(batch.map((item) => {
      tried += 1
      return attempt(item.proxy, target, reqHeaders, perAttempt)
        .then((res) => {
          state.attempts += 1
          if (isAcceptable(res.status))
            return { ok: true, res }
          // 能连通但目标拒绝：不算代理失效，只记原因
          return { ok: false, proxy: item.proxy, reason: `HTTP ${res.status}`, fatal: false }
        })
        .catch(err => ({
          ok: false,
          proxy: item.proxy,
          reason: describeError(err),
          fatal: true,
        }))
    }))

    if (result.ok) {
      state.winners.set(host, { proxy: result.res.proxy, ts: Date.now() })
      console.info(`[proxy-pool] OK host=${host} proxy=${result.res.proxy} status=${result.res.status}`)
      return result.res
    }
    // 网络层失败 → 标记失效，下次直接忽略
    for (const item of result.errors) {
      if (item.fatal)
        markDead(item.proxy)
      errors.push(`${item.proxy} ${item.reason}`)
    }
  }

  throw new Error(`代理竞速失败（尝试 ${tried} 个: ${summarizeErrors(errors)}）示例: ${errors.slice(0, 2).join(' | ')}`)
}

module.exports = {
  raceProxies,
  getRawList,
  LIST_TTL_MS,
}
