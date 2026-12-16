/**
 * 设备类型识别：用于后端按类型互斥登录（手机 / 平板 / 电脑 / 电视各限一台）。
 * 同一账号在不同类型设备上可同时在线；同类型后登录会踢掉前一台。
 */
export type DeviceType = 'phone' | 'tablet' | 'desktop' | 'tv'

/** 电视 / 智能电视盒的 UA 特征 */
const TV_UA = /\btv|smart-?tv|tizen|webos|netcast|googletv|android\s*tv|appletv|hbbtv|roku|aft[a-z]+|crkey|dtv/i

/** 平板的 UA 特征（iPadOS 13+ 会伪装成 Macintosh，用触点数兜底识别） */
function isTablet(ua: string): boolean {
  if (/ipad|tablet|playbook|silk|kindle/i.test(ua))
    return true
  // Android 平板：含 android 但不含 mobile
  if (/android/i.test(ua) && !/mobile/i.test(ua))
    return true
  // iPadOS 13+ 伪装成 Mac：有触摸屏且不是真正的桌面鼠标场景
  if (/macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
    return true
  return false
}

/** 手机的 UA 特征 */
function isPhone(ua: string): boolean {
  return /iphone|ipod|windows phone|blackberry|opera mini|harmonyos/i.test(ua)
    || (/android/i.test(ua) && /mobile/i.test(ua))
}

/**
 * 识别当前设备类型。识别失败兜底为 desktop。
 * 注意：UA 可被客户端伪造，后端仅用于「同类型互斥」的会话分组，不作为安全边界。
 */
export function getDeviceType(): DeviceType {
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : ''
  if (TV_UA.test(ua))
    return 'tv'
  if (isTablet(ua))
    return 'tablet'
  if (isPhone(ua))
    return 'phone'
  return 'desktop'
}
