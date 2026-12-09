import { request } from '@/utils/request'

/** 今日 / 昨日计数（用于环比） */
export interface DayCount {
  today: number
  yesterday: number
}

export interface AdminStatsResp {
  today: {
    newUsers: DayCount
    favorites: DayCount
    comments: DayCount
    wishes: DayCount
    listeners: DayCount
    playRecords: DayCount
    /** 今日人均听歌首数 = 播放记录 / 听歌人数 */
    avgSongsPerListener: number
  }
  users: {
    total: number
    vip: number
    banned: number
    pending: number
    active7: number
    active30: number
    /** 近 30 天活跃率（百分比，0-100） */
    activeRate30: number
  }
  trends: {
    /** 近 14 天北京日期（YYYY-MM-DD，升序） */
    days: string[]
    newUsers: number[]
    listeners: number[]
    playRecords: number[]
  }
  topSongs: Array<{ id: string, title: string, artist: string, listeners: number }>
  topUsers: Array<{ id: string, nickname: string, songCount: number, lastActive: string }>
}

/** 管理员：用户分析统计（播放指标为「听歌人数 / 播放记录」，非真实播放次数） */
export function getAdminStats() {
  return request.get<AdminStatsResp>('/api/admin/stats')
}
