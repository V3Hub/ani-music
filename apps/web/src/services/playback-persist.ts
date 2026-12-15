/**
 * 播放进度记忆：把队列、当前歌曲、进度、播放模式落到 localStorage。
 * 刷新或重新打开页面后恢复这些信息，但不自动播放（浏览器要求先有用户手势）。
 */
import type { PlayMode, Song } from '@/types/music'
import type { QueueSource } from '@/stores/player'

const STORAGE_KEY = 'player-state-v1'
/** 队列最多记住的歌曲数，避免 localStorage 过大 */
const MAX_SONGS = 200

export interface SavedPlayback {
  list: Song[]
  index: number
  time: number
  playMode: PlayMode
  queueSource: QueueSource | null
  savedAt: number
}

/** 读取上次的播放状态，数据损坏时直接丢弃 */
export function loadSavedPlayback(): SavedPlayback | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw)
      return null
    const data = JSON.parse(raw) as SavedPlayback
    if (!Array.isArray(data.list) || !data.list.length)
      return null
    return {
      // 会话级的不可播放标记不持久化，避免下次打开时把可播歌曲永久跳过
      list: data.list.map(song => ({ ...song, unavailable: false })),
      index: Math.max(0, Math.min(data.index || 0, data.list.length - 1)),
      time: Number.isFinite(data.time) ? data.time : 0,
      playMode: data.playMode || 'list',
      queueSource: data.queueSource ?? null,
      savedAt: data.savedAt || 0,
    }
  }
  catch {
    return null
  }
}

/** 保存当前播放状态 */
export function savePlayback(state: Omit<SavedPlayback, 'savedAt'>) {
  if (!state.list.length)
    return
  try {
    const payload: SavedPlayback = {
      ...state,
      list: state.list.slice(0, MAX_SONGS),
      savedAt: Date.now(),
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }
  catch {
    // 隐私模式 / 配额不足时静默失败，不影响播放
  }
}

/** 清空记忆（例如手动清空播放队列） */
export function clearSavedPlayback() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  }
  catch {
    // 忽略
  }
}
