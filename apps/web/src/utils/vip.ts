/**
 * VIP 等级文案：1 级显示 VIP，2 级显示 SVIP，3 级起显示 SVIP + 续编数字（3 级为 SVIP2）
 * 0 或非法值返回空字符串，方便调用方按 falsy 判断是否展示
 */
export function formatVipLabel(level?: number | null): string {
  const lv = Math.floor(Number(level) || 0)
  if (lv <= 0)
    return ''
  if (lv === 1)
    return 'VIP'
  if (lv === 2)
    return 'SVIP'
  return `SVIP${lv - 1}`
}
