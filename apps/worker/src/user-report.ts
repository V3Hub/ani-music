import { requireActiveUser, requireAdmin } from './auth'
import { jsonResp } from './http'
import { decodeId, encodeId, ID_KIND } from './id'

/** 举报补充说明最大长度 */
export const REPORT_DETAIL_MAX = 200
/** 同一举报人对同一用户 24 小时内只能举报一次 */
const REPORT_DEDUP_HOURS = '-1 day'

/** 举报用户 POST /api/user/report { userId, reason, detail? } */
export async function handleReportUser(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  if (!userId)
    return jsonResp({ code: 401, msg: '请先登录' }, 401)

  const body = await request.json().catch(() => ({}))
  const targetId = decodeId(ID_KIND.user, body.userId)
  const reason = String(body.reason || '').trim().slice(0, 50)
  const detail = String(body.detail || '').trim().slice(0, REPORT_DETAIL_MAX)
  if (!targetId || !reason)
    return jsonResp({ code: 400, msg: '请选择举报原因' })
  if (String(targetId) === String(userId))
    return jsonResp({ code: 400, msg: '不能举报自己' })

  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first()
  if (!target?.id)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)

  // 防刷：同一举报人对同一用户 24 小时内只受理一次
  const dup = await env.DB.prepare(
    `SELECT id FROM user_report
     WHERE reporter_id = ? AND target_user_id = ? AND create_time >= DATETIME('now', ?)
     LIMIT 1`,
  ).bind(String(userId), String(targetId), REPORT_DEDUP_HOURS).first()
  if (dup?.id)
    return jsonResp({ code: 200, msg: '已收到你的举报，请勿重复提交' })

  await env.DB.prepare(
    `INSERT INTO user_report (reporter_id, target_user_id, reason, detail, status, create_time)
     VALUES (?, ?, ?, ?, 'pending', DATETIME('now'))`,
  ).bind(String(userId), String(targetId), reason, detail).run()
  return jsonResp({ code: 200, msg: '举报已提交' })
}

/**
 * 管理员：举报列表 GET /api/admin/user-reports
 * 查询参数：status=pending|resolved|all、page、pageSize
 */
export async function handleAdminListUserReports(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)

  const url = new URL(request.url)
  const statusParam = String(url.searchParams.get('status') || 'all')
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1)
  const pageSize = Math.min(50, Math.max(10, Number.parseInt(url.searchParams.get('pageSize') || '20', 10) || 20))

  const where = statusParam === 'pending' || statusParam === 'resolved' ? 'WHERE r.status = ?' : ''
  const whereBinds = where ? [statusParam] : []

  const totalRow = await env.DB.prepare(
    `SELECT COUNT(*) AS total FROM user_report r ${where}`,
  ).bind(...whereBinds).first()

  const { results } = await env.DB.prepare(
    `SELECT r.id, r.reporter_id, r.target_user_id, r.reason, r.detail, r.status,
            r.create_time, r.handle_time,
            ru.nickname AS reporter_nickname, ru.username AS reporter_username,
            tu.nickname AS target_nickname, tu.username AS target_username
     FROM user_report r
     LEFT JOIN users ru ON ru.id = CAST(r.reporter_id AS INTEGER)
     LEFT JOIN users tu ON tu.id = CAST(r.target_user_id AS INTEGER)
     ${where}
     ORDER BY r.id DESC
     LIMIT ? OFFSET ?`,
  ).bind(...whereBinds, pageSize, (page - 1) * pageSize).all()

  return jsonResp({
    code: 200,
    data: {
      list: (results || []).map(row => ({
        id: encodeId(ID_KIND.userReport, row.id),
        reporterId: encodeId(ID_KIND.user, row.reporter_id),
        reporterName: row.reporter_nickname || row.reporter_username || `用户 ${row.reporter_id}`,
        targetId: encodeId(ID_KIND.user, row.target_user_id),
        targetName: row.target_nickname || row.target_username || `用户 ${row.target_user_id}`,
        reason: row.reason,
        detail: row.detail || '',
        status: row.status,
        createTime: row.create_time,
        handleTime: row.handle_time || '',
      })),
      total: Number(totalRow?.total) || 0,
      page,
      pageSize,
    },
  })
}

/** 管理员：标记处理状态 POST /api/admin/user-report/status { id, status } */
export async function handleAdminUpdateUserReport(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.userReport, body.id)
  const status = String(body.status || '')
  if (!id || !['pending', 'resolved'].includes(status))
    return jsonResp({ code: 400, msg: '参数不完整' })
  await env.DB.prepare(
    `UPDATE user_report SET status = ?, handle_time = DATETIME('now') WHERE id = ?`,
  ).bind(status, id).run()
  return jsonResp({ code: 200, msg: status === 'resolved' ? '已标记为已处理' : '已标记为待处理' })
}

/** 管理员：删除举报 POST /api/admin/user-report/delete { id } */
export async function handleAdminDeleteUserReport(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const body = await request.json().catch(() => ({}))
  const id = decodeId(ID_KIND.userReport, body.id)
  if (!id)
    return jsonResp({ code: 400, msg: '缺少举报 id' })
  await env.DB.prepare('DELETE FROM user_report WHERE id = ?').bind(id).run()
  return jsonResp({ code: 200, msg: '已删除' })
}
