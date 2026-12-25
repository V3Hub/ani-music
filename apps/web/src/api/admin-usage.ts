import { request } from '@/utils/request'

export interface ApiRouteUsage {
  path: string
  method: string
  calls: number
  errors: number
  avgMs: number
  maxMs: number
}

/** Cloudflare 官方免费版限额（每日 / 总量） */
export interface CloudflareLimits {
  workersRequestsPerDay: number
  workersCpuMsPerInvocation: number
  d1RowsReadPerDay: number
  d1RowsWrittenPerDay: number
  d1StorageBytes: number
  kvReadsPerDay: number
  kvWritesPerDay: number
  kvDeletesPerDay: number
  kvListsPerDay: number
}

export interface CloudflareUsage {
  configured: boolean
  /** 限额方案标识（目前按 free 免费版额度展示） */
  plan?: string
  limits?: CloudflareLimits
  days?: string[]
  workers?: {
    requests: number
    errors: number
    subrequests: number
    cpuP50: number
    cpuP99: number
    /** 今日（UTC）请求数 / 错误数，用于对照每日免费限额 */
    todayRequests?: number
    todayErrors?: number
    trend: Array<{ day: string, requests: number, errors: number }>
  }
  d1?: {
    readQueries: number
    writeQueries: number
    responseBytes: number
    p90Ms: number
    sizeBytes: number
    /** 今日（UTC）读取 / 写入的行数，对照 D1 每日免费限额 */
    rowsReadToday: number
    rowsWrittenToday: number
  }
  kv?: {
    requests: number
    reads: number
    writes: number
    deletes: number
    lists: number
    /** 今日（UTC）KV 操作数，用于对照每日免费限额 */
    todayRequests?: number
    todayReads?: number
    todayWrites?: number
    todayDeletes?: number
    todayLists?: number
  }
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
