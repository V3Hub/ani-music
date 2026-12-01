// proxifly/free-proxy-list CN HTTP 代理池
//
// 流程（只有一条路径，不做任何降级）：
//   1. 拉取 proxifly CN 代理列表（jsdelivr 单源）
//   2. 候选代理分成 3 组，2 秒内全部嗅探完（百度，只保留 800ms 内有响应的）
//   3. 嗅探结果按耗时升序，先试最快的代理；失败换下一个可用代理，再失败直接报错
//   4. 代理池整体缓存 5 分钟，过期后重新拉取并重新嗅探
//   5. 网络层失败的代理标记失效（10 分钟内不再使用）
//
// 访问目标地址本身不设超时；任何一步失败都直接抛错并带上具体错误原因，不静默降级

const { env: procEnv } = require('node:process')
const { ProxyAgent, fetch: undiciFetch } = require('undici')

/** 原始代理列表缓存时长：proxifly 每 5 分钟更新一次，这里同步 5 分钟 */
const LIST_TTL_MS = 5 * 60 * 1000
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

const state = {
  /** 嗅探通过的代理：[{ proxy, ms }]，按 ms 升序 */
  raw: [],
  rawFetchedAt: 0,
  fetching: false,
  attempts: 0,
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
  const message = (cause && cause.message) || (err && err.message) || ''
  // agent 被关闭时 undici 抛的是 "Request was cancelled."，本质仍是我们主动 abort 的超时
  if (name === 'AbortError' || name === 'TimeoutError' || /cancelled|aborted/i.test(message))
    return 'timeout'
  const code = (cause && cause.code) || (err && err.code)
  if (code)
    return code
  return message || 'unknown'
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
 * 不设超时：访问目标地址要多久就等多久
 * @returns {Promise<{ status: number, headers: Headers, body: Uint8Array, proxy: string }>} 上游响应
 */
async function attempt(proxyUrl, target, headers) {
  const agent = new ProxyAgent(proxyUrl)
  try {
    const res = await undiciFetch(target, {
      dispatcher: agent,
      redirect: 'follow',
      headers,
    })
    const body = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, headers: res.headers, body, proxy: proxyUrl }
  } finally {
    agent.close().catch(() => {})
  }
}

// 嗅探目标：默认百度首页（可用 env.PROBE_URL 覆盖）
const PROBE_URL = procEnv.PROBE_URL || 'https://www.baidu.com/'
/** 只保留 800ms 内能响应的代理 */
const PROBE_MAX_MS = 800
/** 候选代理分成 3 组并行嗅探 */
const PROBE_GROUPS = 3
/** 全部嗅探必须在这 2 秒内完成，超时的直接放弃 */
const PROBE_TOTAL_MS = 2000

/** 请求失败后换下一个代理的次数（只换一次，再失败直接报错） */
const RETRY_MAX = 1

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
 * @returns {Promise<{ ms: number, reason: string }>} 成功时 ms 为耗时、reason 为空；失败时 ms 为 0、reason 为具体原因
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
      return { ms: 0, reason: 'empty-status' }
    // 不吃 body，直接释放连接
    res.body?.cancel().catch(() => {})
    return { ms: Date.now() - startedAt, reason: '' }
  } catch (err) {
    return { ms: 0, reason: describeError(err) }
  } finally {
    clearTimeout(timer)
    agent.close().catch(() => {})
  }
}

/** 候选分成 3 组并行嗅探，整体 2 秒内完成；只返回 800ms 内有响应的代理及耗时 */
async function probeProxies(list) {
  const deadline = Date.now() + PROBE_TOTAL_MS
  const groups = Array.from({ length: PROBE_GROUPS }, () => [])
  list.forEach((proxy, index) => groups[index % PROBE_GROUPS].push(proxy))

  const results = await Promise.all(groups.map(async (group, groupIndex) => {
    const ok = []
    const reasons = new Map()
    await Promise.all(group.map(async (proxy) => {
      if (Date.now() >= deadline)
        return
      const { ms, reason } = await probeOne(proxy)
      if (ms > 0) {
        ok.push({ proxy, ms })
        return
      }
      const key = reason || 'unknown'
      reasons.set(key, (reasons.get(key) || 0) + 1)
    }))
    // 每组单独给出失败原因分布，便于判断是代理 IP 不可用还是被超时取消
    const failed = [...reasons.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => `${reason}x${count}`)
      .join(', ') || '-'
    console.info(`[proxy-pool] 组${groupIndex + 1}/${PROBE_GROUPS} 候选=${group.length} 通过=${ok.length} 失败=${failed}`)
    return ok
  }))

  return results.flat()
}

/** 拉取候选代理并嗅探，只返回 800ms 内有响应的代理（按耗时升序）；任一环节失败直接抛错 */
async function buildList() {
  const candidates = shuffle([...new Set(await fetchList(PROXY_COUNTRY))])
    .filter(proxy => !isDead(proxy))
    .slice(0, CANDIDATE_CAP)
  if (candidates.length === 0)
    throw new Error('候选代理为空')

  const verified = await probeProxies(candidates)
  verified.sort((a, b) => a.ms - b.ms)
  console.info(`[proxy-pool] 候选=${candidates.length} 嗅探通过=${verified.length} 最快=${verified[0] ? `${verified[0].ms}ms` : '-'}`)

  if (verified.length === 0)
    throw new Error(`嗅探全部失败（候选 ${candidates.length} 个，均未在 ${PROBE_MAX_MS}ms 内响应）`)

  return verified
}

/** 取代理池；缓存 5 分钟，过期后重新拉取并重新嗅探，失败直接抛错 */
async function getRawList(force = false) {
  const fresh = state.raw.length > 0 && Date.now() - state.rawFetchedAt < LIST_TTL_MS
  if (!force && fresh)
    return state.raw
  // 并发请求共享同一次拉取，避免冷启动时多个请求各拉一遍
  if (inflight)
    return inflight

  state.fetching = true
  inflight = buildList()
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
 * 通过 CN 代理请求目标地址：优先用嗅探最快的代理
 * 失败（含 HTTP/2 流重置等网络层错误）就换下一个可用代理重试一次，仍失败直接抛错
 *
 * @param {string} target 目标 URL
 * @param {object} [options]
 * @param {object} [options.headers] 透传到目标的请求头
 * @param {(status: number) => boolean} [options.accept] 判定响应是否可接受
 * @returns {Promise<{ status: number, headers: Headers, body: Uint8Array, proxy: string }>} 上游响应
 */
async function raceProxies(target, options = {}) {
  const { headers, accept } = options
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

  // 取嗅探最快的代理（已按 800ms 内的耗时升序），跳过已标记失效的
  let list = (await getRawList(false)).filter(item => !isDead(item.proxy))
  // 池里全部失效时立刻重嗅探一次，避免唯一代理挂掉后 5 分钟内彻底不可用
  if (list.length === 0)
    list = (await getRawList(true)).filter(item => !isDead(item.proxy))
  if (list.length === 0)
    throw new Error(`没有可用代理（${state.dead.size} 个已标记失效，等待 ${Math.round(DEAD_TTL_MS / 60000)} 分钟后再试）`)

  // 最多尝试 RETRY_MAX + 1 个代理：失败换下一个，再失败直接报错
  const maxTries = Math.min(list.length, RETRY_MAX + 1)
  let lastErr = null

  for (let i = 0; i < maxTries; i++) {
    const item = list[i]
    state.attempts += 1
    let res
    try {
      res = await attempt(item.proxy, target, reqHeaders)
    } catch (err) {
      // 网络层失败 → 标记失效，下次直接忽略
      markDead(item.proxy)
      lastErr = err
      if (i + 1 < maxTries) {
        console.info(`[proxy-pool] 代理失败，换下一个 host=${host} proxy=${item.proxy} reason=${describeError(err)}`)
        continue
      }
      break
    }
    if (!isAcceptable(res.status))
      throw new Error(`代理响应不可接受（${item.proxy} 返回 HTTP ${res.status}，目标 ${host}）`)
    console.info(`[proxy-pool] OK host=${host} proxy=${item.proxy} status=${res.status}`)
    return res
  }

  if (maxTries === 1)
    throw new Error(`代理请求失败且没有其他可用代理（${list[0].proxy}，嗅探 ${list[0].ms}ms：${describeError(lastErr)}）`)
  throw new Error(`代理请求失败（已换 ${maxTries} 个，最后一个：${describeError(lastErr)}）`)
}

module.exports = {
  raceProxies,
  getRawList,
  LIST_TTL_MS,
}
