import { encodeId, ID_KIND } from './id'
import { clearNotifications } from './notify'
import { nearestThemeColor } from './theme-palette'

/**
 * 统一封面地址协议：http:// 与协议相对 // 一律升级为 https://。
 * 生产页面是 HTTPS，http 封面会被浏览器当作混合内容拦截或升级失败，导致封面不显示。
 */
export function normalizeCoverUrl(raw: unknown): string {
  let url = String(raw ?? '').trim()
  if (!url) return ''
  if (url.startsWith('//')) url = `https:${url}`
  else if (/^http:\/\//i.test(url)) url = `https://${url.slice(7)}`
  return url
}

/** 歌曲行映射选项 */
export interface MapSongRowOptions {
  /** 附带收藏状态与收藏数 */
  withFavorite?: boolean
  /** 播放源已禁用：前端置灰显示，播放时自动跳过 */
  unavailable?: boolean
}

export function mapSongRow(item: any, options: MapSongRowOptions = {}) {
  const song: any = {
    id: encodeId(ID_KIND.song, item.id),
    singer: item.artist || '',
    title: item.title || '',
    pic: normalizeCoverUrl(item.cover_url),
    duration: item.duration || 0,
    album: item.album || '',
    publishTime: item.publish_time || '',
  }
  if (options.withFavorite) {
    song.favorite = Boolean(item.favorite)
    song.favoriteCount = Number(item.favorite_count) || 0
  }
  // 客户端上报过主题色时才带上，避免列表里出现空字段；历史原始色统一收敛到调色板
  if (item.theme_color) song.themeColor = nearestThemeColor(item.theme_color)
  if (options.unavailable) song.unavailable = true
  return song
}

/**
 * 曲风归一化：统一小写、拆分多值、去重后逗号拼接。
 * 上游曲风写法不统一（Pop/Rock、pop, rock…），归一后榜单与画像统计口径一致。
 */
export function normalizeGenre(raw: unknown) {
  const text = String(raw ?? '').trim()
  if (!text)
    return null
  const parts = text
    .split(/[,/|;、，]+/)
    .map(item => item.trim().toLowerCase())
    .filter(Boolean)
  return parts.length ? [...new Set(parts)].join(',') : null
}

/** VIP 等级缓存：isolate 内存 60 秒，避免收藏 / 历史每次写入都查一次 users */
const vipLevelCache = new Map<number, { level: number, expireAt: number }>()
const VIP_LEVEL_CACHE_TTL = 60 * 1000

/** 读取用户 VIP 等级：用于容量与推荐条数分层，查不到按普通用户处理 */
export async function getUserVipLevel(DB, userId) {
  const id = Number(userId)
  if (!id) return 0
  const cached = vipLevelCache.get(id)
  if (cached && cached.expireAt > Date.now()) return cached.level
  const row = await DB.prepare('SELECT vip_level FROM users WHERE id = ?').bind(id).first()
  const level = Number(row?.vip_level) || 0
  vipLevelCache.set(id, { level, expireAt: Date.now() + VIP_LEVEL_CACHE_TTL })
  return level
}

/**
 * 删除用户及其全部关联记录
 * 评论、心愿等表的 user_id 以文本存储，比较时同时匹配数字与字符串
 * @param {object} DB D1 数据库实例
 * @param {number} userId 用户 id
 */
export async function deleteUserCascade(DB, userId) {
  const id = Number(userId) || 0
  const text = String(userId)
  // VIP 用户不能删除只能禁用：任何删除入口（管理员 / 定时清理）都先校验等级再动手
  const target = await DB.prepare('SELECT vip_level FROM users WHERE id = ?').bind(id).first()
  if (!target || Number(target.vip_level) > 0)
    return
  // 先清掉该用户收到 / 发出的站内通知
  await clearNotifications(DB, {
    sql: 'DELETE FROM user_notification WHERE user_id IN (?, ?) OR sender_id IN (?, ?)',
    params: [id, text, id, text],
  })
  await DB.batch([
    // 收藏 / 最近播放（合并表），分享
    DB.prepare('DELETE FROM user_song_state WHERE user_id = ?').bind(id),
    DB.prepare('DELETE FROM share_user WHERE user_id = ?').bind(id),
    // 歌曲标签
    DB.prepare('DELETE FROM song_tag WHERE user_id = ?').bind(id),
    // 歌单：先删歌单内歌曲与订阅，再删歌单
    DB.prepare('DELETE FROM playlist_song WHERE playlist_id IN (SELECT id FROM user_playlist WHERE user_id = ?)').bind(id),
    DB.prepare('DELETE FROM user_playlist_sub WHERE playlist_id IN (SELECT id FROM user_playlist WHERE user_id = ?)').bind(id),
    DB.prepare('DELETE FROM user_playlist_sub WHERE user_id = ?').bind(id),
    DB.prepare('DELETE FROM user_playlist WHERE user_id = ?').bind(id),
    // 评论：先清点赞与下属回复，再删自己的评论
    DB.prepare(
      `DELETE FROM song_comment_like
       WHERE user_id IN (?, ?)
          OR comment_id IN (SELECT id FROM song_comment WHERE user_id IN (?, ?))`,
    ).bind(id, text, id, text),
    DB.prepare('DELETE FROM song_comment WHERE parent_id IN (SELECT id FROM song_comment WHERE user_id IN (?, ?))').bind(id, text),
    DB.prepare('DELETE FROM song_comment WHERE user_id IN (?, ?)').bind(id, text),
    // 心愿：先清心愿的点赞与留言，再删心愿本身
    DB.prepare(
      `DELETE FROM wish_like
       WHERE user_id IN (?, ?)
          OR wish_id IN (SELECT id FROM wish WHERE user_id IN (?, ?))`,
    ).bind(id, text, id, text),
    DB.prepare(
      `DELETE FROM wish_message
       WHERE user_id IN (?, ?)
          OR wish_id IN (SELECT id FROM wish WHERE user_id IN (?, ?))`,
    ).bind(id, text, id, text),
    DB.prepare('DELETE FROM wish WHERE user_id IN (?, ?)').bind(id, text),
    // VIP 记录、注册申请通过记录永久保留（审计与追溯需要），不随用户删除；
    // 仅清理仍在待审批队列里的申请，避免留下孤儿待办
    DB.prepare(`DELETE FROM registration_request WHERE user_id = ? AND status = 'pending'`).bind(id),
    // 多设备登录会话
    DB.prepare('DELETE FROM user_sessions WHERE user_id = ?').bind(id),
    // 最后删除用户本体
    DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ])
}

/** 路由表：path → method → 处理函数，统一由 fetch 分发 */
