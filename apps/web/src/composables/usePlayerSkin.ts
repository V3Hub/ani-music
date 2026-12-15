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
  /** 氛围层背景（CSS 渐变），空串表示不加氛围层 */
  ambient: string
}

export const PLAYER_SKINS: PlayerSkin[] = [
  { id: 'default', name: '跟随封面', vip: false, ambient: '' },
  {
    id: 'aurora',
    name: '极光',
    vip: true,
    ambient: 'radial-gradient(circle at 18% 12%, rgba(96, 165, 250, 0.5), transparent 60%), radial-gradient(circle at 82% 88%, rgba(167, 139, 250, 0.42), transparent 62%)',
  },
  {
    id: 'sunset',
    name: '日落',
    vip: true,
    ambient: 'radial-gradient(circle at 20% 18%, rgba(251, 146, 60, 0.45), transparent 60%), radial-gradient(circle at 80% 88%, rgba(244, 114, 182, 0.38), transparent 62%)',
  },
  {
    id: 'forest',
    name: '深林',
    vip: true,
    ambient: 'radial-gradient(circle at 22% 16%, rgba(52, 211, 153, 0.42), transparent 60%), radial-gradient(circle at 80% 86%, rgba(45, 212, 191, 0.34), transparent 62%)',
  },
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
