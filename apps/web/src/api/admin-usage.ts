import { request } from '@/utils/request'

export interface ApiRouteUsage {
  path: string
  method: string
  calls: number
  errors: number
  avgMs: number
  maxMs: number
}

export interface CloudflareUsage {
  configured: boolean
  days?: string[]
  workers?: {
    requests: number
    errors: number
    subrequests: number
    cpuP50: number
    cpuP99: number
    trend: Array<{ day: string, requests: number, errors: number }>
  }
  d1?: {
    readQueries: number
    writeQueries: number
    responseBytes: number
    p90Ms: number
    sizeBytes: number
    rowsRead24h: number
    rowsWritten24h: number
  }
  kv?: { requests: number, reads: number, writes: number, deletes: number, lists: number }
  errors?: string[]
}

export interface AdminUsageResp {
  today: { calls: number, errors: number, errorRate: number, avgMs: number }
  trends: { days: string[], calls: number[], errors: number[] }
  routes: ApiRouteUsage[]
  cloudflare: CloudflareUsage
}

export function getAdminUsage() {
  return request.get<AdminUsageResp>('/api/admin/usage')
}

/** 最轻量接口：不查数据库，用于测试本站 API 网络与 Worker 基础耗时 */
export function checkApiHealth() {
  return request.get<{ status: string, time: string }>('/api/health')
}
