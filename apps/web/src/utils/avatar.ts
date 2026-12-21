/**
 * 头像解析：http(s) 绝对地址原样返回；后端下发的相对地址（/api/...）补全 API 域名；
 * 其余空值 / 非地址统一回退到 fallback。
 */

import { GUEST_USER_TOKEN } from '@/utils/user-token'
/** 接口基础地址：后端下发的相对地址（/api/file?key=...）需补全域名，否则会解析到前端 Pages 域名 */
const API_BASE = import.meta.env.VITE_API_BASE_URL || ''

export function resolveAvatar(raw?: string | null, fallback = '') {
  const value = (raw || '').trim()
  if (!value)
    return fallback
  // http(s) 绝对地址原样返回
  if (/^https?:/i.test(value))
    return value
  // 后端下发的相对地址（如 /api/file?key=...）：补全 API 域名，避免被 Pages 的 SPA 回退规则拦截
  if (value.startsWith('/api/'))
    return `${API_BASE}${value}`
  return fallback
}

/**
 * 占位头像：没有自定义头像时按 seed 生成固定的 DiceBear avataaars。
 * 7 处硬编码 URL 统一收口在这里，未来换头像服务只改这一处。
 */
export function defaultAvatar(seed?: string | number | null): string {
  const s = String(seed || GUEST_USER_TOKEN)
  return `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(s)}`
}

/** resolveAvatar + defaultAvatar 的便捷组合 */
export function resolveAvatarOrDefault(raw: string | null | undefined, seed?: string | number | null): string {
  return resolveAvatar(raw, defaultAvatar(seed))
}
