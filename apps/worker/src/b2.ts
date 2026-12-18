import type { Env } from './config'

/**
 * Backblaze B2 对象存储客户端（S3 兼容 API）。
 * 使用 AWS Signature V4 手动签名，零额外依赖，直接由 Cloudflare Worker 调用。
 * - 免费额度：10GB 存储 + 每天 1GB 下载；经 Cloudflare 回源 B2 的流量走带宽联盟，免流量费。
 * - 对象键按「分类/年/月/随机id.扩展名」组织，方便在桶里按目录查找。
 */

/** 单文件体积上限（默认 5MB），可被 env.B2_MAX_BYTES 覆盖 */
export const DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024

const SERVICE = 's3'
const ALGORITHM = 'AWS4-HMAC-SHA256'

/** 文件分类 → 对象键目录前缀 */
const CATEGORY_PREFIX: Record<string, string> = {
  payment: 'payment',
  avatar: 'avatar',
  lyric: 'lyric',
  cover: 'cover',
  general: 'files'
}

interface B2Config {
  keyId: string
  appKey: string
  /** 形如 https://s3.us-west-000.backblazeb2.com */
  endpoint: string
  /** 形如 s3.us-west-000.backblazeb2.com */
  host: string
  /** 形如 us-west-000 */
  region: string
  bucket: string
}

/** 读取 B2 配置：必需项缺失时抛错，避免静默降级到错误地址 */
export function getB2Config(env: Env): B2Config {
  const keyId = (env.B2_KEY_ID || '').trim()
  const appKey = (env.B2_APP_KEY || '').trim()
  const bucket = (env.B2_BUCKET || '').trim()
  if (!keyId || !appKey || !bucket) {
    throw new Error('[b2] 缺少 Backblaze B2 配置：请设置 B2_KEY_ID / B2_APP_KEY / B2_BUCKET')
  }
  const rawEndpoint = (env.B2_ENDPOINT || 's3.us-east-005.backblazeb2.com').trim()
  const host = rawEndpoint.replace(/^https?:\/\//, '')
  const region = /^s3\.([^.]+)\./.exec(host)?.[1] || 'us-east-005'
  return { keyId, appKey, endpoint: `https://${host}`, host, region, bucket }
}

/** 单文件体积上限：默认 5MB，env.B2_MAX_BYTES 可覆盖 */
export function getMaxFileBytes(env: Env): number {
  const n = Number(env.B2_MAX_BYTES)
  if (Number.isFinite(n) && n > 0)
    return Math.floor(n)
  return DEFAULT_MAX_FILE_BYTES
}

/** URI 路径段编码：保留字母数字与 -._~，其余转义 */
function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, c =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

async function hmac(key: ArrayBuffer, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data))
}

/** 派生 AWS SigV4 签名密钥链 */
async function deriveSigningKey(secret: string, date: string, region: string): Promise<ArrayBuffer> {
  const kDate = await hmac(new TextEncoder().encode(`AWS4${secret}`), date)
  const kRegion = await hmac(kDate, region)
  const kService = await hmac(kRegion, SERVICE)
  return hmac(kService, 'aws4_request')
}

/**
 * 发起一次带 SigV4 签名的 S3 请求。
 * @param cacheTtl 大于 0 时对 GET 请求开启边缘缓存（减少 B2 回源与流量）
 */
async function b2Request(
  cfg: B2Config,
  method: 'GET' | 'PUT' | 'DELETE',
  key: string,
  opts: { body?: Uint8Array, contentType?: string, cacheTtl?: number } = {}
): Promise<Response> {
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const canonicalUri = `/${cfg.bucket}/${key.split('/').map(encodePathSegment).join('/')}`
  const payloadHash = opts.body ? await sha256Hex(opts.body) : 'UNSIGNED-PAYLOAD'

  const headers: Record<string, string> = {
    host: cfg.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate
  }
  if (opts.contentType)
    headers['content-type'] = opts.contentType

  const signedHeaderNames = Object.keys(headers).sort()
  const canonicalHeaders = signedHeaderNames.map(n => `${n}:${headers[n].trim()}\n`).join('')
  const signedHeaders = signedHeaderNames.join(';')

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n')

  const scope = `${dateStamp}/${cfg.region}/${SERVICE}/aws4_request`
  const stringToSign = [
    ALGORITHM,
    amzDate,
    scope,
    await sha256Hex(canonicalRequest)
  ].join('\n')

  const signingKeyBytes = await deriveSigningKey(cfg.appKey, dateStamp, cfg.region)
  const signatureBytes = await hmac(signingKeyBytes, stringToSign)
  const signature = [...new Uint8Array(signatureBytes)]
    .map(b => b.toString(16).padStart(2, '0')).join('')

  const authorization = `${ALGORITHM} Credential=${cfg.keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const init: RequestInit = {
    method,
    headers: { ...headers, authorization },
    body: opts.body
  }
  if (method === 'GET' && opts.cacheTtl && opts.cacheTtl > 0) {
    return fetch(`${cfg.endpoint}${canonicalUri}`, {
      ...init,
      cf: { cacheEverything: true, cacheTtl: opts.cacheTtl }
    } as RequestInit)
  }
  return fetch(`${cfg.endpoint}${canonicalUri}`, init)
}

/** 上传对象（私有桶，默认 private） */
export function b2Put(env: Env, key: string, body: Uint8Array, contentType: string): Promise<Response> {
  return b2Request(getB2Config(env), 'PUT', key, { body, contentType })
}

/** 下载对象，可选边缘缓存 */
export function b2Get(env: Env, key: string, cacheTtl?: number): Promise<Response> {
  return b2Request(getB2Config(env), 'GET', key, { cacheTtl })
}

/** 删除对象 */
export function b2Delete(env: Env, key: string): Promise<Response> {
  return b2Request(getB2Config(env), 'DELETE', key)
}

/** 根据分类与扩展名生成对象键：分类/年/月/随机id.扩展名，便于按目录查找 */
export function buildObjectKey(category: string, ext: string): string {
  const prefix = CATEGORY_PREFIX[category] || 'files'
  const d = new Date()
  const yyyy = d.getUTCFullYear()
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const id = crypto.randomUUID().replace(/-/g, '')
  return `${prefix}/${yyyy}/${mm}/${id}${ext}`
}

/** 对象键白名单校验：仅允许字母数字 / . - _，拒绝 .. 与绝对路径，防目录穿越 */
export function isValidObjectKey(key: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9/._-]{0,511}$/.test(key) && !key.includes('..')
}

/** 对象键 → 经 Worker 中转的代理地址；旧 base64 / 外链等非对象键数据原样返回（兼容历史数据） */
export function toFileUrl(key: string | null | undefined): string {
  if (!key)
    return ''
  return isValidObjectKey(key) ? `/api/file?key=${encodeURIComponent(key)}` : key
}

/** 上传文本内容（歌词等）到 B2，成功返回对象键，失败返回 null */
export async function b2PutText(env: Env, category: string, text: string, ext = '.lrc'): Promise<string | null> {
  if (!text)
    return null
  const key = buildObjectKey(category, ext)
  const bytes = new TextEncoder().encode(text)
  const res = await b2Put(env, key, bytes, 'text/plain; charset=utf-8')
  return res.ok ? key : null
}

/** 读取 B2 文本对象（歌词等），失败返回 null */
export async function b2GetText(env: Env, key: string, cacheTtl?: number): Promise<string | null> {
  const res = await b2Get(env, key, cacheTtl)
  return res.ok ? res.text() : null
}