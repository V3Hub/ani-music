/**
 * 播放页皮肤 —— 纯前端氛围层
 *
 * 会员皮肤固定「底色 + 高亮主色」，不参与封面取色（由 theme-color 的皮肤覆盖生效），
 * 因此不会叠加半透明氛围层，也就不会干扰封面与滑动动画。偏好存 localStorage，跨会话保留。
 */
import { ref } from 'vue'

export interface PlayerSkin {
  id: string
  name: string
  /** 是否会员专属 */
  vip: boolean
  /** 固定页面底色（覆盖封面取色），整屏纯色铺满 */
  background?: string
  /** 固定高亮主色（覆盖封面取色），用于标签、主按钮等强调元素 */
  primary?: string
}

export const PLAYER_SKINS: PlayerSkin[] = [
  { id: 'default', name: '跟随封面', vip: false },
  // 各皮肤统一「纯色底 + 高亮主色」：底色整屏铺满，不再用氛围渐变层
  { id: 'aurora', name: '极光', vip: true, background: '#050b18', primary: '#60a5fa' },
  { id: 'sunset', name: '日落', vip: true, background: '#160905', primary: '#fb923c' },
  { id: 'forest', name: '深林', vip: true, background: '#03110c', primary: '#34d399' },
  // 黑金：纯黑底 + 金色高亮
  { id: 'noir', name: '黑金', vip: true, background: '#000000', primary: '#d4af37' },
]

const STORAGE_KEY = 'ani-music:player-skin'

/** 读取上次选择的皮肤 id：隐私模式下 localStorage 可能不可用 */
function readSavedId() {
  try {
    return localStorage.getItem(STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

const current = ref<PlayerSkin>(
  PLAYER_SKINS.find(item => item.id === readSavedId()) || PLAYER_SKINS[0],
)

export function usePlayerSkin() {
  /** 切换皮肤：写入本地并立即生效 */
  function setSkin(id: string) {
    const target = PLAYER_SKINS.find(item => item.id === id) || PLAYER_SKINS[0]
    current.value = target
    try {
      localStorage.setItem(STORAGE_KEY, target.id)
    } catch {
      // 存不下也不影响本次使用
    }
  }

  return { skin: current, skins: PLAYER_SKINS, setSkin }
}
