import { request } from '@/utils/request'

/** 封禁时长选项：days = 0 表示永久 */
export type BanDays = 0 | 7 | 30 | 90 | 180 | 365

export interface AdminUserItem {
  id: string
  /** 兼容旧字段：与 id 相同的编码串 */
  id_code?: string
  username: string
  nickname: string
  avatar_url: string
  is_admin: boolean
  vip_level: number
  status: 'active' | 'banned'
  ban_reason: string
  /** 封禁截止时间（UTC），空表示永久 */
  ban_until: string
  /** 注册时间（users.create_time） */
  create_time: string
  last_login_ip: string
}

export interface AdminUserListResp {
  list: AdminUserItem[]
  total: number
  page: number
  pageSize: number
}

export interface AdminIpItem {
  ip: string
  reason: string
  /** 解封时间（UTC），空表示永久 */
  expire_time: string
  create_time: string
  expired: boolean
}

interface UserFilter {
  page?: number
  pageSize?: number
  keyword?: string
  status?: 'active' | 'banned' | 'all'
}

/** 管理员：用户列表 */
export function getAdminUsers(filter: UserFilter = {}) {
  return request.get<AdminUserListResp>('/api/admin/users', { params: filter })
}

/** 管理员：封禁用户（days = 0 永久） */
export function banUser(id: string, reason?: string, days: number = 0) {
  return request.post<void>('/api/admin/user/ban', { id, reason, days })
}

/** 管理员：解封用户 */
export function unbanUser(id: string) {
  return request.post<void>('/api/admin/user/unban', { id })
}

/** 管理员：重置密码，可指定新密码（默认 123456） */
export function resetUserPassword(id: string, password?: string) {
  return request.post<{ password: string }>('/api/admin/user/reset-password', { id, password })
}

/** 管理员：删除用户（级联清理） */
export function deleteUser(id: string) {
  return request.post<void>('/api/admin/user/delete', { id })
}

/** 登录会话/设备信息 */
export interface AdminSessionItem {
  id: number
  userId: string
  username: string
  nickname: string
  vipLevel: number
  deviceType: string
  deviceModel: string
  os: string
  browser: string
  tokenExpiresAt: string
  refreshExpiresAt: string
  loginTime: string
}

export interface AdminSessionListResp {
  list: AdminSessionItem[]
  total: number
  page: number
  pageSize: number
}

/** 管理员：登录会话 / 设备列表 */
export function getAdminSessions(filter: { page?: number; pageSize?: number; keyword?: string } = {}) {
  return request.get<AdminSessionListResp>('/api/admin/user/sessions', { params: filter })
}

/** 管理员：IP 黑名单列表 */
export function getIpBlacklist(keyword = '') {
  return request.get<AdminIpItem[]>('/api/admin/ip-blacklist', {
    params: keyword ? { keyword } : {},
  })
}

/** 管理员：拉黑 IP（days = 0 永久） */
export function addIpBlacklist(ip: string, reason?: string, days: number = 0) {
  return request.post<void>('/api/admin/ip-blacklist/add', { ip, reason, days })
}

/** 管理员：移出 IP 黑名单 */
export function removeIpBlacklist(ip: string) {
  return request.post<void>('/api/admin/ip-blacklist/remove', { ip })
}
