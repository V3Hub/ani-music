/**
 * PWA 安装辅助
 *  - Android / Chrome：捕获 beforeinstallprompt，可调用浏览器原生安装弹窗（真正一键）
 *  - iOS Safari：系统不提供安装 API，只能引导用户「分享 → 添加到主屏幕」
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: InstallPromptEvent | null = null

window.addEventListener('beforeinstallprompt', (event) => {
  // 阻止浏览器默认的迷你快照提示，改由设置页按钮触发
  event.preventDefault()
  deferredPrompt = event as InstallPromptEvent
})

window.addEventListener('appinstalled', () => {
  deferredPrompt = null
})

/** 当前是否已从主屏幕（standalone）运行 */
export function isStandaloneApp() {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return standalone || window.matchMedia('(display-mode: standalone)').matches
}

/** 是否具备浏览器原生安装能力（主要用于 Android / Chrome） */
export function canPromptInstall() {
  return !!deferredPrompt
}

/** 触发浏览器原生安装弹窗；返回是否成功发起 */
export async function promptInstall(): Promise<boolean> {
  if (!deferredPrompt)
    return false
  const event = deferredPrompt
  deferredPrompt = null
  try {
    await event.prompt()
    return true
  } catch {
    return false
  }
}
