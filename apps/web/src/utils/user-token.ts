/**
 * userToken / 游客占位常量 —— 统一从这里导出，避免到处散落 'guest' / '游客' 字面量。
 */

/** 未登录 / 未识别用户的 userToken 占位 */
export const GUEST_USER_TOKEN = 'guest'

/** 未登录 / 未识别用户的默认显示名（中文 UI 用「游客」） */
export const DEFAULT_DISPLAY_NAME = '游客'

/** 后端返回的用户 id（已编码）转成与 token 前半段一致的 userToken（base64） */
export function toUserToken(userId?: string | number | null): string {
  return userId != null && userId !== '' ? btoa(String(userId)) : GUEST_USER_TOKEN
}

/** 反向：从 userToken 解析出用户标识，解析失败返回空串 */
export function fromUserToken(userToken?: string): string {
  if (!userToken || userToken === GUEST_USER_TOKEN)
    return ''
  try {
    return atob(userToken)
  } catch {
    return ''
  }
}

/**
 * 统一的用户展示名解析。
 * 优先级：nickname → username → userId 的 userToken → 占位。
 * 适用场景：评论作者、歌单作者、我的页等。
 */
export interface DisplayNameInput {
  nickname?: string | null
  username?: string | null
  /** 用户 id（编码串）或 userId 字符串 */
  userId?: number | string | null
  userToken?: string | null
}

export function resolveDisplayName(input: DisplayNameInput): string {
  if (input.nickname)
    return input.nickname
  if (input.username)
    return input.username
  if (input.userId != null && input.userId !== '')
    return toUserToken(input.userId)
  if (input.userToken && input.userToken !== GUEST_USER_TOKEN)
    return input.userToken
  return DEFAULT_DISPLAY_NAME
}
