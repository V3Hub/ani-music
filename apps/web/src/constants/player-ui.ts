/** 记录播放页当前底栏 Tab：刷新页面或从其他页面返回时恢复原来页面 */
export const PLAYER_RETURN_TAB_KEY = 'AIN_PLAYER_RETURN_TAB'

/** 从设置弹框跳转其他页面时打标记：返回播放页后重新打开设置弹框 */
export const SETTINGS_RETURN_KEY = 'AIN_PLAYER_SETTINGS_RETURN'

/** 播放源选项（后端下发，不在前端硬编码） */
export interface PlaybackSourceOption {
  label: string
  value: string
  /** 可选图标（Phosphor 图标名） */
  icon?: string
  /** 已禁用（自动熔断或管理员关闭）：置灰、不可选择 */
  disabled?: boolean
  /** 禁用原因：admin_disabled 管理员禁用（不自动恢复）/ auto_disabled 自动禁用（可自动恢复） */
  status?: 'enabled' | 'admin_disabled' | 'auto_disabled'
}

/** 播放源标识 —— 字符串，后端动态下发 */
export type PlaybackSource = string

/** 当前已知播放源顺序 —— 由后端 /api/song/sources 拉取后 registerPlaybackSources 更新 */
let sourceOrder: string[] = []

/** 注册后端下发的播放源顺序（按 sort ASC 排列） */
export function registerPlaybackSources(sources: string[]) {
  if (Array.isArray(sources) && sources.length)
    sourceOrder = [...sources]
}

/**
 * 前台展示用：模糊播放源具体名称，不暴露真实平台。
 * 按当前已知顺序映射为「音源 N」；未知或空值统一显示「在线音源」。
 * 后台管理页面（AdminSongSourceView）仍展示真实名称，不调用本函数。
 */
export function obfuscateSourceLabel(source?: string): string {
  if (!source)
    return '在线音源'
  const idx = sourceOrder.indexOf(source)
  if (idx >= 0)
    return `音源 ${idx + 1}`
  return '在线音源'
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

/** 听歌场景（由后端热门标签动态生成，前端不写死数据） */
export interface ListeningSceneOption {
  value: string
  label: string
  icon: string
}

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
