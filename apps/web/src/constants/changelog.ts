/**
 * 更新日志 —— 版本号与 package.json 保持一致，
 * 由 `npm run release` 自动 bump 并追加条目。
 *
 * 条目类型：feat 新功能 / fix 修复 / opt 优化 / docs 文档 / other 其他
 */
export type ChangelogType = 'feat' | 'fix' | 'opt' | 'docs' | 'other'

export interface ChangelogEntry {
  /** 版本号（与 package.json 一致） */
  version: string
  /** 发布日期 YYYY-MM-DD */
  date: string
  items: Array<{ type: ChangelogType, text: string }>
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.1.29',
    date: '2026-12-04',
    items: [
      { type: 'feat', text: '歌曲更多支持查看详细，详情展示来源与互动统计，歌词与统计接口拆分' },
    ],
  },
  {
    version: '0.1.28',
    date: '2026-12-04',
    items: [
      { type: 'other', text: '分享内容进入临时播放列表，错误上报忽略登录/权限失效' },
    ],
  },
  {
    version: '0.1.27',
    date: '2026-12-04',
    items: [
      { type: 'other', text: '禁用源歌曲不可点击播放，切换账号改为必须重新登录' },
    ],
  },
  {
    version: '0.1.26',
    date: '2026-12-04',
    items: [
      { type: 'other', text: '播放源改为管理员配置，禁用源歌曲置灰并在播放时跳过' },
    ],
  },
  {
    version: '0.1.25',
    date: '2026-12-04',
    items: [
      { type: 'other', text: '删除临时播放地址迁移接口及相关逻辑' },
    ],
  },
  {
    version: '0.1.24',
    date: '2026-12-04',
    items: [
      { type: 'other', text: '临时迁移接口跳过来源校验，支持浏览器直接访问' },
    ],
  },
  {
    version: '0.1.23',
    date: '2026-12-03',
    items: [
      { type: 'other', text: '退出登录后自动分配游客身份，不再强制登录' },
    ],
  },
  {
    version: '0.1.22',
    date: '2026-12-02',
    items: [
      { type: 'feat', text: '全局限流与代理白名单，补歌单操作权限校验' },
    ],
  },
  {
    version: '0.1.21',
    date: '2026-12-01',
    items: [
      { type: 'other', text: '重构：代理池，反代改为直连并新增浏览方案文档' },
    ],
  },
  {
    version: '0.1.20',
    date: '2026-12-01',
    items: [
      { type: 'opt', text: '代理请求失败后换下一个可用代理重试一次' },
    ],
  },
  {
    version: '0.1.19',
    date: '2026-12-01',
    items: [
      { type: 'opt', text: '代理嗅探阈值放宽至 800 毫秒并修复超时归类' },
    ],
  },
  {
    version: '0.1.18',
    date: '2026-12-01',
    items: [
      { type: 'opt', text: '代理嗅探放宽为两秒内完成并输出分组失败原因' },
    ],
  },
  {
    version: '0.1.17',
    date: '2026-12-01',
    items: [
      { type: 'opt', text: '代理池改为三组并行嗅探并取消目标访问超时' },
    ],
  },
  {
    version: '0.1.16',
    date: '2026-12-01',
    items: [
      { type: 'opt', text: '接口标识改为防刷签名短码，设置弹框返回后自动恢复' },
    ],
  },
  {
    version: '0.1.15',
    date: '2026-12-01',
    items: [
      { type: 'opt', text: '后端服务源码迁移为类型化脚本并补全类型标注' },
    ],
  },
  {
    version: '0.1.14',
    date: '2026-11-27',
    items: [
      { type: 'fix', text: '独立窗口顶部留白改用状态栏安全区高度' },
    ],
  },
  {
    version: '0.1.13',
    date: '2026-11-27',
    items: [
      { type: 'feat', text: '用户详情页支持管理员封禁与解封' },
      { type: 'feat', text: '用户列表编号改为加密展示并支持按编号搜索' },
    ],
  },
  {
    version: '0.1.12',
    date: '2026-11-26',
    items: [
      { type: 'feat', text: '通用反代服务：自动识别站点归属、并发筛选可用代理、定时刷新缓存' },
      { type: 'feat', text: '歌词滚动改为缓动翻页，从底部柔和滑到顶部' },
    ],
  },
  {
    version: '0.1.11',
    date: '2026-11-24',
    items: [
      { type: 'feat', text: '联系管理员对话、播放队列拖拽排序、通知中心双向消息与数据库读取优化' },
    ],
  },
  {
    version: '0.1.10',
    date: '2026-11-20',
    items: [
      { type: 'feat', text: '播放失败歌曲排序恢复、歌单拥有者手动排序与底部标签切换动画' },
    ],
  },
  {
    version: '0.1.9',
    date: '2026-11-20',
    items: [
      { type: 'feat', text: '播放列表来源标注、统一下拉关闭手势与轻量版下载卡片优化' },
    ],
  },
  {
    version: '0.1.8',
    date: '2026-11-20',
    items: [
      { type: 'feat', text: '账号详情与留言、图片查看、轻量版描述文件及播放页体验优化' },
    ],
  },
  {
    version: '0.1.7',
    date: '2026-11-19',
    items: [
      { type: 'other', text: '描述文件独立打开时顶部留白' },
    ],
  },
  {
    version: '0.1.6',
    date: '2026-11-19',
    items: [
      { type: 'feat', text: '站内消息通知、用户主页留言与轻量版应用安装' },
    ],
  },
  {
    version: '0.1.5',
    date: '2026-11-19',
    items: [
      { type: 'fix', text: '发布脚本注释清理' },
    ],
  },
  {
    version: '0.1.4',
    date: '2026-11-19',
    items: [
      { type: 'feat', text: '新增歌曲标签：用户可给歌曲打标签，听歌模式根据热门标签动态生成场景' },
      { type: 'feat', text: '管理员歌曲标签管理页：搜索、批量删除标签' },
      { type: 'feat', text: '账号详情支持修改密码、逐项编辑用户名/昵称/头像' },
      { type: 'fix', text: '快速切歌时封面图与声音错位：错误自动切歌不再重排队列，避免轮播重建竞态' },
      { type: 'fix', text: '管理员页面刷新时偶发提示无权限：先拉取用户资料再判断权限' },
      { type: 'feat', text: '新增错误日志上报与管理员查看页' },
    ],
  },
  {
    version: '0.1.3',
    date: '2026-11-18',
    items: [
      { type: 'feat', text: '听歌模式联动最热歌曲：切换模式立即刷新榜单' },
      { type: 'feat', text: '30 首听完自动切换下一批' },
      { type: 'fix', text: '播放失败自动切歌并把失败歌曲降到歌单末尾' },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-11-17',
    items: [
      { type: 'feat', text: '歌曲操作面板：喜欢、添加到歌单、分享、下载' },
      { type: 'feat', text: '歌曲评论与评论点赞' },
      { type: 'feat', text: '心愿墙：发布心愿、点赞、留言' },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-11-16',
    items: [
      { type: 'feat', text: '歌单：创建、订阅、搜索、发现' },
      { type: 'feat', text: '收藏列表与播放记录' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-15',
    items: [
      { type: 'feat', text: '首发：搜索歌曲、播放、轮播封面、歌词同步' },
      { type: 'feat', text: '用户注册 / 登录 / 自动登录' },
    ],
  },
]

/** 类型对应的中文标签与颜色 */
export const CHANGELOG_TYPE_META: Record<ChangelogType, { label: string, color: string }> = {
  feat: { label: '新功能', color: '#4CAF50' },
  fix: { label: '修复', color: '#F44336' },
  opt: { label: '优化', color: '#2196F3' },
  docs: { label: '文档', color: '#9C27B0' },
  other: { label: '其他', color: '#9E9E9E' },
}

/** 最近一次发布的版本号（CHANGELOG 第一条） */
export const LATEST_VERSION = CHANGELOG[0]?.version ?? '0.0.0'
