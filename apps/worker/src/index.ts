import type { Env } from './config'
import { applyEnvOverrides, headers } from './config'
import { b2Delete, isValidObjectKey } from './b2'
import {
  findIpBan,
  formatBanUntil,
  getClientIp,
  getDeviceTypeHeader,
  getTokenSession,
  isAllowedReferer,
  isBanActive,
  isHumanRequest,
  isRateLimited,
  requestUserIds,
} from './auth'
import { recordApiRequest } from './admin-usage'
import { deleteUserCascade } from './db'
import { jsonResp } from './http'
import { isPublicPath, matchRoute } from './router'

/** user_ip 写入去重：同一 isolate 内，同一用户同一 IP 24 小时内只写一次 KV，避免每个请求都消耗 put 额度 */
const lastUserIpWrite = new Map<string, { ip: string, ts: number }>()
const USER_IP_WRITE_INTERVAL = 24 * 3600 * 1000

/** 设备类型请求头强制校验豁免：<img> 等浏览器原生资源请求无法自定义请求头 */
const DEVICE_TYPE_EXEMPT_PATHS = new Set(['/api/img/proxy', '/api/file'])

/**
 * 被封禁账号仍可访问的非公开接口白名单：
 * 登录 / 注册 / 注册进度 / 续期 / 自动登录等公开路径在 PUBLIC_PATHS 中已放行，
 * 这里额外放行「个人信息查询」与「注册付款截图上传」，其余业务接口一律拒绝。
 */
function isBannedAllowedPath(path: string, method: string) {
  if (path === '/api/user/profile' && method === 'GET') return true
  // 注册付款截图上传：handler 内会进一步限制被封账号仅可上传 payment 分类
  if (path === '/api/file/upload' && method === 'POST') return true
  return false
}

/**
 * 先做爬虫与来源校验、token 校验，再按 path + method 分发到各业务方法。
 * 独立出来便于最外层统一记录响应状态与耗时。
 */
async function dispatchRequest(request: Request, env: Env) {
    // 允许用环境变量覆盖敏感常量（未配置时使用内置默认值）
    applyEnvOverrides(env)
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers })
    }
    const path = new URL(request.url).pathname
    // 所有用户请求必须携带合法的设备类型请求头（图片代理 / 文件下载由 <img> 等原生请求加载，无法自定义请求头，豁免）
    if (!DEVICE_TYPE_EXEMPT_PATHS.has(path) && !getDeviceTypeHeader(request))
      return jsonResp({ code: 400, msg: '缺少或无效的设备类型请求头' }, 400)
    if (!isHumanRequest(request)) return jsonResp({ code: 403, msg: '禁止爬虫访问' }, 403)
    if (!isAllowedReferer(request)) return jsonResp({ code: 403, msg: '非法请求来源' }, 403)
    // 全局限流：同一 IP 每分钟超过上限直接拒绝，避免批量抓取与刷接口
    if (await isRateLimited(request, env)) {
      return jsonResp({ code: 429, msg: '请求过于频繁，请稍后再试' }, 429)
    }

    // IP 黑名单拦截：命中的 IP 在解封前无法使用任何接口（含登录）
    try {
      const ipBan = await findIpBan(env, getClientIp(request))
      if (ipBan) {
        return jsonResp({
          code: 403,
          msg: `该 IP 已被限制访问${ipBan.expire_time ? `（至 ${String(ipBan.expire_time).slice(0, 16)}）` : '（永久）'}`,
          data: { ip: ipBan.ip, reason: ipBan.reason || '' },
        }, 403)
      }
    } catch (e) {
      console.warn('[ip-blacklist] 检查失败', e)
    }

    const publicPath = isPublicPath(path)
    let userId = null
    try {
      // 除免 token 接口外，其余接口都必须携带有效 token，且用户仍然存在
      if (!publicPath) {
        const session = await getTokenSession(request, env)
        if (!session?.userId) return jsonResp({ code: 401, msg: '登录状态已失效，请重新登录' }, 401)
        // 被封禁账号：仅可访问登录、注册、个人信息，其余接口一律返回封禁 403（触发前端跳转封禁详情页）
        let bannedActive = session.status === 'banned' && isBanActive(session.banUntil)
        // 会话缓存可能仍标记为 banned，但管理员已解封：被禁会话实时核对一次，避免解封延迟
        if (bannedActive) {
          try {
            const live = await env.DB.prepare(
              `SELECT COALESCE(status, 'active') AS status, ban_reason, ban_until FROM users WHERE id = ?`,
            ).bind(session.userId).first<{ status: string | null, ban_reason: string | null, ban_until: string | null }>()
            if (live) {
              session.status = live.status || 'active'
              session.banReason = live.ban_reason || ''
              session.banUntil = live.ban_until || null
              bannedActive = session.status === 'banned' && isBanActive(session.banUntil)
            }
          } catch {}
        }
        if (bannedActive && !isBannedAllowedPath(path, request.method)) {
          return jsonResp({
            code: 403,
            msg: `账号已被封禁${formatBanUntil(session.banUntil)}`,
            data: { reason: session.banReason || '', banUntil: session.banUntil || '' },
          }, 403)
        }
        userId = session.userId
        // 写入当前请求上下文，业务方法用 getRequestUserId 直接读取
        requestUserIds.set(request, userId)

        // KV 记录用户最近访问 IP（key: user_ip:{userId}，TTL 30 天）
        // 写入去重：同一用户同一 IP 24 小时内只写一次，IP 变化时立即写，避免每个请求都 put
        try {
          const ip = getClientIp(request)
          if (ip && env.HOT_KV) {
            const key = String(userId)
            const now = Date.now()
            const last = lastUserIpWrite.get(key)
            if (!last || last.ip !== ip || now - last.ts > USER_IP_WRITE_INTERVAL) {
              if (lastUserIpWrite.size > 5000) lastUserIpWrite.clear()
              lastUserIpWrite.set(key, { ip, ts: now })
              env.HOT_KV.put(`user_ip:${key}`, ip, { expirationTtl: 2_592_000 }).catch(() => {})
            }
          }
        } catch {}
      }

      // 业务接口：查路由表统一分发
      const handler = matchRoute(path, request.method)
      if (handler) return await handler(request, env)

      return jsonResp({ code: 404, msg: '接口不存在' }, 404)
    } catch (e) {
      // 打印完整错误信息+堆栈，日志里就能看到真实原因
      console.error('【全局500异常】', e.message, '\n堆栈：', e.stack)
      return jsonResp({ code: 500, msg: '服务器内部错误' }, 500)
    }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const startedAt = Date.now()
    const path = new URL(request.url).pathname
    let response: Response
    try {
      response = await dispatchRequest(request, env)
    } catch (e: any) {
      console.error('【入口异常】', e?.message, e?.stack)
      response = jsonResp({ code: 500, msg: '服务器内部错误' }, 500)
    }
    // 未匹配路径合并统计，避免随机 404 路径产生无限表行与内存键
    const statPath = matchRoute(path, request.method) ? path : '/__not_found__'
    recordApiRequest(statPath, request.method, response.status, Date.now() - startedAt, env, ctx)
    return response
  },

  /** 定时任务：清理 30 天内无任何活动的非 VIP 用户（热度在推荐接口实时统计） */
  async scheduled(event: ScheduledEvent, env: Env) {
    const DB = env.DB
    try {
      // 清理 30 天内没有任何活动的非 VIP 用户（VIP 与有歌单/收藏等记录的用户保留）
      const { results } = await DB.prepare(
        `
      SELECT u.id FROM users u
      WHERE COALESCE(u.vip_level, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM user_song_state p
          WHERE p.user_id = u.id
            AND p.play_sort > 0
            AND p.last_play_time >= DATETIME(DATE('now'), '-30 day')
        )
        AND NOT EXISTS (
          SELECT 1 FROM song_comment c
          WHERE c.user_id = u.id
            AND c.create_time >= DATETIME(DATE('now', '-30 day'))
        )
        AND NOT EXISTS (
          SELECT 1 FROM wish w
          WHERE w.user_id = u.id
            AND w.create_time >= DATETIME(DATE('now', '-30 day'))
        )
        AND NOT EXISTS (
          SELECT 1 FROM wish_message m
          WHERE m.user_id = u.id
            AND m.create_time >= DATETIME(DATE('now', '-30 day'))
        )
        AND NOT EXISTS (SELECT 1 FROM user_song_state f WHERE f.user_id = u.id AND f.favorite = 1)
        AND NOT EXISTS (SELECT 1 FROM song_tag t WHERE t.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM user_playlist pl WHERE pl.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM user_playlist_sub s WHERE s.user_id = u.id)
      LIMIT 200
    `,
      ).all()
      // 逐个删除用户及其关联记录，避免留下孤儿数据
      for (const user of results || [])
        await deleteUserCascade(DB, user.id)
    } catch (err) {
      console.error('【定时任务异常】', err.message, err.stack)
    }

    // 数据保留策略：历史数据定期清理，避免 D1 无限增长
    const cleanups = [
      // 年度统计只保留 24 个月
      `DELETE FROM user_play_daily WHERE play_date < DATE('now', '+8 hours', '-24 months')`,
      // 接口聚合统计只保留 31 天
      `DELETE FROM api_request_stat WHERE day < DATE('now', '+8 hours', '-31 day')`,
      // 错误日志保留 30 天
      `DELETE FROM error_log WHERE create_time < DATETIME('now', '-30 day')`,
      // 通知：已读保留 30 天，未读保留 90 天
      `DELETE FROM user_notification
       WHERE (is_read = 1 AND create_time < DATETIME('now', '-30 day'))
          OR create_time < DATETIME('now', '-90 day')`,
      // 搜索词：只被搜过一次且 90 天没有再出现的长尾
      `DELETE FROM search_log WHERE count <= 1 AND last_time < DATETIME('now', '-90 day')`,
      // 收藏 / 播放合并表：既没收藏又不在最近播放里、且 90 天没动静的行清掉，
      // 否则每听一首新歌就会永久多一行
      `DELETE FROM user_song_state
       WHERE favorite = 0 AND play_sort = 0
         AND (last_play_time IS NULL OR last_play_time < DATETIME('now', '-90 day'))`,
    ]
    for (const sql of cleanups) {
      try {
        await DB.prepare(sql).run()
      } catch (err) {
        // 表未建或列未加时跳过，不影响其他清理
        console.warn('【定时清理跳过】', err.message)
      }
    }

    // 已审批的付款截图保留 90 天后删除 B2 对象并清空键，避免对象存储与 D1 双重增长
    try {
      const { results: oldShots } = await DB.prepare(
        `SELECT id, payment_screenshot FROM registration_request
         WHERE status <> 'pending' AND payment_screenshot IS NOT NULL
           AND create_time < DATETIME('now', '-90 day')
         LIMIT 500`,
      ).all()
      for (const row of (oldShots || [])) {
        const key = String(row.payment_screenshot || '')
        if (key && isValidObjectKey(key)) {
          const del = await b2Delete(env, key)
          if (!del.ok && del.status !== 404)
            console.warn('【定时清理】截图删除失败', key, del.status)
        }
        await DB.prepare('UPDATE registration_request SET payment_screenshot = NULL WHERE id = ?')
          .bind(row.id).run()
      }
    } catch (err) {
      console.warn('【定时清理截图跳过】', err.message)
    }
  },
}
