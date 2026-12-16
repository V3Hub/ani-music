import type { Env } from './config'

/** 上游图片缓存时间（秒）：封面基本不变，长缓存减少回源 */
const CACHE_TTL = 86400
/** 单张图片体积上限（5MB）：防止代理被当成任意文件下载器 */
const MAX_BYTES = 5 * 1024 * 1024

/** 内网 / 保留地址：代理不接受指向这些主机的地址，避免 SSRF */
const BLOCKED_HOSTS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^::1$/,
  /\.local$/i,
]

function isBlockedHost(hostname: string) {
  return BLOCKED_HOSTS.some(pattern => pattern.test(hostname))
}

function textResp(msg: string, status: number) {
  return new Response(msg, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  })
}

/**
 * 图片代理：把上游封面转成带 CORS 头的地址。
 * 画布绘制远程封面时，上游没有 Access-Control-Allow-Origin 会污染 canvas，
 * 导致 toDataURL 抛错（歌词卡片保存失败），因此统一由 Worker 中转。
 */
export async function handleImageProxy(request: Request, _env: Env) {
  const raw = new URL(request.url).searchParams.get('url') || ''
  let target: URL
  try {
    target = new URL(raw)
  } catch {
    return textResp('invalid url', 400)
  }
  // 只代理 https，且拒绝内网主机
  if (target.protocol !== 'https:' || isBlockedHost(target.hostname))
    return textResp('forbidden', 403)

  let upstream: Response
  try {
    upstream = await fetch(target.href, {
      headers: { Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
      // 让 Cloudflare 边缘缓存图片，避免每次绘制卡片都回源
      cf: { cacheEverything: true, cacheTtl: CACHE_TTL },
    } as RequestInit)
  } catch {
    return textResp('upstream error', 502)
  }

  const type = upstream.headers.get('content-type') || ''
  if (!upstream.ok || !type.startsWith('image/'))
    return textResp('not an image', 404)

  const declared = Number(upstream.headers.get('content-length') || 0)
  if (declared > MAX_BYTES)
    return textResp('image too large', 413)

  const buffer = await upstream.arrayBuffer()
  if (buffer.byteLength > MAX_BYTES)
    return textResp('image too large', 413)

  return new Response(buffer, {
    headers: {
      'Content-Type': type,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': `public, max-age=${CACHE_TTL}, immutable`,
    },
  })
}
