/**
 * 更新日志 —— 版本号与 package.json 保持一致，
 * 由 `npm run release` 自动 bump 并追加条目；同一天多次提交会融合进当天版本。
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
    version: '0.1.39',
    date: '2026-12-30',
    items: [
      { type: 'feat', text: '新增歌单卡片分享功能' },
      { type: 'feat', text: '分享改为纯链接并保留分享人数统计' },
      { type: 'fix', text: '修复系统分享缺少完整链接并改为电脑端复制链接' },
    ],
  },
  {
    version: '0.1.38',
    date: '2026-12-25',
    items: [
      { type: 'fix', text: '前台播放源隐藏名称，管理页改用管理员接口；增强歌词卡片文字可读性' },
      { type: 'feat', text: '保留黑金皮肤并强化金色视觉，修复封面加载与主题色取色' },
    ],
  },
  {
    version: '0.1.37',
    date: '2026-12-17',
    items: [
      { type: 'feat', text: '状态页探测并展示禁用播放源连通性' },
    ],
  },
  {
    version: '0.1.36',
    date: '2026-12-15',
    items: [
      { type: 'feat', text: '切歌跳过禁用播放源并先结束上一曲，播放失败只禁用不改队列顺序' },
      { type: 'fix', text: '轮播滑动跳过禁用播放源，修复进入后手势失效' },
      { type: 'fix', text: '修复后台标签页自动切歌后轮播错乱与手势失效' },
      { type: 'fix', text: '主色背景上的文字按主色亮度取对比色，修复消息页选中标签白底白字' },
      { type: 'feat', text: '播放体验与发现页增强，新增歌单导入、相似电台与听歌画像' },
      { type: 'feat', text: '会员权益落地，新增年度报告与全屏听歌报告' },
      { type: 'fix', text: '身份证登录走索引，清理残留注释' },
    ],
  },
  {
    version: '0.1.35',
    date: '2026-12-14',
    items: [
      { type: 'feat', text: '新增服务器状态页与播放源健康探测接口' },
      { type: 'feat', text: '播放源探测熔断与状态页优化，禁用源不可选，修复进度条拖拽后冻结' },
    ],
  },
  {
    version: '0.1.34',
    date: '2026-12-11',
    items: [
      { type: 'feat', text: '主题色统一后端入库处理并在详情展示色块；优化锁屏播放耗电与换源卡死兜底' },
      { type: 'feat', text: '播放列表新增查看当前歌曲详情入口；歌曲详情可编辑项改为醒目「可补充」标签' },
      { type: 'fix', text: '搜索页加入歌单不再误关搜索页并提示已在歌单；快捷按钮行恢复左对齐支持横滑' },
      { type: 'feat', text: '歌曲详情主题色与背景色组合预览；关于页更新日志默认折叠' },
      { type: 'fix', text: '歌曲详情只展示主题色派生的背景色' },
      { type: 'fix', text: '听歌模式最后一首正确换新一批热歌，不再回绕到队列开头' },
      { type: 'feat', text: '预取下一首直连地址，切歌直接使用直链播放' },
    ],
  },
  {
    version: '0.1.33',
    date: '2026-12-10',
    items: [
      { type: 'fix', text: '锁屏进度拖动与播放界面同步，切换后纠正媒体会话状态' },
      { type: 'fix', text: '调整无缝接力顺序为先停旧元素再启新元素，纠正锁屏媒体会话绑定' },
    ],
  },
  {
    version: '0.1.32',
    date: '2026-12-09',
    items: [
      { type: 'feat', text: '新增用户分析统计页面' },
    ],
  },
  {
    version: '0.1.31',
    date: '2026-12-08',
    items: [
      { type: 'feat', text: '播放页展示专辑并模糊播放源名称' },
    ],
  },
  {
    version: '0.1.30',
    date: '2026-12-07',
    items: [
      { type: 'feat', text: '搜索改用官方接口并统一播放列表交互' },
      { type: 'feat', text: '接入系统媒体控制并增强电视遥控器支持' },
      { type: 'fix', text: '恢复锁屏快进快退与进度拖动能力' },
      { type: 'feat', text: '歌单描述独立成行并支持名称描述单独修改' },
      { type: 'fix', text: '修复取消收藏无效与歌单描述不显示' },
    ],
  },
  {
    version: '0.1.29',
    date: '2026-12-04',
    items: [
      { type: 'feat', text: '歌曲更多支持查看详细，详情展示来源与互动统计，歌词与统计接口拆分' },
      { type: 'other', text: '分享内容进入临时播放列表，错误上报忽略登录/权限失效' },
      { type: 'other', text: '禁用源歌曲不可点击播放，切换账号改为必须重新登录' },
      { type: 'other', text: '播放源改为管理员配置，禁用源歌曲置灰并在播放时跳过' },
      { type: 'other', text: '删除临时播放地址迁移接口及相关逻辑' },
      { type: 'other', text: '临时迁移接口跳过来源校验，支持浏览器直接访问' },
      { type: 'feat', text: '歌曲详情兼容真实表结构并修正入库时间字段' },
      { type: 'feat', text: '队列更多图标竖向化并支持歌曲详情下滑关闭' },
      { type: 'feat', text: '队列行支持左滑删除并精简更多入口' },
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
      { type: 'opt', text: '代理请求失败后换下一个可用代理重试一次' },
      { type: 'opt', text: '代理嗅探阈值放宽至 800 毫秒并修复超时归类' },
      { type: 'opt', text: '代理嗅探放宽为两秒内完成并输出分组失败原因' },
      { type: 'opt', text: '代理池改为三组并行嗅探并取消目标访问超时' },
      { type: 'opt', text: '接口标识改为防刷签名短码，设置弹框返回后自动恢复' },
      { type: 'opt', text: '后端服务源码迁移为类型化脚本并补全类型标注' },
    ],
  },
  {
    version: '0.1.14',
    date: '2026-11-27',
    items: [
      { type: 'fix', text: '独立窗口顶部留白改用状态栏安全区高度' },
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
      { type: 'feat', text: '播放列表来源标注、统一下拉关闭手势与轻量版下载卡片优化' },
      { type: 'feat', text: '账号详情与留言、图片查看、轻量版描述文件及播放页体验优化' },
    ],
  },
  {
    version: '0.1.7',
    date: '2026-11-19',
    items: [
      { type: 'other', text: '描述文件独立打开时顶部留白' },
      { type: 'feat', text: '站内消息通知、用户主页留言与轻量版应用安装' },
      { type: 'fix', text: '发布脚本注释清理' },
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
