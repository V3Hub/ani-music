import { APP_CONFIG } from './config'

/**
 * 对外 id 编解码：数据库自增 id 一律不直接暴露，统一编码成「类型前缀 + base62 + 校验位」
 *  - 不可枚举：没有正确校验位的 id 一律视为非法
 *  - 不可伪造：校验位由 SECRET_KEY 派生，无法离线构造
 *  - 无状态：同一 id 每次编码结果一致，不需要额外建表或存映射
 */
export const ID_KIND = {
  user: 'u',
  playlist: 'p',
  song: 's',
  comment: 'c',
  wish: 'w',
  wishMessage: 'wm',
  notification: 'n',
  message: 'd',
  songTag: 't',
  errorLog: 'e',
  registration: 'r',
  vipRecord: 'v',
  userReport: 'ur',
} as const

export type IdKind = typeof ID_KIND[keyof typeof ID_KIND]

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const MASK64 = 0xFFFFFFFFFFFFFFFFn
const SIG_LEN = 7

function toBase62(value: number): string {
  if (!Number.isFinite(value) || value <= 0)
    return '0'
  let rest = Math.floor(value)
  let result = ''
  while (rest > 0) {
    result = ALPHABET[rest % 62] + result
    rest = Math.floor(rest / 62)
  }
  return result
}

function fromBase62(text: string): number {
  let value = 0
  for (const char of text) {
    const index = ALPHABET.indexOf(char)
    if (index < 0)
      return NaN
    value = value * 62 + index
    if (!Number.isSafeInteger(value))
      return NaN
  }
  return value
}

/**
 * 校验位：keyed FNV-1a + 末尾不可逆混淆
 * 取 41 位转 base62 补足 7 位，足够防止批量枚举与伪造，同时保持 id 简短
 */
function signature(kind: string, id: number): string {
  let hash = 0xCBF29CE484222325n
  const text = `${APP_CONFIG.secretKey}|${kind}|${id}`
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i) & 0xFF)
    hash = (hash * 0x100000001B3n) & MASK64
  }
  hash ^= hash >> 33n
  hash = (hash * 0xC4CEB9FE1A85EC53n) & MASK64
  hash ^= hash >> 33n
  return toBase62(Number(hash & 0x1FFFFFFFFFFFn)).padStart(SIG_LEN, '0').slice(-SIG_LEN)
}

/** 数字 id → 对外编码串；id 非法时返回空串 */
export function encodeId(kind: IdKind, id: unknown): string {
  const value = Number(id)
  if (!Number.isSafeInteger(value) || value <= 0)
    return ''
  return `${kind}_${toBase62(value)}_${signature(kind, value)}`
}

/** 对外编码串 → 数字 id；前缀或校验位不匹配时返回 0 */
export function decodeId(kind: IdKind, code: unknown): number {
  if (typeof code !== 'string')
    return 0
  const parts = code.split('_')
  if (parts.length !== 3 || parts[0] !== kind)
    return 0
  const id = fromBase62(parts[1])
  if (!Number.isSafeInteger(id) || id <= 0)
    return 0
  if (signature(kind, id) !== parts[2])
    return 0
  return id
}

/** 逗号分隔的编码 id 列表 → 数字 id 数组（非法项直接丢弃） */
export function decodeIdList(kind: IdKind, raw: unknown): number[] {
  return String(raw ?? '')
    .split(',')
    .map(item => decodeId(kind, item.trim()))
    .filter(id => id > 0)
}
