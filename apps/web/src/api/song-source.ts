/**
 * 播放源配置 API
 */
import { request } from '@/utils/request'

/** 播放源状态：enabled 启用 / admin_disabled 管理员禁用（不自动恢复）/ auto_disabled 自动禁用（可自动恢复） */
export type SongSourceStatus = 'enabled' | 'admin_disabled' | 'auto_disabled'

export interface SongSourceOption {
  source: string
  name: string
  /** 1 启用，0 管理员手动禁用，2 自动禁用；非 1 时前台置灰不可选 */
  enabled: number
  /** 后端下发的状态语义，供前台区分「管理员禁用」与「自动禁用」 */
  status: SongSourceStatus
}

export interface AdminSongSourceItem extends SongSourceOption {
  /** 1 启用，0 管理员手动禁用，2 自动禁用（探测或播放失败熔断，恢复后自动启用） */
  enabled: number
  sort: number
}

/** 前台：启用中的播放源 */
export function getSongSources() {
  return request.get<SongSourceOption[]>('/api/song/sources')
}

/** 管理员：全部播放源（含禁用） */
export function getAdminSongSources() {
  return request.get<AdminSongSourceItem[]>('/api/admin/song-sources')
}

/** 管理员：启用 / 禁用播放源 */
export function toggleSongSource(source: string, enabled: boolean) {
  return request.post<null>('/api/admin/song-source/toggle', { source, enabled })
}
