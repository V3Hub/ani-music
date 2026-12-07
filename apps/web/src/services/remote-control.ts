/**
 * 全局键盘 & 电视遥控器事件处理。
 *
 *  按键映射：
 *    Enter / Space / OK        → 播放 / 暂停（焦点在按钮等控件上时交给控件点击）
 *    MediaPlay / MediaPause / MediaPlayPause → 同上
 *    MediaNextTrack / ChannelUp   → 下一首
 *    MediaPreviousTrack / ChannelDown → 上一首
 *    MediaFastForward          → 快进 10s
 *    MediaRewind               → 快退 10s
 *    MediaStop                 → 暂停
 *    ArrowRight / Shift+ArrowRight → 快进 5s
 *    ArrowLeft  / Shift+ArrowLeft  → 快退 5s
 *    ArrowUp              → 音量 +5
 *    ArrowDown            → 音量 -5
 *    NumpadAdd / Equal    → 音量 +5
 *    NumpadSubtract / Minus → 音量 -5
 *    KeyF                 → 收藏 / 取消收藏（触发全局事件）
 *    KeyM                 → 切换播放模式（list / loop）
 *    Escape / 遥控器返回键 → 关闭当前弹窗（触发全局事件）
 *
 *  电视兼容：
 *    - 部分遥控器只填 key 或 keyCode，code 为空，这里统一归一化
 *    - 焦点在可点击控件上时，方向键与 Enter 交给页面控件，便于遥控器导航
 *  任何聚焦在 input/textarea/contenteditable 上时，除 Media* 键外全部忽略，
 *  避免打字时误触发。
 */
import type { PlayMode } from '@/types/music'
import { next, pause, prev, seek, setVolume, toggle } from '@/services/audio-player'
import { usePlayerStore } from '@/stores/player'

/** 快进 / 快退步长（秒） */
const SEEK_STEP = 5
/** 遥控器快进 / 快退步长（秒） */
const MEDIA_SEEK_STEP = 10
/** 音量步长（绝对量 0~1） */
const VOLUME_STEP = 0.05

/** keyCode → 标准键名：电视浏览器往往只给 keyCode */
const KEY_CODE_MAP: Record<number, string> = {
  8: 'Escape',
  13: 'Enter',
  27: 'Escape',
  32: 'Space',
  37: 'ArrowLeft',
  38: 'ArrowUp',
  39: 'ArrowRight',
  40: 'ArrowDown',
  19: 'MediaPause',
  176: 'MediaNextTrack',
  177: 'MediaPreviousTrack',
  178: 'MediaStop',
  179: 'MediaPlayPause',
  412: 'MediaRewind',
  415: 'MediaPlay',
  417: 'MediaFastForward',
  427: 'ChannelUp',
  428: 'ChannelDown',
  461: 'Escape',
  10009: 'Escape',
}

/** key 别名（部分电视 / 旧浏览器） */
const KEY_ALIAS: Record<string, string> = {
  ' ': 'Space',
  'Spacebar': 'Space',
  'Left': 'ArrowLeft',
  'Right': 'ArrowRight',
  'Up': 'ArrowUp',
  'Down': 'ArrowDown',
  'Esc': 'Escape',
  'GoBack': 'Escape',
  'BrowserBack': 'Escape',
}

/** 统一成标准键名：优先 code，其次 key，最后 keyCode 兜底 */
function normalizeKey(e: KeyboardEvent): string {
  if (e.code)
    return e.code
  if (e.key && e.key !== 'Unidentified')
    return KEY_ALIAS[e.key] || e.key
  return KEY_CODE_MAP[e.keyCode] || ''
}

/** 判断当前焦点是否是文本输入类元素 */
function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement))
    return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')
    return true
  if ((el as HTMLElement).isContentEditable)
    return true
  // Vant 的搜索框、picker 等带 contenteditable 或 input
  return !!el.closest('[contenteditable="true"], input, textarea, select')
}

/** 焦点是否落在可点击控件上：是则 Enter/Space/方向键交给控件，方便遥控器导航 */
function isFocusableControl(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement))
    return false
  if (el === document.body || el === document.documentElement)
    return false
  return !!el.closest('button, a[href], [role="button"], [role="menuitem"], [role="option"], [role="tab"]')
}

function onKeyDown(e: KeyboardEvent) {
  const typing = isTypingTarget(document.activeElement)
  const key = normalizeKey(e)

  // Media 键系统级，不管是否在输入框都允许
  switch (key) {
    case 'MediaPlay':
    case 'MediaPause':
    case 'MediaPlayPause':
      e.preventDefault()
      toggle().catch(() => {})
      return
    case 'MediaNextTrack':
    case 'ChannelUp':
      e.preventDefault()
      next().catch(() => {})
      return
    case 'MediaPreviousTrack':
    case 'ChannelDown':
      e.preventDefault()
      prev().catch(() => {})
      return
    case 'MediaFastForward':
      e.preventDefault()
      seek(usePlayerStore().currentTime + MEDIA_SEEK_STEP)
      return
    case 'MediaRewind':
      e.preventDefault()
      seek(usePlayerStore().currentTime - MEDIA_SEEK_STEP)
      return
    case 'MediaStop':
      e.preventDefault()
      pause()
      return
  }

  if (typing)
    return

  const player = usePlayerStore()
  const focusOnControl = isFocusableControl(document.activeElement)

  switch (key) {
    case 'Enter':
    case 'Space':
      // 焦点在按钮等控件上：走原生点击，支持遥控器 OK 操作界面
      if (focusOnControl)
        return
      e.preventDefault()
      toggle().catch(() => {})
      break

    case 'ArrowRight':
      if (focusOnControl)
        return
      e.preventDefault()
      if (e.shiftKey)
        next().catch(() => {})
      else
        seek(player.currentTime + SEEK_STEP)
      break

    case 'ArrowLeft':
      if (focusOnControl)
        return
      e.preventDefault()
      if (e.shiftKey)
        prev().catch(() => {})
      else
        seek(player.currentTime - SEEK_STEP)
      break

    case 'ArrowUp':
    case 'Equal':
    case 'NumpadAdd':
      if (focusOnControl && key === 'ArrowUp')
        return
      e.preventDefault()
      setVolume(Math.min(1, player.volume + VOLUME_STEP))
      break

    case 'ArrowDown':
    case 'Minus':
    case 'NumpadSubtract':
      if (focusOnControl && key === 'ArrowDown')
        return
      e.preventDefault()
      setVolume(Math.max(0, player.volume - VOLUME_STEP))
      break

    case 'KeyF': {
      e.preventDefault()
      const id = player.currentSong?.id
      if (id) {
        // 派发自定义事件，由组件监听执行收藏
        window.dispatchEvent(new CustomEvent('ain:favorite', { detail: { id } }))
      }
      break
    }

    case 'KeyM': {
      e.preventDefault()
      const modes: PlayMode[] = ['list', 'loop']
      const idx = modes.indexOf(player.playMode)
      const nextMode = modes[(idx + 1) % modes.length]
      player.setPlayMode(nextMode)
      break
    }

    case 'Escape':
      // 包含电视遥控器返回键（GoBack / keyCode 461、10009）
      e.preventDefault()
      window.dispatchEvent(new CustomEvent('ain:escape'))
      break

    default:
      break
  }
}

/**
 * 启用全局键盘 / 遥控器监听。
 * 通常在应用入口调用一次即可。
 */
export function enableRemoteControls() {
  window.addEventListener('keydown', onKeyDown)
}

/** 关闭监听（SSR / 卸载时） */
export function disableRemoteControls() {
  window.removeEventListener('keydown', onKeyDown)
}
