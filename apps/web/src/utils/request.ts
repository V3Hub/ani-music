/**
 * HTTP 客户端 —— axios 实例与全局配置
 *
 * 约定：
 *  - 响应结构统一为 { code, message, data }，code === 0 视为成功
 *  - 请求自动携带 Bearer Token（来自 stores/user）与 X-Device-Type 设备类型请求头
 *  - 401 清理登录态并回到开屏页重新自动登录，其余错误统一 toast 提示
 *  - 403 封禁响应（data 中带 banUntil）保留 token、记录封禁信息并跳转封禁详情页 /banned
 *  - 服务端返回的错误（HTTP 异常状态 / 业务 code 非成功）自动上报错误日志，
 *    断网 / 超时等用户自身网络问题不上报
 */
import type { AxiosError, AxiosInstance, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios'
import axios from 'axios'
import { showToast } from 'vant'
import { useUserStore } from '@/stores/user'
import type { ApiResponse } from '@/types/api'
import { getDeviceType } from '@/utils/device'
import { isNetworkError, reportApiError } from '@/utils/error-reporter'

const SUCCESS_CODE = 200
/** 记录上次重新登录的时间，用于防止自动登录失败时无限刷新 */
const RELOGIN_KEY = 'ain-music:relogin-at'
/** 本次页面生命周期内是否已触发刷新，避免并发 401 重复提示 */
let reloginPending = false

/**
 * 401 处理：回到开屏页重新走自动登录流程
 * 页面 reload 后会重新展示 index.html 的开屏动画，并在 main.ts 里重新获取 token
 */
function relogin() {
  if (reloginPending)
    return
  const last = Number(sessionStorage.getItem(RELOGIN_KEY) || 0)
  // 5 秒内已重登过 —— 说明自动登录失败，不再刷新，避免死循环
  if (Date.now() - last < 5000) {
    showToast('登录失败，请稍后重试')
    return
  }
  reloginPending = true
  sessionStorage.setItem(RELOGIN_KEY, String(Date.now()))
  // 刷新失败后重载会走指纹自动登录（可能以游客身份进入），不能提示“重新登录”误导用户
  showToast('登录状态已失效，正在重新加载…')
  window.setTimeout(() => window.location.reload(), 300)
}

const http: AxiosInstance = axios.create({
  // baseURL 留空：开发环境走 vite /api 代理，生产环境由 .env 写完整域名（不带 /api 后缀）
  // API 文件里统一显式写 /api/xxx 路径
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  timeout: Number(import.meta.env.VITE_API_TIMEOUT) || 10000,
  headers: { 'Content-Type': 'application/json' },
})

/** refresh 接口返回的双 token */
interface RefreshResult {
  token: string
  refreshToken: string
  expiresIn: number
}

/** 并发中的续期请求：多个同时过期的请求共享同一次 refresh，避免并发刷接口 */
let refreshPromise: Promise<string | null> | null = null

/**
 * 用 refresh token 无感续期。成功返回新 access token（已写入 store），失败返回 null。
 * 并发复用同一个 Promise；续期请求自身标记 _skipAuthRefresh，避免被 401 拦截器递归处理。
 */
export async function refreshSession(): Promise<string | null> {
  if (refreshPromise)
    return refreshPromise
  refreshPromise = (async () => {
    try {
      const userStore = useUserStore()
      const rt = userStore.getRefreshToken()
      if (!rt)
        return null
      const res = await http.post<ApiResponse<RefreshResult>>(
        '/api/user/refresh',
        { refreshToken: rt },
        { _skipAuthRefresh: true } as any,
      )
      const data = res.data?.data
      if (!data?.token)
        return null
      userStore.setTokens(data.token, data.refreshToken, data.expiresIn)
      return data.token
    } catch {
      return null
    } finally {
      refreshPromise = null
    }
  })()
  return refreshPromise
}

http.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const userStore = useUserStore()
  // 每个请求都带上设备类型请求头（后端强制要求，缺失直接拒绝），同时用于同类型互斥登录
  config.headers.set('X-Device-Type', getDeviceType())
  // access token 已过期或临近过期（剩余 5 分钟内）：先无感续期再发请求，避免先吃一个 401
  // refresh 请求自身标记 _skipAuthRefresh，跳过此处避免递归
  if (!(config as any)._skipAuthRefresh
    && userStore.getToken()
    && (userStore.isAccessTokenExpired() || userStore.isAccessTokenNearExpiry())
    && !userStore.loggedOut) {
    await refreshSession().catch(() => null)
  }
  // 拦截器回调是懒执行的，此时 Pinia 已就绪
  const token = userStore.getToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

http.interceptors.response.use(
  response => response,
  async (error: AxiosError<ApiResponse>) => {
    // 续期请求自身出错：静默，由调用方（refreshSession）兜底，不上报不弹窗
    if ((error.config as any)?._skipAuthRefresh) {
      return Promise.reject(error)
    }

    const status = error.response?.status
    const message = error.response?.data?.msg || error.response?.data?.message
    const userStore = useUserStore()
    const cfg = error.config as any
    // 静默请求（如播放源解析）：跳过错误上报与 toast，但仍走 401 续期，保证播放不中断
    const silent = !!cfg?._silent
    // 有 refresh token 的 401 会被无感续期消化，不计入错误日志，避免每 2 小时刷一条
    const silentRefreshable = status === 401
      && !userStore.loggedOut
      && !!userStore.getRefreshToken()
      && !cfg?._retried

    // 只上报服务端明确返回的错误；断网 / 超时 / 主动取消 / 静默请求不上报
    if (!isNetworkError(error) && !silentRefreshable && !silent) {
      reportApiError({
        url: error.config?.url || '',
        method: error.config?.method || 'GET',
        httpStatus: status || 0,
        bizCode: error.response?.data?.code ?? null,
        message: message || error.message || '请求失败',
        requestPayload: error.config?.params ?? error.config?.data,
        responseBody: error.response?.data,
      })
    }

    // 封禁 403：接口封禁响应统一带 data.banUntil 标记。
    // 被禁账号正常持有 token（仅登录 / 注册 / 个人信息可用），这里保留 token、记录封禁信息并跳转封禁详情页。
    const banData = error.response?.data?.data as Record<string, unknown> | undefined
    const isBanned = status === 403
      && !!banData
      && typeof banData === 'object'
      && 'banUntil' in banData
    if (isBanned) {
      const reqUrl = String(error.config?.url || '')
      // 登录接口的封禁 403 属于「尝试登录被封账号」，只提示原因、不跳转封禁详情页
      const isLoginRequest = reqUrl.startsWith('/api/user/login')
      if (!isLoginRequest) {
        userStore.setBanInfo({
          reason: String(banData?.reason || ''),
          banUntil: String(banData?.banUntil || ''),
        })
        const pathname = window.location.pathname
        const onBannedPage = pathname.startsWith('/banned')
        const onRegisterPage = pathname.startsWith('/register')
        if (!onBannedPage && !onRegisterPage) {
          window.location.replace('/banned')
          return Promise.reject(error)
        }
      }
    }

    if (status === 401) {
      // 尝试用 refresh token 续期并重试原请求（只重试一次，_retried 防递归）；静默请求同样保留
      if (!userStore.loggedOut && !cfg?._retried) {
        const newToken = await refreshSession()
        if (newToken && cfg) {
          cfg.headers = cfg.headers || {}
          cfg.headers.Authorization = `Bearer ${newToken}`
          cfg._retried = true
          try {
            return await http(cfg)
          } catch (retryErr) {
            return Promise.reject(retryErr)
          }
        }
      }
      // 续期不可用 / 失败：清登录态，主动退出回登录页，否则走自动重登
      userStore.clearToken()
      if (userStore.loggedOut) {
        window.location.replace('/login')
      } else {
        relogin()
      }
    } else if (!silent && error.code !== 'ERR_CANCELED') {
      // 非静默、非主动取消才弹 toast；切歌主动取消（ERR_CANCELED）不打扰用户
      if (error.code === 'ECONNABORTED') {
        showToast('请求超时，请检查网络')
      } else if (!status) {
        showToast('网络异常，请稍后重试')
      } else if (status === 403) {
        // 优先展示后端 msg（"账号已被封禁" / "无管理员权限" 等），没有再兜底
        showToast(message || '没有访问权限')
      } else if (status === 404) {
        showToast('请求的资源不存在')
      } else if (status >= 500) {
        showToast('服务器开小差了，请稍后再试')
      } else {
        showToast(message || '请求失败')
      }
    }

    return Promise.reject(error)
  },
)

/** 请求元信息：业务错误上报时用于还原调用细节 */
interface RequestMeta {
  url: string
  method: string
  payload?: unknown
  /** 静默：跳过错误上报与 toast，但仍抛出异常、仍走 401 续期（用于播放源解析等高频失败场景） */
  silent?: boolean
}

/** 解包后端统一响应结构，业务错误（code !== 成功码）上报后再抛出 */
async function unwrap<T>(pending: Promise<{ data: ApiResponse<T> }>, meta: RequestMeta): Promise<T> {
  const { data } = await pending
  if (data.code !== SUCCESS_CODE) {
    const message = data.msg || data.message || '请求失败'
    // 静默请求不上报、不弹窗（如播放源解析失败很常见），但仍抛出由调用方处理
    if (!meta.silent) {
      reportApiError({
        url: meta.url,
        method: meta.method,
        httpStatus: 200,
        bizCode: data.code,
        message,
        requestPayload: meta.payload,
        responseBody: data,
      })
      showToast(message)
    }
    throw new Error(message)
  }
  return data.data
}

export const request = {
  get: <T>(url: string, config?: AxiosRequestConfig) =>
    unwrap<T>(http.get<ApiResponse<T>>(url, config), { url, method: 'GET', payload: config?.params, silent: !!(config as any)?._silent }),
  post: <T>(url: string, payload?: unknown, config?: AxiosRequestConfig) =>
    unwrap<T>(http.post<ApiResponse<T>>(url, payload, config), { url, method: 'POST', payload, silent: !!(config as any)?._silent }),
  put: <T>(url: string, payload?: unknown, config?: AxiosRequestConfig) =>
    unwrap<T>(http.put<ApiResponse<T>>(url, payload, config), { url, method: 'PUT', payload, silent: !!(config as any)?._silent }),
  delete: <T>(url: string, config?: AxiosRequestConfig) =>
    unwrap<T>(http.delete<ApiResponse<T>>(url, config), { url, method: 'DELETE', payload: config?.params, silent: !!(config as any)?._silent }),
}

export default http
