import { requireActiveUser } from './auth'
import { jsonResp } from './http'
import { decodeId, ID_KIND } from './id'

/**
 * 用户黑名单：拉黑后对方无法给我留言、评论回复、心愿留言
 * 规则：不能拉黑 VIP 用户，除非自己也是 VIP（vip_level > 0）
 */

/** blockerId 是否拉黑了 targetId */
export async function hasBlocked(DB, blockerId, targetId) {
  if (!blockerId || !targetId)
    return false
  const row = await DB.prepare(
    'SELECT 1 AS hit FROM user_blacklist WHERE user_id = ? AND blocked_user_id = ? LIMIT 1',
  ).bind(String(blockerId), String(targetId)).first()
  return !!row?.hit
}

/** 拉黑用户 POST /api/user/block { userId } */
export async function handleBlockUser(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  if (!userId)
    return jsonResp({ code: 401, msg: '请先登录' }, 401)

  const body = await request.json().catch(() => ({}))
  const targetId = decodeId(ID_KIND.user, body.userId)
  if (!targetId)
    return jsonResp({ code: 400, msg: '参数错误' })
  if (String(targetId) === String(userId))
    return jsonResp({ code: 400, msg: '不能拉黑自己' })

  const [target, me] = await Promise.all([
    env.DB.prepare('SELECT id, vip_level FROM users WHERE id = ?').bind(targetId).first(),
    env.DB.prepare('SELECT vip_level FROM users WHERE id = ?').bind(userId).first(),
  ])
  if (!target?.id)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)

  // VIP 保护：非 VIP 不能拉黑 VIP
  const myVip = Number(me?.vip_level) || 0
  const targetVip = Number(target.vip_level) || 0
  if (targetVip > 0 && myVip <= 0)
    return jsonResp({ code: 403, msg: '对方是 VIP 用户，仅 VIP 用户可拉黑' }, 403)

  await env.DB.prepare(
    'INSERT OR IGNORE INTO user_blacklist (user_id, blocked_user_id) VALUES (?, ?)',
  ).bind(String(userId), String(targetId)).run()
  return jsonResp({ code: 200, msg: '已拉黑' })
}

/** 解除拉黑 POST /api/user/unblock { userId } */
export async function handleUnblockUser(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  if (!userId)
    return jsonResp({ code: 401, msg: '请先登录' }, 401)

  const body = await request.json().catch(() => ({}))
  const targetId = decodeId(ID_KIND.user, body.userId)
  if (!targetId)
    return jsonResp({ code: 400, msg: '参数错误' })

  await env.DB.prepare(
    'DELETE FROM user_blacklist WHERE user_id = ? AND blocked_user_id = ?',
  ).bind(String(userId), String(targetId)).run()
  return jsonResp({ code: 200, msg: '已解除拉黑' })
}
