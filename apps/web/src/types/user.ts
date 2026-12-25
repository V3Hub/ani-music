/** 用户信息：头像以 base64 / data URL 形式存储在 users.avatar_url */
export interface UserProfile {
  id: string
  username: string
  nickname: string
  avatar: string
  /** 是否管理员（可进入注册审批页） */
  isAdmin?: boolean
  /** 永久 VIP 等级：0 非会员，1-9 等级 */
  vipLevel?: number
  /** 身份证号：允许重复，仅用于登录匹配 */
  idCard?: string
  /** 账号状态：active 正常 / banned 已封禁 */
  status?: 'active' | 'banned'
  /** 封禁原因（仅封禁账号有值） */
  banReason?: string
  /** 封禁截止时间（UTC 字符串，空串表示永久封禁） */
  banUntil?: string
}

/** 登录成功返回：token + 用户资料 */
export interface LoginResult {
  /** access token，30 分钟有效 */
  token: string
  /** refresh token，用于 access token 过期后无感续期 */
  refreshToken: string
  /** access token 有效期（秒） */
  expiresIn: number
  user: UserProfile
}

/** 登录命中多个账号时的候选账号 */
export interface LoginCandidate {
  id: string
  username: string
  nickname: string
  avatar: string
  vipLevel: number
}

/** 登录响应：直接成功，或返回候选账号等待选择 */
export type LoginResponse = LoginResult | { needChoose: true, accounts: LoginCandidate[] }

/** 本地保存的登录账号（仅作登录页快速回填，不保存 token） */
export interface SavedAccount {
  userId: string
  username: string
  nickname: string
  avatar: string
}

/** 注册申请状态 */
export type RegistrationStatus = 'pending' | 'approved' | 'rejected'

/** 注册审批进度（用户侧查询，不含截图与密码） */
export interface RegistrationProgress {
  username: string
  nickname: string
  status: RegistrationStatus
  reject_reason?: string
  create_time: string
  review_time?: string
}

/** 管理员审批列表项 */
export interface RegistrationItem extends RegistrationProgress {
  id: string
  /** 提交申请的 userToken 对应用户 id（必填） */
  user_id: string
  phone?: string
  email?: string
  payment_screenshot?: string
}

/** 注册申请提交参数 */
export interface RegisterPayload {
  username: string
  nickname: string
  password: string
  phone?: string
  email?: string
  paymentScreenshot: string
}
