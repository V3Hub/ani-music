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

/** token → userId 解析缓存：Worker 实例内存级，避免每个请求都查一次 D1 */
const TOKEN_USER_TTL = 60 * 1000
const TOKEN_USER_MAX = 5000
const tokenUserCache = new Map<string, { userId: number, expireAt: number }>()

/** 写入 token 解析缓存，超上限时整体清空，避免内存无限增长 */
function rememberTokenUser(token: string, userId: number) {
  if (tokenUserCache.size >= TOKEN_USER_MAX) tokenUserCache.clear()
  tokenUserCache.set(token, { userId, expireAt: Date.now() + TOKEN_USER_TTL })
}

/**
 * 为指定用户签发新 token 并落库（单账号单 token，旧 token 立即失效）
 * 同时更新本实例缓存：清掉该账号旧 token，写入新 token，后续请求无需再查库
 */
export async function issueToken(DB, userId) {
  const token = generateRandomToken()
  // 库里只存摘要：数据库泄漏也无法直接冒用会话
  await DB.prepare(`UPDATE users SET token = ? WHERE id = ?`).bind(await hashToken(token), userId).run()
  for (const [key, value] of tokenUserCache) {
    if (value.userId === userId) tokenUserCache.delete(key)
  }
  rememberTokenUser(token, userId)
  return token
}

/**
 * 从 Authorization: Bearer <token> 中解析用户
 * 命中内存缓存直接返回；未命中才查库（60 秒有效期，尽量少的 D1 读取）
 * @returns {Promise<number|null>} 格式非法 / 查不到用户时返回 null
 */
export async function getUserIdFromToken(request, env) {
  const authHeader = request.headers.get('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null
  const token = authHeader.replace('Bearer ', '').trim()
  if (!token) return null

  const cached = tokenUserCache.get(token)
  if (cached) {
    if (cached.expireAt > Date.now()) return cached.userId
    tokenUserCache.delete(token)
  }

  // 新 token 存摘要，历史明文 token 继续兼容，避免老会话一次性失效
  const row = await env.DB.prepare(`SELECT id FROM users WHERE token = ? OR token = ?`)
    .bind(await hashToken(token), token)
    .first()
  if (!row?.id) return null
  rememberTokenUser(token, row.id)
  return row.id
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
