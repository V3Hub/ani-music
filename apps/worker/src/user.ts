import { formatBanUntil, getClientIp, getDeviceTypeFromRequest, getUserIdFromToken, isBanActive, issueTokens, refreshAccessToken, requireActiveUser } from './auth'
import { b2Delete, b2Put, buildObjectKey, getMaxFileBytes, isValidObjectKey, toFileUrl } from './b2'
import { APP_CONFIG } from './config'
import { parseFileData } from './file'
import { jsonResp } from './http'
import { decodeId, encodeId, ID_KIND } from './id'
import { hashPassword, isLegacyPasswordHash, sha256Hex, verifyPassword } from './security'

export { sha256Hex }

/**
 * 自动登录 POST /api/user/auto
 * 规则：
 *  - 带有效 token：直接复用（同一浏览器刷新不会换身份）
 *  - guest=true（游客入口）：用游客专属指纹复用 / 新建游客身份，不会命中已登录账号
 *  - 指纹命中纯游客：复用该游客及其 token
 *  - 指纹命中 VIP / 已注册账号：不返回账号身份，改为分配游客 token（不强制登录）
 *  - 全部未命中：新建游客并签发 token
 */
export async function handleAutoLogin(request, env) {
  const DB = env.DB

  // 1. 请求已带 token：查库校验并复用
  const authHeader = request.headers.get('Authorization') || ''
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.replace('Bearer ', '').trim()
    const tokenUserId = await getUserIdFromToken(request, env)
    if (tokenUserId) {
      return jsonResp({ code: 200, data: { token, isNew: false } })
    }
  }

  // 2. 没有有效 token：按 IP + 指纹匹配已有用户
  const body = await request.json().catch(() => ({}))
  // 设备类型：同账号同类型互斥（后登录踢前登录），不同类型可同时在线
  const deviceType = getDeviceTypeFromRequest(request, body)
  // 登录客户端信息：机型 / 系统 / 浏览器，随会话落库
  const ua = request.headers.get('user-agent') || ''
  let fingerprint = body.fingerprint
  fingerprint = fingerprint?.trim() || null
  const clientIP = request.headers.get('cf-connecting-ip') || 'unknown_ip'
  /** IP + 指纹 → 22 位标识；salt 用于区分账号指纹与游客指纹，避免互相命中 */
  const buildFingerId = async (salt = '') => {
    const raw = `${clientIP}###${fingerprint}${salt}`
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
    return btoa(String.fromCharCode(...new Uint8Array(buf)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '')
      .slice(0, 22)
  }

  /** 复用或新建游客身份：游客指纹用独立槽位，避免和已升级为账号的旧行互相占用 */
  const resolveGuest = async () => {
    const baseGuestId = await buildFingerId('###guest')
    // 游客指纹按槽位递增：同一浏览器「游客 → 注册 → 退出」后不会撞上已升级为账号的旧行
    const slots = [baseGuestId, ...Array.from({ length: 9 }, (_, i) => `${baseGuestId}~${i + 1}`)]
    const placeholders = slots.map(() => '?').join(', ')
    const { results } = await DB.prepare(
      `SELECT id, username, vip_level, is_admin, finger_id FROM users
       WHERE finger_id IN (${placeholders}) ORDER BY id DESC`,
    ).bind(...slots).all()
    const rows = results || []
    const guestRow = rows.find(
      row => !String(row.username || '').trim() && !Number(row.vip_level) && !row.is_admin,
    )
    if (guestRow?.id) {
      // token 库里只存摘要，无法回读，命中游客时直接签发新的
      const issued = await issueTokens(DB, guestRow.id, deviceType, ua)
      return { token: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, isNew: false }
    }
    const used = new Set(rows.map(row => row.finger_id))
    const freeSlot = slots.find(slot => !used.has(slot)) || `${baseGuestId}~${Date.now()}`
    await DB.prepare(`INSERT INTO users (finger_id) VALUES (?)`).bind(freeSlot).run()
    const created = await DB.prepare(`SELECT last_insert_rowid() AS id`).first()
    const issued = await issueTokens(DB, created.id, deviceType, ua)
    return { token: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, isNew: true }
  }

  // 3. 游客入口：VIP 退出登录后仍可用游客身份浏览，不会复用账号 token
  if (body.guest === true) {
    return jsonResp({ code: 200, data: await resolveGuest() })
  }

  // 4. 账号自动登录：命中游客则复用；命中 VIP / 注册账号则改发游客 token，不强制登录
  const fingerId = await buildFingerId()
  if (fingerId) {
    const row = await DB.prepare(
      `SELECT id, username, vip_level, is_admin FROM users WHERE finger_id = ?`,
    ).bind(fingerId).first()
    if (row?.id) {
      const isGuest = !String(row.username || '').trim() && !Number(row.vip_level) && !row.is_admin
      // 已绑定 VIP / 注册账号：不自动登录账号，直接分配游客身份
      if (!isGuest)
        return jsonResp({ code: 200, data: await resolveGuest() })
      const issued = await issueTokens(DB, row.id, deviceType, ua)
      return jsonResp({ code: 200, data: { token: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, isNew: false } })
    }
  }

  // 5. 新建游客并签发 token（isNew 用于前端首次进入播放页的欢迎提示）
  await DB.prepare(`INSERT INTO users (finger_id) VALUES (?)`).bind(fingerId).run()
  const row = await DB.prepare(`SELECT last_insert_rowid() AS id`).first()
  const issued = await issueTokens(DB, row.id, deviceType, ua)
  return jsonResp({ code: 200, data: { token: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, isNew: true } })
}

/**
 * 用 refresh token 换取新的 access token POST /api/user/refresh
 * 免登录接口（PUBLIC_PATHS），refresh token 无效 / 过期 / 用户被封禁时返回 401
 */
export async function handleRefreshToken(request, env) {
  const body = await request.json().catch(() => ({}))
  const rt = String(body.refreshToken || '').trim()
  if (!rt)
    return jsonResp({ code: 401, msg: '登录状态已失效，请重新登录' }, 401)
  const issued = await refreshAccessToken(env, rt)
  if (!issued)
    return jsonResp({ code: 401, msg: '登录状态已失效，请重新登录' }, 401)
  return jsonResp({
    code: 200,
    msg: '续期成功',
    data: { token: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn },
  })
}

/** users 行 → 前端用户信息（头像为 B2 对象键时转代理地址，旧 base64 / data URL 原样下发） */
export function mapUserProfile(row) {
  return {
    id: encodeId(ID_KIND.user, row.id),
    username: row.username || '',
    nickname: row.nickname || '',
    avatar: toFileUrl(row.avatar_url),
    isAdmin: !!row.is_admin,
    /** VIP 等级：0 非会员，1+ 永久 VIP 等级 */
    vipLevel: Number(row.vip_level) || 0,
    /** 身份证号：允许重复，仅用于登录匹配 */
    idCard: row.id_card || '',
    /** 账号状态：active 正常 / banned 已封禁 */
    status: row.status || 'active',
  }
}

/**
 * 记录最近登录时间到 users.last_login_time（DATETIME，UTC）
 * 表结构缺少该列时只打日志，不影响登录流程
 */
export async function touchLastLogin(env, userId) {
  if (!userId)
    return
  try {
    await env.DB.prepare('UPDATE users SET last_login_time = DATETIME(\'now\') WHERE id = ?')
      .bind(userId)
      .run()
  } catch (err) {
    console.error('【last_login_time 更新失败】', err.message)
  }
}

/**
 * 账号密码登录 POST /api/user/login
 * account 支持用户名 / 手机号 / 邮箱 / 身份证号任一匹配；密码以 PBKDF2 存储
 * 同一字符串命中多个账号且密码都正确时返回候选列表，由前端选择后再带 userId 登录
 */
export async function handleUserLogin(request, env) {
  const body = await request.json().catch(() => ({}))
  // 设备类型：同账号同类型互斥（后登录踢前登录），不同类型可同时在线
  const deviceType = getDeviceTypeFromRequest(request, body)
  // 登录客户端信息：机型 / 系统 / 浏览器，随会话落库
  const ua = request.headers.get('user-agent') || ''
  const account = String(body.account || body.username || '').trim()
  const password = String(body.password || '')
  if (!account || !password) {
    return jsonResp({ code: 400, msg: '请输入账号和密码' })
  }
  const { results } = await env.DB.prepare(
    `SELECT id, username, password, nickname, avatar_url, id_card, is_admin, vip_level,
            COALESCE(status, 'active') AS status, ban_reason, ban_until
     FROM users
     WHERE username = ? OR (phone IS NOT NULL AND phone != '' AND phone = ?)
        OR (email IS NOT NULL AND email != '' AND email = ?)
        OR (id_card IS NOT NULL AND id_card != '' AND id_card = UPPER(?))
     ORDER BY id ASC`,
  )
    .bind(account, account, account, account)
    .all()
  // 密码校验通过的账号才可能是候选，避免泄露其他人的用户名
  // 历史单轮 SHA-256 在这里就地升级为 PBKDF2，用户无感
  let matched = []
  for (const row of results || []) {
    if (!row?.id || !row.password)
      continue
    if (!(await verifyPassword(password, row.password, APP_CONFIG.secretKey)))
      continue
    matched.push(row)
    if (isLegacyPasswordHash(row.password)) {
      try {
        await env.DB.prepare('UPDATE users SET password = ? WHERE id = ?')
          .bind(await hashPassword(password), row.id)
          .run()
      } catch { /* 升级失败不影响本次登录 */ }
    }
  }
  // 前端已选择具体账号时只保留该账号
  const pickedId = decodeId(ID_KIND.user, body.userId)
  if (pickedId)
    matched = matched.filter(row => row.id === pickedId)

  if (!matched.length) {
    return jsonResp({ code: 400, msg: '账号或密码错误' })
  }
  if (matched.length > 1) {
    return jsonResp({
      code: 200,
      msg: '请选择要登录的账号',
      data: {
        needChoose: true,
        accounts: matched.map(row => ({
          id: encodeId(ID_KIND.user, row.id),
          username: row.username || '',
          nickname: row.nickname || '',
          avatar: toFileUrl(row.avatar_url),
          vipLevel: Number(row.vip_level) || 0,
          banned: row.status === 'banned' && isBanActive(row.ban_until),
        })),
      },
    })
  }
  const row = matched[0]
  if (row.status === 'banned' && isBanActive(row.ban_until)) {
    return jsonResp({
      code: 403,
      msg: `账号已被封禁${formatBanUntil(row.ban_until)}`,
      data: { reason: row.ban_reason || '', banUntil: row.ban_until || '' },
    }, 403)
  }
  // 限时封禁已到期：登录时顺手恢复状态
  if (row.status === 'banned') {
    await env.DB.prepare(
      `UPDATE users SET status = 'active', ban_reason = '', ban_until = NULL WHERE id = ?`,
    ).bind(row.id).run()
  }
  await touchLastLogin(env, row.id)
  // 登录时写 KV 记录 IP（登录走 PUBLIC_PATHS，index.js 里那步不执行）
  try {
    const ip = getClientIp(request)
    if (ip && env.HOT_KV)
      env.HOT_KV.put(`user_ip:${row.id}`, ip, { expirationTtl: 2_592_000 })
  } catch {}
  const issued = await issueTokens(env.DB, row.id, deviceType, ua)
  return jsonResp({
    code: 200,
    msg: '登录成功',
    data: { token: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, user: mapUserProfile(row) },
  })
}

/** 当前登录用户信息 GET /api/user/profile */
export async function handleGetUserProfile(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const row = await env.DB.prepare(
    `SELECT id, username, nickname, avatar_url, id_card, is_admin, vip_level FROM users WHERE id = ?`,
  )
    .bind(userId)
    .first()
  if (!row?.id) {
    return jsonResp({ code: 401, msg: '账号不存在' }, 401)
  }
  return jsonResp({ code: 200, msg: '请求成功', data: mapUserProfile(row) })
}

/**
 * 修改当前用户资料 POST /api/user/profile
 * body: { username?, nickname?, avatar?, idCard? }，未传的字段保持原值
 */
export async function handleUpdateUserProfile(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const row = await env.DB.prepare(
    `SELECT id, username, nickname, avatar_url, id_card, is_admin, vip_level FROM users WHERE id = ?`,
  )
    .bind(userId)
    .first()
  if (!row?.id) {
    return jsonResp({ code: 401, msg: '账号不存在' }, 401)
  }

  const username = body.username === undefined ? (row.username || '') : String(body.username).trim()
  const nickname = body.nickname === undefined ? (row.nickname || '') : String(body.nickname).trim()
  const avatar = body.avatar === undefined ? (row.avatar_url || '') : String(body.avatar)
  const idCard = body.idCard === undefined ? (row.id_card || '') : String(body.idCard).trim().toUpperCase()

  if (!username)
    return jsonResp({ code: 400, msg: '用户名不能为空' })
  if (username.length < 2 || username.length > 20)
    return jsonResp({ code: 400, msg: '用户名需 2-20 个字符' })
  if (!nickname)
    return jsonResp({ code: 400, msg: '昵称不能为空' })
  if (nickname.length > 20)
    return jsonResp({ code: 400, msg: '昵称最多 20 个字符' })
  if (avatar && !isValidObjectKey(avatar) && avatar.length > 300 * 1024)
    return jsonResp({ code: 400, msg: '头像图片过大，请重新选择' })
  // 身份证号仅用于登录匹配，允许重复，这里只校验格式
  if (idCard && !/^\d{17}[\dX]$/.test(idCard))
    return jsonResp({ code: 400, msg: '身份证号格式不正确' })

  if (username !== row.username) {
    const dup = await env.DB.prepare(
      'SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1',
    ).bind(username, userId).first()
    if (dup)
      return jsonResp({ code: 400, msg: '该用户名已被占用' })
  }

  let newAvatar = avatar
  if (avatar && !isValidObjectKey(avatar)) {
    try {
      const { bytes, contentType, ext } = parseFileData(avatar)
      const key = buildObjectKey('avatar', ext)
      const up = await b2Put(env, key, bytes, contentType)
      if (up.ok) {
        newAvatar = key
        if (isValidObjectKey(row.avatar_url))
          await b2Delete(env, row.avatar_url)
      }
    } catch (_e) {
      return jsonResp({ code: 400, msg: '头像格式不正确' }, 400)
    }
  } else if (!newAvatar && isValidObjectKey(row.avatar_url)) {
    await b2Delete(env, row.avatar_url)
  }

  await env.DB.prepare(
    'UPDATE users SET username = ?, nickname = ?, avatar_url = ?, id_card = ? WHERE id = ?',
  ).bind(username, nickname, newAvatar, idCard || null, userId).run()

  return jsonResp({
    code: 200,
    msg: '已保存',
    data: mapUserProfile({ ...row, username, nickname, avatar_url: newAvatar, id_card: idCard }),
  })
}

/**
 * 他人公开资料 GET /api/user/public-profile?id=xx
 * 只返回可公开的信息与互动统计，不包含手机号 / 邮箱 / 密码
 */
export async function handleGetPublicUserProfile(request, env) {
  const { userId: currentUserId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const targetId = decodeId(ID_KIND.user, new URL(request.url).searchParams.get('id'))
  if (!targetId)
    return jsonResp({ code: 400, msg: '参数错误' })

  const row = await env.DB.prepare(
    `SELECT id, nickname, avatar_url, vip_level, is_admin,
            COALESCE(status, 'active') AS status
     FROM users WHERE id = ?`,
  )
    .bind(targetId)
    .first()
  if (!row?.id)
    return jsonResp({ code: 404, msg: '用户不存在' }, 404)

  // 评论 / 心愿的 user_id 以文本存储，歌单为数字
  const [commentRow, wishRow, playlistRow, meRow, blockRow] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS count FROM song_comment WHERE user_id = ?').bind(String(targetId)).first(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM wish WHERE user_id = ?').bind(String(targetId)).first(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM user_playlist WHERE user_id = ?').bind(targetId).first(),
    env.DB.prepare('SELECT vip_level FROM users WHERE id = ?').bind(currentUserId).first(),
    env.DB.prepare(
      'SELECT 1 AS hit FROM user_blacklist WHERE user_id = ? AND blocked_user_id = ? LIMIT 1',
    ).bind(String(currentUserId), String(targetId)).first(),
  ])

  const targetVip = Number(row.vip_level) || 0
  const myVip = Number(meRow?.vip_level) || 0

  return jsonResp({
    code: 200,
    msg: '获取成功',
    data: {
      id: encodeId(ID_KIND.user, row.id),
      nickname: row.nickname || '',
      avatar: toFileUrl(row.avatar_url),
      vipLevel: targetVip,
      isAdmin: !!row.is_admin,
      status: row.status || 'active',
      mine: row.id === currentUserId,
      /** 我是否已拉黑对方 */
      blocked: !!blockRow?.hit,
      /** 是否允许我拉黑：对方非 VIP，或我自己也是 VIP */
      canBlock: targetVip <= 0 || myVip > 0,
      commentCount: Number(commentRow?.count) || 0,
      wishCount: Number(wishRow?.count) || 0,
      playlistCount: Number(playlistRow?.count) || 0,
    },
  })
}

/** 给其他用户留言的最大长度 */
export async function handleChangePassword(request, env) {
  const { userId, errResp } = await requireActiveUser(request, env)
  if (errResp) return errResp
  const body = await request.json().catch(() => ({}))
  const oldPassword = String(body.oldPassword || '')
  const newPassword = String(body.newPassword || '')
  if (!oldPassword || !newPassword)
    return jsonResp({ code: 400, msg: '请输入原密码和新密码' })
  if (newPassword.length < 6 || newPassword.length > 64)
    return jsonResp({ code: 400, msg: '新密码需 6-64 个字符' })
  if (oldPassword === newPassword)
    return jsonResp({ code: 400, msg: '新密码不能与原密码相同' })

  const row = await env.DB.prepare('SELECT id, password FROM users WHERE id = ?').bind(userId).first()
  if (!row?.id)
    return jsonResp({ code: 401, msg: '账号不存在' }, 401)
  if (!row.password)
    return jsonResp({ code: 400, msg: '当前账号未设置密码，无法修改' })
  if (!(await verifyPassword(oldPassword, row.password, APP_CONFIG.secretKey)))
    return jsonResp({ code: 400, msg: '原密码错误' })

  await env.DB.prepare('UPDATE users SET password = ? WHERE id = ?')
    .bind(await hashPassword(newPassword), userId)
    .run()
  return jsonResp({ code: 200, msg: '密码已修改', data: null })
}

/**
 * 会员注册申请 POST /api/user/register
 * 必填：用户名、昵称、密码、付款截图；选填：手机号、邮箱
 * 提交后进入 registration_request 待审批，管理员通过后才写入 users 生效
 */
export async function handleRegister(request, env) {
  const body = await request.json().catch(() => ({}))
  const username = String(body.username || '').trim()
  const nickname = String(body.nickname || '').trim()
  const password = String(body.password || '')
  const phone = String(body.phone || '').trim()
  const email = String(body.email || '').trim()
  const screenshot = String(body.paymentScreenshot || '').trim()

  if (!username || !nickname || !password) {
    return jsonResp({ code: 400, msg: '用户名、昵称、密码为必填项' })
  }
  if (!/^\w{3,20}$/.test(username)) {
    return jsonResp({ code: 400, msg: '用户名需为 3-20 位字母、数字或下划线' })
  }
  if (nickname.length > 20) {
    return jsonResp({ code: 400, msg: '昵称最长 20 个字符' })
  }
  if (password.length < 6) {
    return jsonResp({ code: 400, msg: '密码至少 6 位' })
  }
  if (phone && !/^1\d{10}$/.test(phone)) {
    return jsonResp({ code: 400, msg: '手机号格式不正确' })
  }
  if (email && !/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(email)) {
    return jsonResp({ code: 400, msg: '邮箱格式不正确' })
  }
  if (!screenshot) {
    return jsonResp({ code: 400, msg: '请上传付款截图' })
  }

  const DB = env.DB
  // user_id 必填：注册必须绑定当前 userToken
  const submitterId = await getUserIdFromToken(request, env)
  if (!submitterId)
    return jsonResp({ code: 401, msg: '登录状态已失效，请刷新页面后重试' })
  // 同一 userToken 已有审批中 / 已通过的申请时，不允许再次提交（被拒绝的可以重新申请）
  const mine = await DB.prepare(
    `SELECT status FROM registration_request
     WHERE user_id = ? AND status IN ('pending', 'approved') ORDER BY id DESC LIMIT 1`,
  ).bind(submitterId).first()
  if (mine) {
    return jsonResp({
      code: 400,
      msg: mine.status === 'approved' ? '当前账号已完成注册，不能重复申请' : '当前账号已有待审批申请，请耐心等待',
    })
  }
  // 用户名需全局唯一；手机号、邮箱允许重复，登录时再用密码区分
  const dupUser = await DB.prepare(
    'SELECT id FROM users WHERE username = ? LIMIT 1',
  ).bind(username).first()
  if (dupUser)
    return jsonResp({ code: 400, msg: '该用户名已被注册' })
  // 与待审批申请查重（被拒绝的允许重新提交）
  const dupPending = await DB.prepare(
    `SELECT id FROM registration_request WHERE status = 'pending' AND username = ? LIMIT 1`,
  ).bind(username).first()
  if (dupPending)
    return jsonResp({ code: 400, msg: '该用户名已有待审批申请，请耐心等待' })

  const hashed = await hashPassword(password)

  // 付款截图上传到 Backblaze B2（对象键按 分类/年/月/随机id.扩展名 组织），D1 只存对象键
  let screenshotKey = ''
  try {
    const { bytes, contentType, ext } = parseFileData(screenshot)
    const maxBytes = getMaxFileBytes(env)
    if (bytes.byteLength > maxBytes) {
      return jsonResp({ code: 413, msg: `截图超过大小限制（${Math.floor(maxBytes / 1024 / 1024)}MB），请压缩后重试` }, 413)
    }
    screenshotKey = buildObjectKey('payment', ext)
    const up = await b2Put(env, screenshotKey, bytes, contentType)
    if (!up.ok) {
      console.error('[b2] 截图上传失败', up.status, await up.text().catch(() => ''))
      return jsonResp({ code: 502, msg: '文件服务器不可用，请稍后重试' }, 502)
    }
  } catch (err) {
    console.error('[b2] 截图解析失败', err)
    return jsonResp({ code: 400, msg: '付款截图格式不正确' })
  }

  await DB.prepare(
    `INSERT INTO registration_request
       (user_id, username, nickname, password, phone, email, payment_screenshot, status, create_time)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', DATETIME('now'))`,
  ).bind(submitterId, username, nickname, hashed, phone, email, screenshotKey).run()
  return jsonResp({ code: 200, msg: '注册申请已提交，请等待管理员审批' })
}

/**
 * 注册审批进度查询 GET /api/user/register/status
 * 不传 username 时按当前 userToken 查询（默认方式）；显式传 username 时按用户名查询
 * 返回最近一条申请的状态（不含截图、密码等敏感信息）
 */
export async function handleRegisterStatus(request, env) {
  const url = new URL(request.url)
  const username = String(url.searchParams.get('username') || '').trim()
  const FIELDS = 'username, nickname, status, reject_reason, create_time, review_time'

  if (username) {
    const row = await env.DB.prepare(
      `SELECT ${FIELDS} FROM registration_request WHERE username = ? ORDER BY id DESC LIMIT 1`,
    ).bind(username).first()
    if (!row) {
      return jsonResp({ code: 404, msg: '未找到该用户名的注册申请' })
    }
    return jsonResp({ code: 200, data: row })
  }

  const userId = await getUserIdFromToken(request, env)
  if (!userId) {
    return jsonResp({ code: 400, msg: '请输入用户名' })
  }
  const row = await env.DB.prepare(
    `SELECT ${FIELDS} FROM registration_request WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
  ).bind(userId).first()
  // 当前账号没有申请时返回 null，前端静默展示「暂无申请」
  return jsonResp({ code: 200, data: row || null })
}

/** 校验当前请求是否来自管理员，是则返回管理员 id */
