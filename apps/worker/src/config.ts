/** Worker 运行时绑定与环境变量 */
export interface Env {
  /** D1 数据库 */
  DB: D1Database
  /** KV 缓存（热点榜等） */
  HOT_KV: KVNamespace
  /** token 签名 / 密码哈希密钥（wrangler secret） */
  SECRET_KEY: string
  /** 来源白名单，逗号分隔 */
  ALLOWED_ORIGINS?: string
  /** 热点榜缓存 TTL（秒，字符串） */
  HOT_CACHE_TTL?: string
  /** 全局限流绑定（wrangler.toml 的 [[ratelimits]]） */
  RATE_LIMITER?: RateLimit
  /** Cloudflare 官方用量：账号 ID 与 Analytics / D1 只读 token（可选） */
  CF_ACCOUNT_ID?: string
  CF_API_TOKEN?: string
  D1_DATABASE_ID?: string
  KV_NAMESPACE_ID?: string
  /** Backblaze B2 对象存储（S3 兼容）：keyId / appKey 走 wrangler secret，其余放 [vars] */
  B2_KEY_ID?: string
  B2_APP_KEY?: string
  B2_BUCKET?: string
  B2_ENDPOINT?: string
  B2_MAX_BYTES?: string
}

/** 统一响应头（CORS + JSON） */
export const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Device-Type',
  // 预检结果缓存 2 小时：弱网下每个 POST 都多一趟 OPTIONS 往返，失败概率翻倍
  'Access-Control-Max-Age': '7200',
  'Content-Type': 'application/json',
}

/** 最近播放 / 收藏 / 歌单的最大保存条数 */
export const MAX_PLAYLIST_COUNT = 100

/**
 * 会员等级权益：索引即等级档位（0 普通用户 / 1 VIP / 2 及以上 SVIP）。
 * 等级越高，收藏与历史上限、每日推荐条数越多。
 */
const VIP_TIERS = [
  { listLimit: MAX_PLAYLIST_COUNT, dailyLimit: 30 },
  { listLimit: 500, dailyLimit: 50 },
  { listLimit: 1000, dailyLimit: 80 },
]

/** 按 VIP 等级取权益档位：3 级以上与 SVIP 同档 */
export function getVipTier(level?: number | null) {
  const lv = Math.min(Math.max(Math.floor(Number(level) || 0), 0), VIP_TIERS.length - 1)
  return VIP_TIERS[lv]
}

/** 热点榜缓存默认有效期（秒）。wrangler.toml [vars].HOT_CACHE_TTL 可覆盖；范围约束见 getHotCacheTtl */
export const DEFAULT_HOT_CACHE_TTL = 300

/**
 * 运行期可变配置。
 * - secretKey：token 签名 + 密码哈希的统一密钥（**敏感，必需由 env.SECRET_KEY 注入，缺失抛错**）
 * - allowedOrigins：来源白名单（前缀匹配），由 env.ALLOWED_ORIGINS 逗号分隔注入；空数组 = 不限制任何来源
 */
export const APP_CONFIG = {
  secretKey: '',
  allowedOrigins: [],
}

/**
 * 用环境变量配置 APP_CONFIG：每次 fetch 入口调用（幂等）。
 * SECRET_KEY 缺失 → 抛错终止 Worker；
 * ALLOWED_ORIGINS 缺失 → 保持空数组（放行所有来源）；
 * HOT_CACHE_TTL 缺失 → 由 getHotCacheTtl 单独处理。
 * @param {object} env Worker 环境变量
 */
export function applyEnvOverrides(env?: Env | null) {
  if (!env) return

  // —— 敏感必需项 ——
  if (!env.SECRET_KEY) {
    throw new Error(
      '[config] 缺少必需的 SECRET_KEY。请通过 `npx wrangler secret put SECRET_KEY` 配置。',
    )
  }
  APP_CONFIG.secretKey = String(env.SECRET_KEY)

  // —— 可选项：缺失或格式非法 → 空数组（放行所有来源）——
  APP_CONFIG.allowedOrigins = []
  if (env.ALLOWED_ORIGINS) {
    const list = String(env.ALLOWED_ORIGINS)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    if (list.length) APP_CONFIG.allowedOrigins = list
  }
}

/** 读取热点榜缓存 TTL：env 缺失回退 300，非法值收敛到 [10, 3600] */
export function getHotCacheTtl(env?: Env) {
  const ttl = Number(env?.HOT_CACHE_TTL)
  if (!Number.isFinite(ttl) || ttl <= 0) return DEFAULT_HOT_CACHE_TTL
  return Math.min(3600, Math.max(10, Math.floor(ttl)))
}
