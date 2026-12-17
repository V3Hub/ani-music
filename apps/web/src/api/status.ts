/**
 * 服务状态接口 —— 供 /status 页面展示
 * 后端会真实探测数据库、KV 与各启用播放源的上游解析接口，结果缓存 30 秒。
 */
import { request } from '@/utils/request'

export interface StatusService {
  key: string
  name: string
  ok: boolean
  ms: number
}

export interface StatusSource {
  /** 播放源标识：前台用 obfuscateSourceLabel 显示为「音源 N」，不暴露真实平台名 */
  source: string
  /** 1 启用，0 管理员手动禁用，2 自动禁用 */
  enabled: number
  ok: boolean
  ms: number
  /** 上游 HTTP 状态码，0 表示没有拿到响应 */
  code: number
  error: string
}

export interface ServerStatus {
  status: 'ok' | 'degraded' | 'down'
  time: string
  region: string
  colo: string
  services: StatusService[]
  sources: StatusSource[]
  /** 命中后端 30 秒缓存时为 true，表示这次没有重新探测 */
  cached: boolean
}

export async function getServerStatus(): Promise<ServerStatus> {
  return request.get<ServerStatus>('/api/status')
}

/** 最轻量健康检查：不查库、不请求上游，专用于「本站接口」测速 */
export function checkApiHealth() {
  return request.get<{ status: string, time: string }>('/api/health')
}
