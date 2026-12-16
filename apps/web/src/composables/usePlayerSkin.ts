/**
 * 播放页皮肤 —— 纯前端氛围层
 *
 * 只改变播放页背景的氛围光晕，不参与封面取色，
 * 因此不会影响文字对比度与弹层配色。偏好存 localStorage，跨会话保留。
 */
import { ref } from 'vue'

export interface PlayerSkin {
  id: string
  name: string
  /** 是否会员专属 */
  vip: boolean
  /** 氛围层背景（纯色，铺满整屏），空串表示不加氛围层 */
  ambient: string
  /** 固定页面底色（覆盖封面取色），如黑金皮肤的纯黑底 */
  background?: string
  /** 固定高亮主色（覆盖封面取色），如黑金皮肤的金色 */
  primary?: string
}

export const PLAYER_SKINS: PlayerSkin[] = [
  { id: 'default', name: '跟随封面', vip: false, ambient: '' },
  // 必须用纯色：渐变带透明边缘，四周会露出底色，看起来铺不满全屏
  { id: 'aurora', name: '极光', vip: true, ambient: 'rgba(96, 165, 250, 0.5)' },
  { id: 'sunset', name: '日落', vip: true, ambient: 'rgba(251, 146, 60, 0.45)' },
  { id: 'forest', name: '深林', vip: true, ambient: 'rgba(52, 211, 153, 0.42)' },
  // 黑金：纯黑底 + 金色高亮，底色与主色都固定，不跟随封面取色
  { id: 'noir', name: '黑金', vip: true, ambient: '', background: '#000000', primary: '#d4af37' },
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
