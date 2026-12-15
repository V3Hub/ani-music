/**
 * 密码与 token 的摘要工具
 *
 * - 密码：PBKDF2-SHA256（10 万次迭代 + 随机盐），格式 `pbkdf2$迭代数$盐$摘要`。
 *   历史数据是单轮 SHA-256(密码 + SECRET_KEY)，仍可校验，登录成功后自动升级。
 * - token：库里只存 `sha256$摘要`，即使数据库泄漏也无法直接冒用会话；
 *   历史明文 token 仍兼容（查询时同时匹配两种形式）。
 */

const PBKDF2_ITERATIONS = 100_000
const PBKDF2_PREFIX = 'pbkdf2$'
const TOKEN_PREFIX = 'sha256$'

/** SHA-256 十六进制摘要 */
export async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return toHex(buf)
}

function toHex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 16 字节随机盐，base64url 便于直接存库 */
function randomSalt() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** PBKDF2 派生 256 位摘要 */
async function derive(password: string, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations, hash: 'SHA-256' },
    key,
    256,
  )
}

/** 生成密码哈希（新数据一律用这个） */
export async function hashPassword(password: string) {
  const salt = randomSalt()
  const bits = await derive(password, salt, PBKDF2_ITERATIONS)
  return `${PBKDF2_PREFIX}${PBKDF2_ITERATIONS}$${salt}$${toHex(bits)}`
}

/** 是否为历史单轮 SHA-256 哈希：登录成功后可静默升级 */
export function isLegacyPasswordHash(stored: string) {
  return Boolean(stored) && !stored.startsWith(PBKDF2_PREFIX)
}

/** 校验密码：新格式走 PBKDF2，历史格式回退到 SHA-256(密码 + SECRET_KEY) */
export async function verifyPassword(password: string, stored: string, secret: string) {
  if (!stored) return false
  if (stored.startsWith(PBKDF2_PREFIX)) {
    const [, iterations, salt, expected] = stored.split('$')
    if (!salt || !expected) return false
    const bits = await derive(password, salt, Number(iterations) || PBKDF2_ITERATIONS)
    return toHex(bits) === expected
  }
  return (await sha256Hex(password + secret)) === stored
}

/** token 落库摘要 */
export async function hashToken(token: string) {
  return `${TOKEN_PREFIX}${await sha256Hex(token)}`
}
