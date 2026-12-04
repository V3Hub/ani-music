/**
 * 播放源配置 API
 */
import { request } from '@/utils/request'

export interface SongSourceOption {
  source: string
  name: string
}

export interface AdminSongSourceItem extends SongSourceOption {
  /** 1 启用，0 禁用 */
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
