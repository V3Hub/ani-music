import type { Env } from './config'
import { getRequestUserId, requireActiveUser } from './auth'
import { jsonResp } from './http'
import { b2Delete, b2Get, b2Put, buildObjectKey, getMaxFileBytes, isValidObjectKey } from './b2'

/**
 * 通用文件服务：上传到 Backblaze B2，下载经 Worker 中转（带 CORS 与边缘缓存）。
 * 对象键按「分类/年/月/随机id.扩展名」组织，桶里可按目录浏览查找。
 */

/** 下载缓存时间（秒）：对象内容不可变（新内容用新 key），可长缓存减少回源 */
const DOWNLOAD_CACHE_TTL = 86400

/** 常见 MIME → 扩展名 */
const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'application/pdf': '.pdf',
  'text/plain': '.txt'
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++)
    bytes[i] = bin.charCodeAt(i)
  return bytes
}

/** 解析 base64 或 data URL，返回字节与内容类型 */
function decodeData(raw: string): { bytes: Uint8Array, contentType: string } {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(raw)
  if (m && m[2])
    return { bytes: base64ToBytes(m[3]), contentType: m[1] || 'application/octet-stream' }
  return { bytes: base64ToBytes(raw), contentType: 'application/octet-stream' }
}

/** 解析 base64/data URL，返回字节、内容类型与扩展名（供上传与注册截图复用） */
export function parseFileData(raw: string, filename = ''): { bytes: Uint8Array, contentType: string, ext: string } {
  const { bytes, contentType } = decodeData(raw)
  const ext = MIME_EXT[contentType]
    || (filename.includes('.') ? filename.slice(filename.lastIndexOf('.')).slice(0, 10) : '')
  return { bytes, contentType, ext }
}

/**
 * 上传文件 POST /api/file/upload
 * body: { data（base64 或 data URL）, category?, filename? }
 * 返回 { key, url, size, contentType }
 */
export async function handleFileUpload(request: Request, env: Env) {
  const body = await request.json().catch(() => ({})) as { data?: string, category?: string, filename?: string }
  const raw = String(body.data || '')
  const category = String(body.category || 'general').trim().toLowerCase().slice(0, 20)
  const filename = String(body.filename || '').trim()

  const { userId, errResp } = await requireActiveUser(request, env)
  // 被封禁账号允许上传注册付款截图（category=payment），其余分类仍按封禁拦截
  const uploaderId = userId || (category === 'payment' ? getRequestUserId(request) : 0)
  if (!uploaderId)
    return errResp
  if (!raw)
    return jsonResp({ code: 400, msg: '缺少文件数据' }, 400)

  const { bytes, contentType, ext } = parseFileData(raw, filename)
  const maxBytes = getMaxFileBytes(env)
  if (bytes.byteLength > maxBytes) {
    return jsonResp({
      code: 413,
      msg: `文件超过大小限制（${Math.floor(maxBytes / 1024 / 1024)}MB）`
    }, 413)
  }

  const key = buildObjectKey(category, ext)
  const res = await b2Put(env, key, bytes, contentType)
  if (!res.ok) {
    console.error('[b2] 上传失败', res.status, await res.text().catch(() => ''))
    return jsonResp({ code: 502, msg: '文件服务器上传失败' }, 502)
  }

  return jsonResp({
    code: 200,
    msg: '上传成功',
    data: {
      key,
      url: `/api/file?key=${encodeURIComponent(key)}`,
      size: bytes.byteLength,
      contentType
    }
  })
}

/** 下载文件 GET /api/file?key=...（免 token，供 <img> / 下载使用） */
export async function handleFileDownload(request: Request, env: Env) {
  const key = new URL(request.url).searchParams.get('key') || ''
  if (!isValidObjectKey(key))
    return jsonResp({ code: 400, msg: '非法文件路径' }, 400)

  const res = await b2Get(env, key, DOWNLOAD_CACHE_TTL)
  if (!res.ok) {
    const notFound = res.status === 404
    return jsonResp({ code: notFound ? 404 : 502, msg: notFound ? '文件不存在' : '文件服务器读取失败' }, notFound ? 404 : 502)
  }

  return new Response(res.body, {
    headers: {
      'Content-Type': res.headers.get('content-type') || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': `public, max-age=${DOWNLOAD_CACHE_TTL}, immutable`
    }
  })
}

/** 删除文件 POST /api/file/delete body: { key } */
export async function handleFileDelete(request: Request, env: Env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (!userId)
    return errResp

  const body = await request.json().catch(() => ({})) as { key?: string }
  const key = String(body.key || '')
  if (!isValidObjectKey(key))
    return jsonResp({ code: 400, msg: '非法文件路径' }, 400)

  const res = await b2Delete(env, key)
  if (!res.ok && res.status !== 404)
    return jsonResp({ code: 502, msg: '文件删除失败' }, 502)

  return jsonResp({ code: 200, msg: '已删除' })
}