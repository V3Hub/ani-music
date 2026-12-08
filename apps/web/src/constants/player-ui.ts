/** 记录播放页当前底栏 Tab：刷新页面或从其他页面返回时恢复原来页面 */
export const PLAYER_RETURN_TAB_KEY = 'AIN_PLAYER_RETURN_TAB'

/** 从设置弹框跳转其他页面时打标记：返回播放页后重新打开设置弹框 */
export const SETTINGS_RETURN_KEY = 'AIN_PLAYER_SETTINGS_RETURN'

/** 播放源选项 */
export interface PlaybackSourceOption {
  label: string
  value: string
  /** 可选图标（Vant icon 名称） */
  icon?: string
}

export const PLAYBACK_SOURCES: PlaybackSourceOption[] = [
  { label: '网抑云音乐', value: 'netease' },
  { label: '蛋蛋音乐', value: 'qq' },
  { label: '米兔音乐', value: 'mitu' },
]

/** 播放源标识 —— 即 PLAYBACK_SOURCES 中各项的 value */
export type PlaybackSource = (typeof PLAYBACK_SOURCES)[number]['value']

/**
 * 前台展示用：模糊播放源具体名称，不暴露真实平台。
 * 按内置顺序映射为「音源 N」；未知或空值统一显示「在线音源」。
 * 后台管理页面（AdminSongSourceView）仍展示真实名称，不调用本函数。
 */
export function obfuscateSourceLabel(source?: string): string {
  if (!source)
    return '在线音源'
  const idx = PLAYBACK_SOURCES.findIndex(item => item.value === source)
  return idx >= 0 ? `音源 ${idx + 1}` : '在线音源'
}

/** 听歌模式 */
export interface ListeningModeOption {
  value: string
  label: string
}

export const LISTENING_MODES: ListeningModeOption[] = [
  { value: 'default', label: '默认模式' },
  { value: 'familiar', label: '熟悉模式' },
  { value: 'fresh', label: '新鲜模式' },
]

/** 听歌场景 */
export interface ListeningSceneOption {
  value: string
  label: string
  icon: string
}

export const LISTENING_SCENES: ListeningSceneOption[] = [
  { value: 'library', label: '图书馆', icon: 'notes-o' },
  { value: 'emo', label: '深夜EMO', icon: 'star-o' },
  { value: 'dj', label: 'DJ模式', icon: 'music-o' },
  { value: 'sleep', label: '助眠模式', icon: 'closed-eye' },
]

/** 底部导航 */
export interface PlayerNavItem {
  label: string
  key: string
}

export const PLAYER_NAV_ITEMS: PlayerNavItem[] = [
  { label: '发现', key: 'discover' },
  { label: '心愿墙', key: 'wish' },
  { label: '音乐', key: 'music' },
  { label: '福利', key: 'benefit' },
  { label: '我的', key: 'owner' },
]
