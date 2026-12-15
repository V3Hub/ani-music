import { requireAdmin } from './auth'
import { jsonResp } from './http'
import { encodeId, ID_KIND } from './id'

// 统计按北京自然日（UTC+8）：以下为北京日界对应的 UTC 文本，直接拼入 SQL（内部常量，安全）
const T0 = `DATETIME(DATE('now','+8 hours'),'-8 hours')` // 今天 0 点
const T1 = `DATETIME(DATE('now','+8 hours','+1 day'),'-8 hours')` // 明天 0 点
const Y0 = `DATETIME(DATE('now','+8 hours','-1 day'),'-8 hours')` // 昨天 0 点
const D7 = `DATETIME(DATE('now','+8 hours','-6 days'),'-8 hours')` // 近 7 天起（含今天）
const D14 = `DATETIME(DATE('now','+8 hours','-13 days'),'-8 hours')` // 近 14 天起
const D30 = `DATETIME(DATE('now','+8 hours','-29 days'),'-8 hours')` // 近 30 天起

/** 某表今日 / 昨日新增条数（table / timeCol 为内部常量） */
async function countTodayYesterday(DB, table: string, timeCol = 'create_time', extra = '') {
  const row = await DB.prepare(
    `SELECT COALESCE(SUM(${timeCol} >= ${T0} AND ${timeCol} < ${T1}), 0) AS today,
            COALESCE(SUM(${timeCol} >= ${Y0} AND ${timeCol} < ${T0}), 0) AS yesterday
     FROM ${table} WHERE ${timeCol} >= ${Y0} AND ${timeCol} < ${T1}${extra}`,
  ).first()
  return { today: Number(row?.today) || 0, yesterday: Number(row?.yesterday) || 0 }
}

/** 近 n 天的北京日期数组（YYYY-MM-DD，升序），用于补齐趋势零值天 */
function beijingDayList(n: number): string[] {
  const days: string[] = []
  const now = Date.now() + 8 * 3600 * 1000
  for (let i = n - 1; i >= 0; i--) {
    days.push(new Date(now - i * 86400000).toISOString().slice(0, 10))
  }
  return days
}

/**
 * 管理员：用户分析统计 GET /api/admin/stats
 * 注意：user_song_state 是「每用户每首歌一条记录」，不是播放流水，
 * 因此播放指标只提供「听歌人数 / 播放记录数（用户×歌曲）」，不代表真实播放次数。
 */
export async function handleAdminStats(request, env) {
  const adminId = await requireAdmin(request, env)
  if (!adminId)
    return jsonResp({ code: 403, msg: '无管理员权限' }, 403)
  const DB = env.DB

  const [
    newUsers, favorites, comments, wishes,
    play, overview, pending,
    userTrend, playTrend, topSongs, topUsers,
  ] = await Promise.all([
    countTodayYesterday(DB, 'users'),
    countTodayYesterday(DB, 'user_song_state', 'favorite_time', ' AND favorite = 1'),
    countTodayYesterday(DB, 'song_comment'),
    countTodayYesterday(DB, 'wish'),
    // 播放：一条 SQL 同时取今日/昨日的听歌人数与播放记录数
    DB.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN last_play_time >= ${T0} AND last_play_time < ${T1} THEN user_id END) AS listenersToday,
              COUNT(DISTINCT CASE WHEN last_play_time >= ${Y0} AND last_play_time < ${T0} THEN user_id END) AS listenersYesterday,
              COALESCE(SUM(last_play_time >= ${T0} AND last_play_time < ${T1}), 0) AS recordsToday,
              COALESCE(SUM(last_play_time >= ${Y0} AND last_play_time < ${T0}), 0) AS recordsYesterday
       FROM user_song_state
       WHERE play_sort > 0 AND last_play_time >= ${Y0} AND last_play_time < ${T1}`,
    ).first(),
    // 用户总览：总数 / VIP / 有效封禁 / 近 7、30 天登录活跃
    DB.prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(COALESCE(vip_level, 0) > 0), 0) AS vip,
              COALESCE(SUM(status = 'banned' AND (ban_until IS NULL OR ban_until = '' OR ban_until > DATETIME('now'))), 0) AS banned,
              COALESCE(SUM(last_login_time >= ${D7}), 0) AS active7,
              COALESCE(SUM(last_login_time >= ${D30}), 0) AS active30
       FROM users`,
    ).first(),
    DB.prepare(`SELECT COUNT(*) AS count FROM registration_request WHERE status = 'pending'`).first(),
    // 近 14 天趋势：新增用户
    DB.prepare(
      `SELECT DATE(create_time,'+8 hours') AS day, COUNT(*) AS count
       FROM users WHERE create_time >= ${D14} AND create_time < ${T1} GROUP BY day`,
    ).all(),
    // 近 14 天趋势：听歌人数 / 播放记录
    DB.prepare(
      `SELECT DATE(last_play_time,'+8 hours') AS day,
              COUNT(DISTINCT user_id) AS listeners, COUNT(*) AS records
       FROM user_song_state
       WHERE play_sort > 0 AND last_play_time >= ${D14} AND last_play_time < ${T1} GROUP BY day`,
    ).all(),
    // 近 7 天热门歌曲 TOP10（按听歌人数）
    DB.prepare(
      `SELECT r.song_id AS id, COALESCE(s.title, '歌曲已删除') AS title, COALESCE(s.artist, '') AS artist,
              COUNT(DISTINCT r.user_id) AS listeners
       FROM user_song_state r LEFT JOIN songs s ON s.id = r.song_id
       WHERE r.play_sort > 0 AND r.last_play_time >= ${D7} AND r.last_play_time < ${T1}
       GROUP BY r.song_id, s.title, s.artist
       ORDER BY listeners DESC, r.song_id DESC LIMIT 10`,
    ).all(),
    // 近 7 天活跃用户 TOP10（按听歌首数）
    DB.prepare(
      `SELECT r.user_id AS id,
              CASE
                WHEN u.id IS NULL THEN '已注销用户'
                WHEN NULLIF(u.nickname, '') IS NOT NULL THEN u.nickname
                WHEN NULLIF(u.username, '') IS NOT NULL THEN u.username
                ELSE '游客'
              END AS nickname,
              COUNT(*) AS songCount, MAX(r.last_play_time) AS lastActive
       FROM user_song_state r LEFT JOIN users u ON u.id = r.user_id
       WHERE r.play_sort > 0 AND r.last_play_time >= ${D7} AND r.last_play_time < ${T1}
       GROUP BY r.user_id, u.nickname, u.username
       ORDER BY songCount DESC, lastActive DESC LIMIT 10`,
    ).all(),
  ])

  const listenersToday = Number(play?.listenersToday) || 0
  const recordsToday = Number(play?.recordsToday) || 0
  const total = Number(overview?.total) || 0
  const active30 = Number(overview?.active30) || 0

  // 趋势补零：以北京日期为 key，把查询结果映射到连续 14 天
  const days = beijingDayList(14)
  const userTrendMap = new Map((userTrend?.results || []).map(r => [r.day, Number(r.count) || 0]))
  const playTrendMap = new Map<string, any>((playTrend?.results || []).map(r => [r.day, r]))

  return jsonResp({
    code: 200,
    data: {
      today: {
        newUsers,
        favorites,
        comments,
        wishes,
        listeners: { today: listenersToday, yesterday: Number(play?.listenersYesterday) || 0 },
        playRecords: { today: recordsToday, yesterday: Number(play?.recordsYesterday) || 0 },
        avgSongsPerListener: listenersToday ? Math.round(recordsToday / listenersToday * 10) / 10 : 0,
      },
      users: {
        total,
        vip: Number(overview?.vip) || 0,
        banned: Number(overview?.banned) || 0,
        pending: Number(pending?.count) || 0,
        active7: Number(overview?.active7) || 0,
        active30,
        activeRate30: total ? Math.round(active30 / total * 100) : 0,
      },
      trends: {
        days,
        newUsers: days.map(d => userTrendMap.get(d) || 0),
        listeners: days.map(d => Number(playTrendMap.get(d)?.listeners) || 0),
        playRecords: days.map(d => Number(playTrendMap.get(d)?.records) || 0),
      },
      topSongs: (topSongs?.results || []).map(r => ({
        id: encodeId(ID_KIND.song, r.id),
        title: r.title,
        artist: r.artist,
        listeners: Number(r.listeners) || 0,
      })),
      topUsers: (topUsers?.results || []).map(r => ({
        id: encodeId(ID_KIND.user, r.id),
        nickname: r.nickname,
        songCount: Number(r.songCount) || 0,
        lastActive: r.lastActive || '',
      })),
    },
  })
}
