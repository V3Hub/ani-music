/** 用户举报 —— 管理员查看与处理 */
import type { PageResult } from '@/types/api'
import { request } from '@/utils/request'

export type UserReportStatus = 'pending' | 'resolved'

export interface UserReportItem {
  id: string
  reporterId: string
  reporterName: string
  targetId: string
  targetName: string
  reason: string
  detail: string
  status: UserReportStatus
  createTime: string
  handleTime: string
}

export interface UserReportQuery {
  status?: UserReportStatus | 'all'
  page?: number
  pageSize?: number
}

/** 管理员：举报列表（分页） */
export function getAdminUserReports(query: UserReportQuery = {}) {
  return request.get<PageResult<UserReportItem>>('/api/admin/user-reports', { params: query })
}

/** 管理员：标记举报处理状态 */
export function updateUserReportStatus(id: string, status: UserReportStatus) {
  return request.post<null>('/api/admin/user-report/status', { id, status })
}

/** 管理员：删除举报 */
export function deleteUserReport(id: string) {
  return request.post<null>('/api/admin/user-report/delete', { id })
}
