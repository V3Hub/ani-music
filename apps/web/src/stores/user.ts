/**
 * 用户状态 —— token 与鉴权相关。
 *
 * 职责：
 *  - token 作为单一真相源（single source of truth）
 *  - localStorage 持久化（key: AIN_MUSIC_TOKEN）
 *  - axios 拦截器 / 自动登录 / 任意业务代码 都从此读写
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { SavedAccount, UserProfile } from '@/types/user'

const TOKEN_KEY = 'AIN_MUSIC_TOKEN'
const REFRESH_TOKEN_KEY = 'AIN_MUSIC_REFRESH_TOKEN'
const TOKEN_EXPIRES_AT_KEY = 'AIN_MUSIC_TOKEN_EXPIRES_AT'
const ACCOUNTS_KEY = 'AIN_MUSIC_ACCOUNTS'
const LOGGED_OUT_KEY = 'AIN_MUSIC_LOGGED_OUT'
const BAN_INFO_KEY = 'AIN_MUSIC_BAN_INFO'

/** 封禁信息：被封禁账号的封禁原因与截止时间（banUntil 空串表示永久封禁） */
export interface BanInfo {
  reason: string
  banUntil: string
}

function tryReadLocal(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function tryWriteLocal(token: string | null) {
  try {
    if (token === null)
      localStorage.removeItem(TOKEN_KEY)
    else
      localStorage.setItem(TOKEN_KEY, token)
  } catch { /* 隐私模式下可能写入失败，忽略 */ }
}

function tryReadRefreshLocal(): string | null {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY)
  } catch {
    return null
  }
}

function tryWriteRefreshLocal(token: string | null) {
  try {
    if (token === null)
      localStorage.removeItem(REFRESH_TOKEN_KEY)
    else
      localStorage.setItem(REFRESH_TOKEN_KEY, token)
  } catch { /* 忽略写入失败 */ }
}

function readTokenExpiresAt(): number | null {
  try {
    const v = localStorage.getItem(TOKEN_EXPIRES_AT_KEY)
    return v ? Number(v) || null : null
  } catch {
    return null
  }
}

function writeTokenExpiresAt(value: number | null) {
  try {
    if (value === null)
      localStorage.removeItem(TOKEN_EXPIRES_AT_KEY)
    else
      localStorage.setItem(TOKEN_EXPIRES_AT_KEY, String(value))
  } catch { /* 忽略写入失败 */ }
}

/** 读取本地保存的可切换账号列表 */
function readAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function writeAccounts(list: SavedAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list))
  } catch { /* 忽略写入失败 */ }
}

/** 是否处于主动退出状态：为 true 时不再自动登录账号（游客入口除外） */
function readLoggedOut(): boolean {
  try {
    return localStorage.getItem(LOGGED_OUT_KEY) === '1'
  } catch {
    return false
  }
}

function writeLoggedOut(value: boolean) {
  try {
    if (value)
      localStorage.setItem(LOGGED_OUT_KEY, '1')
    else
      localStorage.removeItem(LOGGED_OUT_KEY)
  } catch { /* 忽略写入失败 */ }
}

/** 读取本地保存的封禁信息 */
function readBanInfo(): BanInfo | null {
  try {
    const raw = localStorage.getItem(BAN_INFO_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return { reason: String((parsed as BanInfo).reason || ''), banUntil: String((parsed as BanInfo).banUntil || '') }
  } catch {
    return null
  }
}

function writeBanInfo(info: BanInfo | null) {
  try {
    if (info === null)
      localStorage.removeItem(BAN_INFO_KEY)
    else
      localStorage.setItem(BAN_INFO_KEY, JSON.stringify(info))
  } catch { /* 忽略写入失败 */ }
}

export const useUserStore = defineStore('user', () => {
  // ------- state -------
  const token = ref<string | null>(tryReadLocal())
  /** refresh token：access token 过期后用于无感续期 */
  const refreshToken = ref<string | null>(tryReadRefreshLocal())
  /** access token 过期时间戳（ms），用于前端主动续期判断 */
  const tokenExpiresAt = ref<number | null>(readTokenExpiresAt())
  /** 历史登录账号：用于登录页多用户一键切换 */
  const savedAccounts = ref<SavedAccount[]>(readAccounts())
  /** 本次自动登录是否新建了用户：仅内存标记，用于播放页的首次欢迎提示 */
  const newUserWelcome = ref(false)
  /** 主动退出登录：为 true 时跳过自动登录，需手动登录或进入游客模式 */
  const loggedOut = ref(readLoggedOut())
  /** 封禁信息：非 null 表示当前会话属于被封禁账号，前端跳转封禁详情页 */
  const banInfo = ref<BanInfo | null>(readBanInfo())

  // ------- getters -------
  const isLoggedIn = computed(() => !!token.value)
  const isBanned = computed(() => !!banInfo.value)

  // ------- actions -------

  /** 写入 access token（内存 + localStorage）；refresh token 保持不变（兼容旧调用） */
  function setToken(value: string) {
    token.value = value
    tryWriteLocal(value)
  }

  /** 写入 access + refresh token，并记录 access token 过期时间 */
  function setTokens(access: string, refresh: string, expiresIn: number) {
    token.value = access
    refreshToken.value = refresh
    const expiresAt = Date.now() + Math.max(0, Math.floor(Number(expiresIn) || 0)) * 1000
    tokenExpiresAt.value = expiresAt
    tryWriteLocal(access)
    tryWriteRefreshLocal(refresh)
    writeTokenExpiresAt(expiresAt)
  }

  /** 清除全部登录态（access / refresh / 过期时间） */
  function clearToken() {
    token.value = null
    refreshToken.value = null
    tokenExpiresAt.value = null
    tryWriteLocal(null)
    tryWriteRefreshLocal(null)
    writeTokenExpiresAt(null)
  }

  /** 读取当前 access token，便于 axios 拦截器等同步场景调用 */
  function getToken(): string | null {
    return token.value
  }

  /** 读取当前 refresh token */
  function getRefreshToken(): string | null {
    return refreshToken.value
  }

  /** access token 是否已过期（未记录过期时间时视为未过期，交由服务端 401 兜底） */
  function isAccessTokenExpired(): boolean {
    return !!tokenExpiresAt.value && Date.now() >= tokenExpiresAt.value
  }

  /** access token 是否临近过期（默认剩余 5 分钟内），用于提前无感续期，避免请求被阻塞 */
  function isAccessTokenNearExpiry(marginMs = 5 * 60 * 1000): boolean {
    return !!tokenExpiresAt.value && (tokenExpiresAt.value - Date.now()) <= marginMs
  }

  /** 登录成功后保存账号到历史列表（同 userId 覆盖，最多保留 5 个） */
  function saveAccount(profile: UserProfile) {
    const item: SavedAccount = {
      userId: profile.id,
      username: profile.username,
      nickname: profile.nickname,
      avatar: profile.avatar,
    }
    const list = [item, ...savedAccounts.value.filter(a => a.userId !== item.userId)].slice(0, 5)
    savedAccounts.value = list
    writeAccounts(list)
  }

  /** 从历史列表移除某个账号 */
  function removeAccount(userId: string) {
    savedAccounts.value = savedAccounts.value.filter(a => a.userId !== userId)
    writeAccounts(savedAccounts.value)
  }

  /** 标记/取消「新建用户欢迎提示」 */
  function setNewUserWelcome(value: boolean) {
    newUserWelcome.value = value
  }

  /** 标记/取消主动退出状态（退出后不再自动登录） */
  function setLoggedOut(value: boolean) {
    loggedOut.value = value
    writeLoggedOut(value)
  }

  /** 记录封禁信息（被封禁账号的自动登录 / 封禁 403 / 封禁详情页共用） */
  function setBanInfo(info: BanInfo) {
    banInfo.value = { reason: info.reason || '', banUntil: info.banUntil || '' }
    writeBanInfo(banInfo.value)
  }

  /** 清除封禁信息（解封 / 正常登录 / 正常会话） */
  function clearBanInfo() {
    banInfo.value = null
    writeBanInfo(null)
  }

  return {
    // state
    token,
    refreshToken,
    tokenExpiresAt,
    savedAccounts,
    newUserWelcome,
    loggedOut,
    banInfo,
    // getters
    isLoggedIn,
    isBanned,
    // actions
    setToken,
    setTokens,
    clearToken,
    getToken,
    getRefreshToken,
    isAccessTokenExpired,
    isAccessTokenNearExpiry,
    saveAccount,
    removeAccount,
    setNewUserWelcome,
    setLoggedOut,
    setBanInfo,
    clearBanInfo,
  }
})
