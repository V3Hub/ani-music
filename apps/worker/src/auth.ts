import { APP_CONFIG } from './config'
import { jsonResp } from './http'
import { hashToken } from './security'

/**
 * 生成真实随机 token：256 位随机数转 base64url（43 字符）
 * token 不嵌入任何用户信息，仅作为查库凭证，无法被离线解析或伪造
 */
export function generateRandomToken() {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** access token 有效期：2 小时 */
export const ACCESS_TOKEN_TTL_MS = 2 * 60 * 60 * 1000
/** refresh token 有效期：30 天，续期时滑动延长（活跃用户持续在线） */
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** 设备类型：同账号按类型互斥（手机 / 平板 / 电脑 / 电视各限一台），不同类型可同时在线 */
export type DeviceType = 'phone' | 'tablet' | 'desktop' | 'tv'
const DEVICE_TYPES: readonly DeviceType[] = ['phone', 'tablet', 'desktop', 'tv']

/** 归一化设备类型：非法值兜底为 desktop，避免脏数据破坏唯一约束 */
export function normalizeDeviceType(raw: unknown): DeviceType {
  const v = String(raw ?? '').trim().toLowerCase()
  return (DEVICE_TYPES as readonly string[]).includes(v) ? (v as DeviceType) : 'desktop'
}

/** 解析 X-Device-Type 请求头：缺失或非法返回 null（全局中间件据此强制要求携带设备类型头） */
export function getDeviceTypeHeader(request): DeviceType | null {
  const raw = request?.headers?.get?.('x-device-type')
  const v = String(raw ?? '').trim().toLowerCase()
  return (DEVICE_TYPES as readonly string[]).includes(v) ? (v as DeviceType) : null
}

/** 从请求中读取设备类型：优先 X-Device-Type 请求头，其次 body.deviceType（仅内部兜底） */
export function getDeviceTypeFromRequest(request, body?): DeviceType {
  return getDeviceTypeHeader(request) || normalizeDeviceType(body?.deviceType)
}

/** 登录时记录的客户端信息：机型 / 系统 / 浏览器（从 User-Agent 解析，解析不出时留空） */
export interface ClientInfo {
  deviceModel: string
  os: string
  browser: string
}

/** 从 User-Agent 解析操作系统（含版本），解析不出时留空 */
function parseOS(ua: string): string {
  if (/Windows NT 10\.0/.test(ua))
    return 'Windows 10/11'
  let m = ua.match(/Windows NT ([\d.]+)/)
  if (m)
    return `Windows NT ${m[1]}`
  m = ua.match(/Windows Phone(?: OS)? ([\d.]+)/)
  if (m)
    return `Windows Phone ${m[1]}`
  m = ua.match(/(?:iPhone|CPU) OS ([\d_]+)/)
  if (m)
    return `iOS ${m[1].replace(/_/g, '.')}`
  m = ua.match(/Mac OS X ([\d_]+)/)
  if (m)
    return `macOS ${m[1].replace(/_/g, '.')}`
  m = ua.match(/Android ([\d.]+)/)
  if (m)
    return `Android ${m[1]}`
  if (/CrOS/.test(ua))
    return 'ChromeOS'
  if (/Linux/.test(ua))
    return 'Linux'
  return ''
}

/** 从 User-Agent 解析浏览器（含版本），优先识别微信 / QQ 等内置浏览器 */
function parseBrowser(ua: string): string {
  const rules: Array<[RegExp, string]> = [
    [/MicroMessenger\/([\d.]+)/, '微信'],
    [/MQQBrowser\/([\d.]+)/, 'QQ浏览器'],
    [/\bQQ\/([\d.]+)/, 'QQ'],
    [/Edg(?:A|iOS)?\/([\d.]+)/, 'Edge'],
    [/OPR\/([\d.]+)/, 'Opera'],
    [/SamsungBrowser\/([\d.]+)/, '三星浏览器'],
    [/FxiOS\/([\d.]+)/, 'Firefox'],
    [/Firefox\/([\d.]+)/, 'Firefox'],
    [/CriOS\/([\d.]+)/, 'Chrome'],
    [/Chrome\/([\d.]+)/, 'Chrome'],
    [/Version\/([\d.]+).*Safari/, 'Safari'],
  ]
  for (const [re, name] of rules) {
    const m = ua.match(re)
    if (m)
      return `${name} ${m[1]}`
  }
  return ''
}

/** 从 User-Agent 解析机型：移动端尽量取具体型号，桌面端统一为 Desktop */
function parseDeviceModel(ua: string): string {
  if (/iPhone/.test(ua))
    return 'iPhone'
  if (/iPad/.test(ua))
    return 'iPad'
  if (/iPod/.test(ua))
    return 'iPod'
  if (/Android/.test(ua)) {
    // Android 机型通常形如 "; Android 14; Pixel 8 Pro;" 或 "; SM-S918B Build/"
    const m = ua.match(/Android [\d.]+;\s*([^;)]+?)\s*(?=;|\)|Build)/)
    const model = m?.[1]?.trim() || ''
    if (model && !/^wv$/i.test(model))
      return model
    return 'Android'
  }
  if (/Windows|Macintosh|Linux|CrOS/.test(ua))
    return 'Desktop'
  return ''
}

/** 汇总解析登录客户端信息 */
export function parseUserAgent(ua: string): ClientInfo {
  const raw = String(ua || '').trim()
  if (!raw)
    return { deviceModel: '', os: '', browser: '' }
  return { deviceModel: parseDeviceModel(raw), os: parseOS(raw), browser: parseBrowser(raw) }
}

/** 未来某个时刻的 UTC 19 位字符串，与 DATETIME('now') 格式一致，可直接字符串比较 */
function utcStringAfter(ms: number) {
  return new Date(Date.now() + ms).toISOString().slice(0, 19).replace('T', ' ')
}

/** token → 会话信息解析缓存：Worker 实例内存级，避免每个请求都查一次 D1 */
const TOKEN_USER_TTL = 60 * 1000
const TOKEN_USER_MAX = 5000
interface CachedTokenSession {
  userId: number
  expireAt: number
  tokenExpireAt: string | null
  /** 用户账号状态：active / banned */
  status: string
  banReason: string
  banUntil: string | null
}
const tokenUserCache = new Map<string, CachedTokenSession>()

/** 写入 token 解析缓存，超上限时整体清空，避免内存无限增长 */
function rememberTokenUser(
  token: string,
  userId: number,
  tokenExpireAt?: string | null,
  status = 'active',
  banReason = '',
  banUntil: string | null = null,
) {
  if (tokenUserCache.size >= TOKEN_USER_MAX) tokenUserCache.clear()
  tokenUserCache.set(token, {
    userId,
    expireAt: Date.now() + TOKEN_USER_TTL,
    tokenExpireAt: tokenExpireAt || null,
    status,
    banReason,
    banUntil,
  })
}

/** 清除某个用户的 token 解析缓存：封禁 / 解封 / 删除用户后立即生效 */
export function clearTokenUserCache(userId: number) {
  for (const [key, value] of tokenUserCache) {
    if (value.userId === userId) tokenUserCache.delete(key)
  }
}

/**
 * 为指定用户在指定设备上签发 access token + refresh token，落库到 user_sessions。
 * 同账号同设备类型只保留一条：后登录覆盖前登录（踢掉同类型旧设备），不同设备类型互不影响。
 * access token 2 小时有效；refresh token 30 天有效（续期时滑动延长）。
 * 同时清掉本实例缓存：该账号旧 token 立即失效，后续请求按新 token 重新查库并缓存。
 * ua 为用户请求头 User-Agent，解析出机型 / 系统 / 浏览器后一并落库，便于审计与设备识别。
 */
export async function issueTokens(DB, userId, deviceType: DeviceType, ua?: string) {
  const dt = normalizeDeviceType(deviceType)
  const client = parseUserAgent(ua || '')
  const accessToken = generateRandomToken()
  const refreshToken = generateRandomToken()
  const accessExpire = utcStringAfter(ACCESS_TOKEN_TTL_MS)
  const refreshExpire = utcStringAfter(REFRESH_TOKEN_TTL_MS)
  // 库里只存摘要：数据库泄漏也无法直接冒用会话；ON CONFLICT 实现同类型互斥踢线
  await DB.prepare(
    `INSERT INTO user_sessions (user_id, device_type, token, token_expires_at, refresh_token, refresh_expires_at, device_model, os, browser)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, device_type) DO UPDATE SET
       token = excluded.token,
       token_expires_at = excluded.token_expires_at,
       refresh_token = excluded.refresh_token,
       refresh_expires_at = excluded.refresh_expires_at,
       device_model = excluded.device_model,
       os = excluded.os,
       browser = excluded.browser`,
  ).bind(
    userId,
    dt,
    await hashToken(accessToken),
    accessExpire,
    await hashToken(refreshToken),
    refreshExpire,
    client.deviceModel,
    client.os,
    client.browser,
  ).run()
  // 清掉该账号全部缓存：被踢掉的同类型旧 token 不能再命中，其它设备会因一次缓存未命中重新查库
  for (const [key, value] of tokenUserCache) {
    if (value.userId === userId) tokenUserCache.delete(key)
  }
  return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_TTL_MS / 1000 }
}

/**
 * 用 refresh token 换取新的 access token，并轮换 refresh token（一次性使用）。
 * refresh token 未过期时：签发全新 access + refresh 双 token，旧 refresh token 立即失效。
 * 被封禁账号同样允许续期：被封后仍持有正常 token，前端封禁详情页与注册申请需要它继续有效。
 * 同页并发刷新由前端 single-flight 合并；多标签页同时拿旧 refresh 刷新时，只有一次能更新成功。
 * @returns {Promise<{userId, accessToken, refreshToken, expiresIn}|null>}
 */
export async function refreshAccessToken(env, refreshToken) {
  if (!refreshToken) return null
  const oldRefreshHash = await hashToken(refreshToken)
  const row = await env.DB.prepare(
    `SELECT s.user_id, s.refresh_expires_at,
            COALESCE(u.status, 'active') AS status, u.ban_reason, u.ban_until
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.refresh_token = ? LIMIT 1`,
  ).bind(oldRefreshHash).first()
  if (!row?.user_id) return null
  // refresh token 过期 → 不续期
  if (!row.refresh_expires_at || String(row.refresh_expires_at) <= nowUtcString()) return null
  const accessToken = generateRandomToken()
  const newRefreshToken = generateRandomToken()
  const accessExpire = utcStringAfter(ACCESS_TOKEN_TTL_MS)
  const refreshExpire = utcStringAfter(REFRESH_TOKEN_TTL_MS)
  // 轮换：同时替换 access / refresh 摘要；WHERE 带旧 refresh 摘要，并发轮换只有一次能命中
  const result = await env.DB.prepare(
    `UPDATE user_sessions
       SET token = ?, token_expires_at = ?, refresh_token = ?, refresh_expires_at = ?
     WHERE user_id = ? AND refresh_token = ?`,
  ).bind(
    await hashToken(accessToken),
    accessExpire,
    await hashToken(newRefreshToken),
    refreshExpire,
    row.user_id,
    oldRefreshHash,
  ).run()
  // 并发场景下另一个请求已完成轮换：本次 0 行更新，按失败处理，避免返回未落库的新 refresh
  if (Number(result?.meta?.changes) === 0) return null
  for (const [key, value] of tokenUserCache) {
    if (value.userId === row.user_id) tokenUserCache.delete(key)
  }
  rememberTokenUser(
    accessToken,
    row.user_id,
    accessExpire,
    row.status || 'active',
    row.ban_reason || '',
    row.ban_until || null,
  )
  return { userId: row.user_id, accessToken, refreshToken: newRefreshToken, expiresIn: ACCESS_TOKEN_TTL_MS / 1000 }
}

/** token 会话解析结果：userId + 用户封禁状态（全局中间件据此限制被封账号可访问的接口） */
export interface TokenSession {
  userId: number
  status: string
  banReason: string
  banUntil: string | null
}

/**
 * 从 Authorization: Bearer <token> 中解析会话（查 user_sessions + users），同时返回用户封禁状态。
 * 命中内存缓存直接返回；未命中才查库（60 秒有效期，尽量少的 D1 读取）。
 * 同类型被踢下线的旧 token 查不到 session → 返回 null → 前端走 refresh / 重登。
 * @returns {Promise<TokenSession|null>} 格式非法 / 查不到会话时返回 null
 */
export async function getTokenSession(request, env): Promise<TokenSession | null> {
  const authHeader = request.headers.get('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null
  const token = authHeader.replace('Bearer ', '').trim()
  if (!token) return null

  const nowStr = nowUtcString()
  const cached = tokenUserCache.get(token)
  if (cached) {
    if (cached.expireAt > Date.now()) {
      // 缓存期内 access token 已过期：清掉缓存走查库（查库同样会判过期返回 null）
      if (cached.tokenExpireAt && cached.tokenExpireAt > nowStr) {
        return {
          userId: cached.userId,
          status: cached.status,
          banReason: cached.banReason,
          banUntil: cached.banUntil,
        }
      }
      tokenUserCache.delete(token)
    } else {
      tokenUserCache.delete(token)
    }
  }

  const row = await env.DB.prepare(
    `SELECT s.user_id, s.token_expires_at,
            COALESCE(u.status, 'active') AS status, u.ban_reason, u.ban_until
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? LIMIT 1`,
  ).bind(await hashToken(token)).first()
  if (!row?.user_id) return null
  if (!row.token_expires_at || String(row.token_expires_at) <= nowStr) return null
  rememberTokenUser(
    token,
    row.user_id,
    row.token_expires_at,
    row.status || 'active',
    row.ban_reason || '',
    row.ban_until || null,
  )
  return {
    userId: row.user_id,
    status: row.status || 'active',
    banReason: row.ban_reason || '',
    banUntil: row.ban_until || null,
  }
}

/**
 * 从 Authorization: Bearer <token> 中解析用户 id（查 user_sessions）。
 * @returns {Promise<number|null>} 格式非法 / 查不到会话时返回 null
 */
export async function getUserIdFromToken(request, env) {
  const session = await getTokenSession(request, env)
  return session?.userId ?? null
}
/** 判定是否为正常浏览器请求：UA 为空或命中爬虫关键字时返回 false */
export function isHumanRequest(request) {
  const ua = (request.headers.get('user-agent') ?? '').toLowerCase()
  const botList = [
    'spider',
    'crawler',
    'scrapy',
    'curl',
    'wget',
    'python-requests',
    'go-http-client',
  ]
  if (!ua) return false
  return !botList.some(w => ua.includes(w))
}
/** 判定来源是否允许：allowedOrigins 为空数组时表示不限制来源 */
export function isAllowedReferer(request) {
  const ref = request.headers.get('referer')
  if (!ref) return false
  // 白名单为空 = 未启用来源限制，放行所有来源
  if (!APP_CONFIG.allowedOrigins.length) return true
  return APP_CONFIG.allowedOrigins.some(w => ref.startsWith(w))
}

/**
 * 同一 IP 的请求频次限制：使用 Cloudflare Rate Limiting 绑定（wrangler.toml 的 RATE_LIMITER）
 * 未配置绑定时直接放行，避免本地开发/未部署环境误伤
 * @returns {Promise<boolean>} true 表示已超过限制
 */
export async function isRateLimited(request, env) {
  const limiter = env?.RATE_LIMITER
  if (!limiter) return false
  const key = getClientIp(request) || 'unknown'
  try {
    const { success } = await limiter.limit({ key })
    return !success
  } catch {
    return false
  }
}
/**
 * 读取客户端真实 IP：Cloudflare 环境优先 CF-Connecting-IP，其次取 X-Forwarded-For 首个
 */
export function getClientIp(request) {
  const cfIp = request.headers.get('cf-connecting-ip')
  if (cfIp) return cfIp.trim()
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return ''
}

/** 当前 UTC 时间字符串，格式与 SQLite DATETIME('now') 一致，便于直接字符串比较 */
export function nowUtcString() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ')
}

/** 封禁截止时间是否仍然有效：空值表示永久封禁 */
export function isBanActive(banUntil) {
  if (!banUntil) return true
  return String(banUntil) > nowUtcString()
}

/** 封禁提示后缀：永久 /（至 2026-02-01 12:00） */
export function formatBanUntil(banUntil) {
  if (!banUntil) return '（永久）'
  return `（至 ${String(banUntil).slice(0, 16)}）`
}

/**
 * 校验当前请求 IP 是否在 IP 黑名单中且未过期。
 * 命中返回该行（含 reason / expire_time），否则返回 null；表不存在时静默放行。
 */
export async function findIpBan(env, ip) {
  if (!ip) return null
  try {
    return await env.DB.prepare(
      `SELECT ip, reason, expire_time FROM ip_blacklist
       WHERE ip = ? AND (expire_time IS NULL OR expire_time = '' OR expire_time > DATETIME('now'))
       LIMIT 1`,
    ).bind(ip).first()
  } catch {
    // 未执行建表 SQL 时不影响正常访问
    return null
  }
}

/** 当前请求已校验的 userId：fetch 入口写入，业务方法按需读取，避免层层传参 */
export const requestUserIds = new WeakMap()

/** 取当前请求的 userId（全局已校验，必定存在） */
export function getRequestUserId(request) {
  return requestUserIds.get(request) ?? null
}

/**
 * 校验当前登录用户是否处于 active 状态。
 * 返回 { userId, errResp }；errResp 有值时表示用户未登录 / 已封禁，handler 应直接 return errResp。
 * 仅需要拦截写操作（发帖、留言、改资料、改密码、点赞、收藏、歌单管理、通知操作）。
 */
export async function requireActiveUser(request, env) {
  const userId = getRequestUserId(request)
  if (!userId) {
    return { userId: null, errResp: jsonResp({ code: 401, msg: '请先登录' }, 401) }
  }
  const row = await env.DB.prepare(
    `SELECT COALESCE(status, 'active') AS status, ban_reason, ban_until FROM users WHERE id = ?`,
  ).bind(userId).first()
  if (!row) {
    return { userId: null, errResp: jsonResp({ code: 401, msg: '账号不存在' }, 401) }
  }
  if (row.status === 'banned' && isBanActive(row.ban_until)) {
    return {
      userId: null,
      errResp: jsonResp({
        code: 403,
        msg: `账号已被封禁${formatBanUntil(row.ban_until)}`,
        data: { reason: row.ban_reason || '', banUntil: row.ban_until || '' },
      }, 403),
    }
  }
  // 限时封禁已到期：顺手恢复，避免状态长期停在 banned
  if (row.status === 'banned') {
    await env.DB.prepare(
      `UPDATE users SET status = 'active', ban_reason = '', ban_until = NULL WHERE id = ?`,
    ).bind(userId).run()
  }
  return { userId, errResp: null }
}

export async function requireAdmin(request, env) {
  const userId = await getUserIdFromToken(request, env)
  if (!userId)
    return null
  const row = await env.DB.prepare('SELECT id, is_admin FROM users WHERE id = ?').bind(userId).first()
  if (!row?.id || !row.is_admin)
    return null
  return row.id
}

/** 管理员：用户列表 GET /api/admin/users?page=&pageSize=&keyword=&status=active|banned|all */
