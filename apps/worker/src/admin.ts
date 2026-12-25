import { clearTokenUserCache, isBanActive, requireAdmin } from './auth'
import { b2Delete, isValidObjectKey, toFileUrl } from './b2'
import { APP_CONFIG } from './config'
import { deleteUserCascade } from './db'
import { jsonResp } from './http'
import { decodeId, encodeId, ID_KIND } from './id'
import { hashPassword } from './security'

/** 审批处理完成后删除 B2 中的付款截图对象（旧数据为 base64 时跳过） */
async function cleanupPaymentScreenshot(env, key) {
  if (!key || !isValidObjectKey(key))
    return
  const res = await b2Delete(env, key)
  if (!res.ok && res.status !== 404)
    console.warn('[b2] 截图删除失败', key, res.status)
}

export async function handleAdminListUsers(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)

  const url = new URL(request.url)
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize')) || 20))
  const keyword = String(url.searchParams.get('keyword') || '').trim()
  const statusParam = String(url.searchParams.get('status') || 'all').trim()

  // 禁止管理员本人出现在列表里，避免误操作自己
  const adminRow = await env.DB.prepare('SELECT is_admin FROM users WHERE id = ?').bind(adminId).first()
  if (!adminRow?.is_admin)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)

  const where = ['id != ?']
  const params = [adminId]
  if (keyword) {
    const like = `%${keyword}%`
    const conditions = ['username LIKE ?', 'nickname LIKE ?', 'phone LIKE ?', 'email LIKE ?']
    const args: Array<string | number> = [like, like, like, like]
    // 搜索词能解析成用户 id 时，额外按 id 精确匹配
    const idMatch = decodeId(ID_KIND.user, keyword)
    if (idMatch > 0) {
      conditions.push('id = ?')
      args.push(idMatch)
    }
    where.push(`(${conditions.join(' OR ')})`)
    params.push(...args)
  }
  if (statusParam === 'active' || statusParam === 'banned') {
    where.push(`COALESCE(status, 'active') = ?`)
    params.push(statusParam)
  }

  const whereSql = where.join(' AND ')
  const totalRow = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM users WHERE ${whereSql}`,
  ).bind(...params).first()
  const { results } = await env.DB.prepare(
    `SELECT id, username, nickname, avatar_url, is_admin, vip_level,
            COALESCE(status, 'active') AS status,
            ban_reason, ban_until, create_time
     FROM users WHERE ${whereSql}
     ORDER BY id DESC LIMIT ? OFFSET ?`,
  ).bind(...params, pageSize, (page - 1) * pageSize).all()

  // 批量从 KV 取最近访问 IP（key: user_ip:{id}，TTL 30 天，过期则空）
  const rows = results || []
  const ipMap = new Map()
  if (env.HOT_KV && rows.length) {
    try {
      const kv = env.HOT_KV
      await Promise.all(rows.map(async (r) => {
        const ip = await kv.get(`user_ip:${r.id}`)
        if (ip) ipMap.set(r.id, ip)
      }))
    } catch {}
  }

  const list = rows.map(row => ({
    id: encodeId(ID_KIND.user, row.id),
    username: row.username || '',
    nickname: row.nickname || '',
    avatar_url: toFileUrl(row.avatar_url),
    is_admin: !!row.is_admin,
    vip_level: Number(row.vip_level) || 0,
    status: row.status || 'active',
    ban_reason: row.ban_reason || '',
    ban_until: row.ban_until || '',
    create_time: row.create_time || '',
    last_login_ip: ipMap.get(row.id) || '',
  }))

  return jsonResp({
    code: 200,
    data: {
      list,
      total: Number(totalRow?.count) || 0,
      page,
      pageSize,
    },
  })
}

/** 管理员：封禁用户 POST /api/admin/user/ban { id, reason?, days? } —— days 为 0/缺省表示永久 */
export async function handleAdminBanUser(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.user, body.id)
  if (!id || id === Number(adminId))
    return jsonResp({ code: 400, msg: '参数错误' })
  const reason = String(body.reason || '').trim()
  const days = Math.max(0, Number(body.days) || 0)
  const banUntil = days > 0
    ? new Date(Date.now() + days * 86400000).toISOString().slice(0, 19).replace('T', ' ')
    : null

  const row = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first()
  if (!row)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)

  await env.DB.prepare(
    `UPDATE users SET status = 'banned', ban_reason = ?, ban_until = ? WHERE id = ?`,
  ).bind(reason, banUntil, id).run()
  clearTokenUserCache(id)
  return jsonResp({ code: 200, msg: days > 0 ? `已封禁 ${days} 天` : '已永久封禁' })
}

/** 管理员：解封用户 POST /api/admin/user/unban { id } */
export async function handleAdminUnbanUser(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.user, body.id)
  if (!id)
    return jsonResp({ code: 400, msg: '参数错误' })

  const row = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first()
  if (!row)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)

  await env.DB.prepare(
    `UPDATE users SET status = 'active', ban_reason = '', ban_until = NULL WHERE id = ?`,
  ).bind(id).run()
  clearTokenUserCache(id)
  return jsonResp({ code: 200, msg: '已解封' })
}

/** 管理员：IP 黑名单列表 GET /api/admin/ip-blacklist?keyword= */
export async function handleAdminListIpBlacklist(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const url = new URL(request.url)
  const keyword = String(url.searchParams.get('keyword') || '').trim()

  try {
    const whereSql = keyword ? 'WHERE ip LIKE ? OR reason LIKE ?' : ''
    const stmt = env.DB.prepare(
      `SELECT ip, reason, expire_time, create_time FROM ip_blacklist ${whereSql} ORDER BY id DESC LIMIT 200`,
    )
    const { results } = keyword
      ? await stmt.bind(`%${keyword}%`, `%${keyword}%`).all()
      : await stmt.all()
    const list = (results || []).map(row => ({
      ip: row.ip,
      reason: row.reason || '',
      expire_time: row.expire_time || '',
      create_time: row.create_time || '',
      expired: !!row.expire_time && !isBanActive(row.expire_time),
    }))
    return jsonResp({ code: 200, data: list })
  } catch {
    return jsonResp({ code: 500, msg: 'IP 黑名单表不存在，请先执行建表 SQL' })
  }
}

/** 管理员：拉黑 IP POST /api/admin/ip-blacklist/add { ip, reason?, days? } —— days 为 0/缺省表示永久 */
export async function handleAdminAddIpBlacklist(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const ip = String(body.ip || '').trim()
  if (!ip || ip.length > 64)
    return jsonResp({ code: 400, msg: '请输入合法的 IP' })
  const reason = String(body.reason || '').trim()
  const days = Math.max(0, Number(body.days) || 0)
  const expireTime = days > 0
    ? new Date(Date.now() + days * 86400000).toISOString().slice(0, 19).replace('T', ' ')
    : null

  try {
    await env.DB.prepare(
      `INSERT INTO ip_blacklist (ip, reason, expire_time, create_time)
       VALUES (?, ?, ?, DATETIME('now'))
       ON CONFLICT(ip) DO UPDATE SET reason = excluded.reason, expire_time = excluded.expire_time`,
    ).bind(ip, reason, expireTime).run()
    return jsonResp({ code: 200, msg: days > 0 ? `已拉黑 ${days} 天` : '已永久拉黑' })
  } catch {
    return jsonResp({ code: 500, msg: 'IP 黑名单表不存在，请先执行建表 SQL' })
  }
}

/** 管理员：移除 IP 黑名单 POST /api/admin/ip-blacklist/remove { ip } */
export async function handleAdminRemoveIpBlacklist(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const ip = String(body.ip || '').trim()
  if (!ip)
    return jsonResp({ code: 400, msg: '参数错误' })

  try {
    await env.DB.prepare('DELETE FROM ip_blacklist WHERE ip = ?').bind(ip).run()
    return jsonResp({ code: 200, msg: '已移除' })
  } catch {
    return jsonResp({ code: 500, msg: 'IP 黑名单表不存在，请先执行建表 SQL' })
  }
}

/** 管理员：重置密码 POST /api/admin/user/reset-password { id, password? } 默认 123456 */
export async function handleAdminResetPassword(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.user, body.id)
  if (!id)
    return jsonResp({ code: 400, msg: '参数错误' })

  const row = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first()
  if (!row)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)

  const raw = String(body.password || '123456')
  if (raw.length < 6 || raw.length > 64)
    return jsonResp({ code: 400, msg: '密码长度需 6-64 位' })
  const hashed = await hashPassword(raw)
  await env.DB.prepare('UPDATE users SET password = ? WHERE id = ?').bind(hashed, id).run()
  return jsonResp({ code: 200, msg: '密码已重置', data: { password: raw } })
}

/** 管理员：删除用户 POST /api/admin/user/delete { id } —— 复用 deleteUserCascade 级联 */
export async function handleAdminDeleteUser(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.user, body.id)
  if (!id || id === Number(adminId))
    return jsonResp({ code: 400, msg: '不能删除自己' })

  const row = await env.DB.prepare('SELECT id, vip_level FROM users WHERE id = ?').bind(id).first()
  if (!row)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)
  // VIP 用户不能删除只能禁用
  if (Number(row.vip_level) > 0)
    return jsonResp({ code: 400, msg: 'VIP 用户不能删除，只能禁用' })

  await deleteUserCascade(env.DB, id)
  return jsonResp({ code: 200, msg: '已删除' })
}

/** 管理员：登录会话 / 设备列表 GET /api/admin/user/sessions?page=&pageSize=&keyword= */
export async function handleAdminListSessions(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)

  const url = new URL(request.url)
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize')) || 20))
  const keyword = String(url.searchParams.get('keyword') || '').trim()

  const where = []
  const params = []
  if (keyword) {
    const like = `%${keyword}%`
    where.push('(u.username LIKE ? OR u.nickname LIKE ? OR s.device_model LIKE ? OR s.os LIKE ? OR s.browser LIKE ?)')
    params.push(like, like, like, like, like)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const totalRow = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM user_sessions s JOIN users u ON u.id = s.user_id ${whereSql}`,
  ).bind(...params).first()
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.user_id, s.device_type, s.device_model, s.os, s.browser,
            s.token_expires_at, s.refresh_expires_at, s.created_at,
            u.username, u.nickname, u.vip_level
     FROM user_sessions s JOIN users u ON u.id = s.user_id
     ${whereSql}
     ORDER BY s.id DESC LIMIT ? OFFSET ?`,
  ).bind(...params, pageSize, (page - 1) * pageSize).all()

  const list = (results || []).map(row => ({
    id: Number(row.id),
    userId: encodeId(ID_KIND.user, row.user_id),
    username: row.username || '',
    nickname: row.nickname || '',
    vipLevel: Number(row.vip_level) || 0,
    deviceType: row.device_type || '',
    deviceModel: row.device_model || '',
    os: row.os || '',
    browser: row.browser || '',
    tokenExpiresAt: row.token_expires_at || '',
    refreshExpiresAt: row.refresh_expires_at || '',
    loginTime: row.created_at || '',
  }))

  return jsonResp({
    code: 200,
    data: { list, total: Number(totalRow?.count) || 0, page, pageSize },
  })
}

/** 管理员：注册申请列表 GET /api/admin/registrations?status=pending|approved|rejected|all */
export async function handleAdminListRegistrations(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const url = new URL(request.url)
  const statusParam = String(url.searchParams.get('status') || 'pending')
  const keyword = String(url.searchParams.get('keyword') || '').trim()
  const from = String(url.searchParams.get('from') || '').trim()
  const to = String(url.searchParams.get('to') || '').trim()

  const conditions = []
  const binds = []
  if (statusParam !== 'all') {
    conditions.push(`status = ?`)
    binds.push(statusParam.replace(/[^a-z]/g, ''))
  }
  if (keyword) {
    const like = `%${keyword}%`
    conditions.push(`(username LIKE ? OR nickname LIKE ? OR phone LIKE ? OR email LIKE ?)`)
    binds.push(like, like, like, like)
  }
  if (from) {
    conditions.push(`create_time >= ?`)
    binds.push(from)
  }
  if (to) {
    // 结束时间取当天 23:59:59 避免漏掉最后一天
    const toEnd = to.length === 10 ? `${to} 23:59:59` : to
    conditions.push(`create_time <= ?`)
    binds.push(toEnd)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const { results } = await env.DB.prepare(
    `SELECT id, user_id, username, nickname, phone, email, payment_screenshot, status,
            reject_reason, create_time, review_time
     FROM registration_request ${where} ORDER BY id DESC LIMIT 200`,
  ).bind(...binds).all()
  return jsonResp({
    code: 200,
    data: (results || []).map(row => ({
      ...row,
      id: encodeId(ID_KIND.registration, row.id),
      user_id: encodeId(ID_KIND.user, row.user_id),
      // 新数据为 B2 对象键，转成经 Worker 中转的代理地址；旧 base64 数据原样返回
      payment_screenshot: row.payment_screenshot
        ? (isValidObjectKey(row.payment_screenshot)
            ? `/api/file?key=${encodeURIComponent(row.payment_screenshot)}`
            : row.payment_screenshot)
        : null
    })),
  })
}

/**
 * 管理员：审批 POST /api/admin/registration/review
 * body: { id, action: 'approve' | 'reject', rejectReason? }
 * 通过时直接更新提交者的 users 记录（vip_level = 1），账号即刻生效
 */
export async function handleAdminReviewRegistration(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.registration, body.id)
  const action = String(body.action || '')
  const rejectReason = String(body.rejectReason || '').trim()
  if (!id || !['approve', 'reject'].includes(action)) {
    return jsonResp({ code: 400, msg: '参数不完整' })
  }
  const DB = env.DB
  const req = await DB.prepare(`SELECT * FROM registration_request WHERE id = ?`).bind(id).first()
  if (!req?.id)
    return jsonResp({ code: 404, msg: '申请不存在' })
  if (req.status !== 'pending')
    return jsonResp({ code: 400, msg: '该申请已处理，请刷新列表' })

  if (action === 'reject') {
    await DB.prepare(
      `UPDATE registration_request
       SET status = 'rejected', reject_reason = ?, review_time = DATETIME('now'),
           payment_screenshot = NULL
       WHERE id = ?`,
    ).bind(rejectReason || '未通过审核', id).run()
    // 删除 B2 中的付款截图对象，避免占用存储
    await cleanupPaymentScreenshot(env, req.payment_screenshot)
    return jsonResp({ code: 200, msg: '已拒绝该申请' })
  }

  // 通过：直接更新提交申请的那个用户（同 userToken 无需重新登录）
  // user_id 为必填，申请未绑定用户时不允许通过
  const targetUserId = Number(req.user_id) || 0
  if (!targetUserId)
    return jsonResp({ code: 400, msg: '该申请未绑定用户，无法通过' })

  // 用户名 / 手机号 / 邮箱都按「非空即唯一」处理，冲突时给出明确提示
  const dup = await DB.prepare(
    'SELECT id FROM users WHERE id != ? AND username = ? LIMIT 1',
  ).bind(targetUserId, req.username).first()
  if (dup)
    return jsonResp({ code: 400, msg: '用户名已被占用，请拒绝该申请' })
  if (req.phone) {
    const dupPhone = await DB.prepare(
      `SELECT id FROM users WHERE id != ? AND phone IS NOT NULL AND phone != '' AND phone = ? LIMIT 1`,
    ).bind(targetUserId, req.phone).first()
    if (dupPhone)
      return jsonResp({ code: 400, msg: '该手机号已被其他账号使用，请设置 phone 为空后重试' })
  }
  if (req.email) {
    const dupEmail = await DB.prepare(
      `SELECT id FROM users WHERE id != ? AND email IS NOT NULL AND email != '' AND email = ? LIMIT 1`,
    ).bind(targetUserId, req.email).first()
    if (dupEmail)
      return jsonResp({ code: 400, msg: '该邮箱已被其他账号使用，请设置 email 为空后重试' })
  }

  const exist = await DB.prepare('SELECT id, vip_level FROM users WHERE id = ?').bind(targetUserId).first()
  if (!exist?.id)
    return jsonResp({ code: 400, msg: '申请对应的用户不存在' })
  const fromLevel = Number(exist.vip_level) || 0

  // 注册成功即为永久 VIP（vip_level = 1）
  await DB.prepare(
    `UPDATE users
     SET username = ?, nickname = ?, password = ?, phone = ?, email = ?, vip_level = 1
     WHERE id = ?`,
  ).bind(req.username, req.nickname, req.password, req.phone || null, req.email || null, targetUserId).run()
  await DB.prepare(
    `INSERT INTO vip_record (user_id, from_level, to_level, change_type, remark, operator_id, create_time)
     VALUES (?, ?, 1, 'register', '注册审批通过，开通永久 VIP', ?, DATETIME('now'))`,
  ).bind(targetUserId, fromLevel, adminId).run()
  await DB.prepare(
    `UPDATE registration_request
     SET status = 'approved', review_time = DATETIME('now'), payment_screenshot = NULL WHERE id = ?`,
  ).bind(id).run()
  // 删除 B2 中的付款截图对象，避免占用存储
  await cleanupPaymentScreenshot(env, req.payment_screenshot)
  return jsonResp({ code: 200, msg: '已通过，账号已生效（永久 VIP）' })
}

/**
 * 管理员：调整用户 VIP 等级 POST /api/admin/user/vip-level
 * body: { username, level, remark? }，level 1-9；变更写入 vip_record
 */
export async function handleAdminSetVipLevel(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const username = String(body.username || '').trim()
  const level = Number(body.level)
  const remark = String(body.remark || '').trim()
  if (!username || !Number.isInteger(level) || level < 1 || level > 9) {
    return jsonResp({ code: 400, msg: '参数错误：level 需为 1-9 的整数' })
  }
  const DB = env.DB
  const user = await DB.prepare('SELECT id, vip_level FROM users WHERE username = ?').bind(username).first()
  if (!user?.id)
    return jsonResp({ code: 404, msg: '用户不存在' })
  const fromLevel = Number(user.vip_level) || 0
  if (fromLevel === level)
    return jsonResp({ code: 400, msg: '该用户已是此等级' })
  await DB.prepare('UPDATE users SET vip_level = ? WHERE id = ?').bind(level, user.id).run()
  await DB.prepare(
    `INSERT INTO vip_record (user_id, from_level, to_level, change_type, remark, operator_id, create_time)
     VALUES (?, ?, ?, 'admin', ?, ?, DATETIME('now'))`,
  ).bind(user.id, fromLevel, level, remark || `管理员调整等级 VIP${fromLevel} → VIP${level}`, adminId).run()
  return jsonResp({ code: 200, msg: `已调整为 VIP${level}`, data: { userId: encodeId(ID_KIND.user, user.id), vipLevel: level } })
}

/** 管理员：用户 VIP 变更记录 GET /api/admin/user/vip-records?username=xxx */
export async function handleAdminVipRecords(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const url = new URL(request.url)
  const username = String(url.searchParams.get('username') || '').trim()
  if (!username)
    return jsonResp({ code: 400, msg: '请输入用户名' })
  const user = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first()
  if (!user?.id)
    return jsonResp({ code: 404, msg: '用户不存在' })
  const { results } = await env.DB.prepare(
    `SELECT id, from_level, to_level, change_type, remark, create_time
     FROM vip_record WHERE user_id = ? ORDER BY id DESC LIMIT 50`,
  ).bind(user.id).all()
  return jsonResp({ code: 200, data: (results || []).map(row => ({ ...row, id: encodeId(ID_KIND.vipRecord, row.id) })) })
}

/**
 * 用户端：上报接口错误 POST /api/error-log/report
 * body: { url, method, httpStatus, bizCode?, message?, detail? }
 * 前端已过滤断网 / 超时等用户自身网络问题，这里只负责落库
 */
