/**
 * 自动登录 —— 基于浏览器指纹向后端换取临时 token。
 *
 * 特性：
 *   - 已有 token 或正在请求中时安全复用（幂等 + 防并发）
 *   - 指纹生成 / 网络失败只 warn，不阻塞应用启动
 *   - 拿到 token 写入 user store，后续 request 拦截器自动带上
 */
import { getThumbmark } from '@thumbmarkjs/thumbmarkjs'
import type { AxiosRequestConfig } from 'axios'
import { useUserStore } from '@/stores/user'
import type { LoginResponse, RegisterPayload, RegistrationItem, RegistrationProgress, UserProfile } from '@/types/user'
import { refreshSession, request } from '@/utils/request'

let pendingBootstrap: Promise<string | null> | null = null

/** 账号密码登录：account 支持用户名 / 手机号 / 邮箱；命中多个账号时传 userId 指定登录哪一个 */
export function login(account: string, password: string, userId?: string) {
  return request.post<LoginResponse>('/api/user/login', { account, password, userId })
}

/** 提交会员注册申请（含付款截图 base64），待管理员审批；被禁账号提交时后端会为其创建新指纹用户行 */
export function register(payload: RegisterPayload) {
  return request.post<null>('/api/user/register', payload)
}

/** 查询注册审批进度：默认按当前 userToken，传入 username 时按用户名查询 */
export function getRegisterStatus(username?: string) {
  return request.get<RegistrationProgress | null>(
    '/api/user/register/status',
    { params: username ? { username } : {} },
  )
}

/** 管理员：注册申请列表 */
export interface AdminRegistrationQuery {
  status?: string
  keyword?: string
  /** 起始日期（YYYY-MM-DD 或完整时间） */
  from?: string
  /** 结束日期（YYYY-MM-DD 或完整时间） */
  to?: string
}

export function getAdminRegistrations(query: string | AdminRegistrationQuery = 'pending') {
  const params = typeof query === 'string'
    ? { status: query }
    : { status: 'pending', ...query }
  return request.get<RegistrationItem[]>('/api/admin/registrations', { params })
}

/** 管理员：审批通过 / 拒绝 */
export function reviewRegistration(id: string, action: 'approve' | 'reject', rejectReason?: string) {
  return request.post<null>('/api/admin/registration/review', { id, action, rejectReason })
}

/** 管理员：调整用户 VIP 等级（1-9），变更自动写入 vip_record */
export function setUserVipLevel(username: string, level: number, remark?: string) {
  return request.post<{ userId: string, vipLevel: number }>('/api/admin/user/vip-level', { username, level, remark })
}

/** VIP 变更记录条目 */
export interface VipRecord {
  id: string
  from_level: number
  to_level: number
  change_type: string
  remark?: string
  create_time: string
}

/** 管理员：查询用户 VIP 变更记录 */
export function getUserVipRecords(username: string) {
  return request.get<VipRecord[]>('/api/admin/user/vip-records', { params: { username } })
}

/** 当前登录用户资料：昵称 + 头像（base64） */
export function getUserProfile() {
  return request.get<UserProfile>('/api/user/profile')
}

/** 修改当前用户资料：用户名 / 昵称 / 头像（base64）/ 身份证号，未传的字段保持原值 */
export function updateUserProfile(payload: { username?: string, nickname?: string, avatar?: string, idCard?: string }) {
  return request.post<UserProfile>('/api/user/profile', payload)
}

/** 修改当前用户密码：需校验原密码 */
export function changePassword(payload: { oldPassword: string, newPassword: string }) {
  return request.post<null>('/api/user/password', payload)
}

/** 他人公开资料（不含手机号 / 邮箱等隐私信息） */
export interface PublicUserProfile {
  id: string
  nickname: string
  avatar: string
  vipLevel: number
  isAdmin: boolean
  /** 账号状态：active 正常 / banned 已封禁 */
  status: 'active' | 'banned'
  /** 是否是当前登录用户自己 */
  mine: boolean
  /** 我是否已拉黑对方 */
  blocked: boolean
  /** 是否允许我拉黑（对方非 VIP，或我自己也是 VIP） */
  canBlock: boolean
  commentCount: number
  wishCount: number
  playlistCount: number
}

/** 查看其他用户公开资料 */
export function getPublicUserProfile(id: string | number) {
  return request.get<PublicUserProfile>('/api/user/public-profile', { params: { id } })
}

/** 拉黑用户：对方将无法给我留言、评论回复、心愿留言 */
export function blockUser(id: string | number) {
  return request.post<null>('/api/user/block', { userId: id })
}

/** 解除拉黑 */
export function unblockUser(id: string | number) {
  return request.post<null>('/api/user/unblock', { userId: id })
}

/** 举报用户（管理员可在后台查看处理） */
export function reportUser(id: string | number, reason: string, detail = '') {
  return request.post<null>('/api/user/report', { userId: id, reason, detail })
}

/** 给其他用户留言（同时写入双方的留言记录） */
export function sendUserMessage(userId: string | number, content: string) {
  return request.post<{ id: string } | null>('/api/user/message', { userId, content })
}

/** 双方留言记录中的一条回复 */
export interface UserMessageReply {
  id: string
  parent_id: string
  from_user_id: string
  content: string
  create_time: string
}

/** 一条顶层留言（含其下回复） */
export interface UserMessageItem {
  id: string
  from_user_id: string
  content: string
  create_time: string
  replies: UserMessageReply[]
}

/** 拉取我和某人的留言记录 */
export function getUserMessages(userId: string | number) {
  return request.get<UserMessageItem[]>('/api/user/messages', { params: { userId } })
}

/** 回复别人给你的留言 */
export function replyUserMessage(messageId: string, content: string) {
  return request.post<null>('/api/user/message/reply', { messageId, content })
}

/** 删除自己发出的留言（连带回复） */
export function deleteUserMessage(id: string) {
  return request.post<null>('/api/user/message/delete', { id })
}

/** 指纹采集失败 / 格式异常时的本地降级指纹持久化键，保证同一浏览器稳定复用游客身份 */
const FALLBACK_FINGERPRINT_KEY = 'ain-music:fallback-fingerprint'
const FINGERPRINT_RE = /^[0-9a-f]{32}$/i

/** 生成 32 位十六进制随机指纹（16 字节） */
function randomFingerprint(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** thumbmark 正常返回 32 位 hex；为空 / 异常时用 localStorage 持久化的随机值兜底 */
function resolveFingerprint(raw: unknown): string {
  const value = String(raw || '').trim()
  if (FINGERPRINT_RE.test(value))
    return value.toLowerCase()
  try {
    let saved = localStorage.getItem(FALLBACK_FINGERPRINT_KEY) || ''
    if (!FINGERPRINT_RE.test(saved)) {
      saved = randomFingerprint()
      localStorage.setItem(FALLBACK_FINGERPRINT_KEY, saved)
    }
    return saved
  } catch {
    return randomFingerprint()
  }
}

/** /api/user/auto 响应：被禁账号同样正常返回 token，并额外携带 banned / banReason / banUntil（用户资料从 profile 获取） */
interface AutoLoginResult {
  token: string | null
  refreshToken?: string
  expiresIn?: number
  isNew?: boolean
  banned?: boolean
  banReason?: string
  banUntil?: string
}

/**
 * 自动登录
 * - 默认：指纹命中游客则复用；命中 VIP / 注册账号时由后端改发游客 token，不强制登录；
 *   被封禁账号正常返回该账号 token + 封禁信息，由 main.ts / 拦截器引导跳转封禁详情页
 * - asGuest：从登录页 / 退出后主动进入游客模式，仅用于绕过 loggedOut 标记（后端不再区分 guest 参数）
 * - silent：静默请求，出错时不弹 toast
 */
export async function ensureAutoToken(options: { asGuest?: boolean, silent?: boolean } = {}): Promise<string | null> {
  const userStore = useUserStore()
  const asGuest = !!options.asGuest

  // 主动退出登录后不再自动登录账号；游客入口除外
  if (!asGuest && userStore.loggedOut)
    return null

  // 已有有效 token —— 直接跳过
  const existing = userStore.getToken()
  if (existing && !userStore.isAccessTokenExpired())
    return existing

  // access token 已过期但有 refresh token —— 优先无感续期，成功就不再走指纹登录
  if (existing && userStore.getRefreshToken()) {
    const refreshed = await refreshSession().catch(() => null)
    if (refreshed)
      return refreshed
    // 续期失败：清掉过期登录态，走下面的指纹自动登录
    userStore.clearToken()
  }

  // 并发复用 —— 避免重复打接口
  if (pendingBootstrap)
    return pendingBootstrap

  pendingBootstrap = (async () => {
    try {
      // thumbmark 致命错误时可能 resolve 空串或直接 reject：两种情况都降级为本地持久化随机指纹
      let thumbmark = ''
      try {
        ({ thumbmark } = await getThumbmark())
      } catch {
        thumbmark = ''
      }
      const fingerprint = resolveFingerprint(thumbmark)
      const res = await request.post<AutoLoginResult>(
        '/api/user/auto',
        { fingerprint },
        { _silent: !!options.silent } as AxiosRequestConfig,
      )
      if (!res?.token)
        return null
      if (res.refreshToken)
        userStore.setTokens(res.token, res.refreshToken, res.expiresIn || 7200)
      else
        userStore.setToken(res.token)
      userStore.setLoggedOut(false)
      if (res.banned) {
        // 被封禁账号：保存封禁信息，main.ts / 业务接口 403 会跳转封禁详情页
        userStore.setBanInfo({ reason: res.banReason || '', banUntil: res.banUntil || '' })
      } else {
        userStore.clearBanInfo()
      }
      // 新建游客：进入播放页后弹一次欢迎提示
      if (res.isNew)
        userStore.setNewUserWelcome(true)
      return res.token
    } catch (err) {
      console.warn('[user] 自动登录失败，跳过', err)
      return null
    } finally {
      pendingBootstrap = null
    }
  })()

  return pendingBootstrap
}
