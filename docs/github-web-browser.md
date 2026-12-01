# 用 `apps/proxy-vercel` 做 Web 浏览器访问 GitHub —— 可行性方案

> 结论先行：**只读浏览可行，完整交互（登录/提交/SPA）不可行。**
> 本文给出可落地的最小方案（服务端抓取 + HTML 重写 + 资源代理），并说明限制、风险与备选路线。

---

## 1. 目标与边界

| 需求 | 是否可行 | 说明 |
| --- | --- | --- |
| 在网页里输入 GitHub 地址，查看仓库首页、README、文件、Issue、PR | 可行 | GitHub 这些页面是服务端渲染，去掉 JS 仍有主体内容 |
| 页面内站内跳转（点链接继续浏览） | 可行 | 链接重写为代理地址 |
| 登录 GitHub、评论、提交、上传 | 不可行 | 多子域 Cookie、CSRF、OAuth 回调、风控，均无法在反代下成立 |
| 完整交互（搜索联想、文件树懒加载、通知、Markdown 编辑器） | 不可行 | 依赖大量前端 JS 与 WebSocket |
| 让本机 `git clone` / GitHub Desktop 走代理 | 不属于本项目 | 这是正向代理需求，见第 6 节 |

**本项目定位：GitHub 公开内容的「只读 Web 浏览器」。**

---

## 2. 三条路线对比

| 方案 | 可行性 | 成本 | 能跑 JS | 能登录 | 稳定性 | 适用场景 |
| --- | --- | --- | --- | --- | --- | --- |
| A. 服务端抓取 + HTML 重写（推荐） | 高 | 中 | 否（主动剔除） | 否 | 高 | 只读浏览公开页面 |
| B. Service Worker 全量重写（Ultraviolet 类） | 中低 | 高 | 是 | 否（GitHub 基本失败） | 低 | 实验性、通用翻页 |
| C. GitHub API + 自建 UI | 高 | 中 | 自建 | 否 | 最高 | 仓库/Issue/PR 数据浏览 |
| D. VPS + mihomo/Clash | 高 | 低（需服务器） | 是 | 是 | 高 | 真正「正常访问 GitHub」 |

**推荐 A**：改动集中在现有 `apps/proxy-vercel`，不引入浏览器内核，不依赖第三方代理池，失败路径清晰。

---

## 3. 推荐方案（A）：服务端抓取 + HTML 重写

### 3.1 架构

```
浏览器
  │  GET /api/browse?target=https://github.com/torvalds/linux
  ▼
Vercel Serverless（api/browse.js）
  │  1. 校验 key / target / SSRF 白名单
  │  2. fetch 目标 HTML（伪装 UA，跟随跳转）
  │  3. 解析并重写：
  │     - 移除 <script>
  │     - 去掉 on* 事件属性
  │     - 注入 <base href="https://github.com/">
  │     - <a href> → /api/browse?target=<绝对地址>
  │     - <link href> / <img src> / <source src> → /api/asset?target=<绝对地址>
  │     - <style> 与内联 style 中的 url(...) → /api/asset?target=<绝对地址>
  │  4. 返回改写后的 HTML（剥离 CSP / X-Frame-Options）
  ▼
浏览器渲染；子资源统一走 /api/asset
```

前端只需要一个静态页：地址栏 + 内容区（`iframe` 或直接替换 `document` 内容），部署在 `apps/proxy-vercel/public/browse.html`，与 API 同域，避免跨域。

### 3.2 新增接口

| 接口 | 作用 |
| --- | --- |
| `GET /api/browse?key=&target=` | 抓取 HTML 并重写，`Content-Type: text/html` |
| `GET /api/asset?key=&target=` | 透传 CSS/JS/图片/字体/JSON，原样返回二进制 |

- 复用现有 `PROXY_KEY` 校验逻辑
- `/api/asset` 对 `githubassets.com` 这类带哈希的静态资源加 `Cache-Control: public, max-age=31536000, immutable`，其余 `no-store`
- 响应大小上限按 Vercel 限制控制（约 4.5MB），超限直接 413

### 3.3 HTML 重写细则

1. **相对路径**：一律先用 `<base>` 或 `new URL(raw, target)` 解析成绝对地址，再决定走 `browse` 还是 `asset`
2. **链接分类**：`a` 标签走 `browse`（保持可继续点）；`link/img/script/source/video` 走 `asset`
3. **CSS 处理**：`url(...)` 用正则改写（不做完整 CSS 解析），`image-set()`、`@import` 一并覆盖
4. **脚本策略**：直接删除 `<script>` 与 `on*` 属性，页面变「静态只读」；同时给输出加严格 CSP：
   `default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self';`
   这样即使上游 HTML 里残留恶意内容也不会执行
5. **登录相关**：剔除 `form` 的提交行为（或直接禁用 `form`），避免误提交到代理地址

### 3.4 安全（必须做）

| 风险 | 措施 |
| --- | --- |
| SSRF（访问内网/云元数据） | 解析 DNS 后拒绝私有网段与 `169.254.169.254`；只允许 80/443 |
| 开放代理被滥用 | 域名白名单：`github.com`、`*.githubusercontent.com`、`*.githubassets.com` |
| 注入执行 | 输出页固定 CSP；删除所有脚本与事件属性 |
| 放大攻击 | 响应大小上限、单 IP 频率限制（Vercel Edge Config 或简单内存计数） |
| 条款风险 | Vercel 禁止将其作为通用代理；白名单 + 限流是最低限度，仍存在被限流风险 |

### 3.5 建议文件结构

```
apps/proxy-vercel/
├── api/
│   ├── proxy.js          # 现有：通用直连（保留）
│   ├── browse.js         # 新增：HTML 抓取 + 重写
│   └── asset.js          # 新增：子资源透传
├── lib/
│   ├── rewrite-html.js   # HTML/CSS 重写（cheerio + 正则）
│   ├── allowlist.js      # 域名白名单 + SSRF 校验
│   └── http.js           # 公共 fetch / 头处理
└── public/
    └── browse.html       # 地址栏 + 内容区
```

新增依赖：`cheerio`（HTML 解析，体积约 300KB，Serverless 可接受）。若不想加依赖，可用正则实现，但属性/嵌套场景容易漏改，不推荐。

---

## 4. 能力边界（实测预期）

**能正常显示**

- 仓库首页、README（含表格、代码块、图片）
- 文件页面（服务端渲染的代码文本 + 行号）
- 目录列表、Issue/PR 列表与详情、Release 页面、用户主页
- 站内搜索的结果页（URL 直达可用；输入框因无 JS 不可用）

**会缺失或降级**

- 文件树的懒加载展开、代码行内「复制」按钮、Issue 侧栏动态区块
- 搜索输入联想、通知红点、Markdown 预览
- 视频/大文件预览、Actions 日志流式输出
- 任何需要登录的操作

---

## 5. 部署与配额约束

| 约束 | 影响 |
| --- | --- |
| 单响应约 4.5MB | 大文件页面/大图片可能被截断，需要 413 提示 |
| 无流式响应 | 大页面先缓冲再返回，首屏偏慢 |
| 函数执行时长上限 | 目标站慢时容易超时，建议 15s 超时并明确报错 |
| 无 WebSocket | 与只读定位一致，不受影响 |
| Vercel 使用条款 | 通用代理用途受限，白名单 + 限流 + 只做 GitHub 可降低风险，但不保证 |

---

## 6. 备选路线

### B. Ultraviolet / Service Worker 全量重写

- 能力：能跑 JS、能处理 SPA
- 现实：GitHub 的 CSP、登录多子域 Cookie、风控会拦住；需要长连接与流式，Vercel 不适合，需 Cloudflare Worker 或 VPS
- 结论：投入产出比差，不作为首选

### C. GitHub API + 自建 UI

- 用 `api.github.com`（支持 CORS），经现有 `/api/proxy` 转发
- 覆盖：仓库信息、文件内容、Issue/PR、Release
- 优点：无 HTML 重写、无 XFO/CSP 问题，最稳
- 缺点：不是「浏览器」，只覆盖 GitHub 数据

### D. 真正「能正常用 GitHub」

- VPS 部署 `mihomo`/`sing-box`，本机或路由器配代理
- 浏览器、`git clone`、GitHub Desktop 全部可用
- 与 Web 浏览器项目不冲突，可作为长期正解

---

## 7. 落地里程碑

| 阶段 | 内容 | 验收标准 |
| --- | --- | --- |
| M1 | `browse.js` + HTML 重写 + `browse.html` 地址栏 | 输入 `github.com/torvalds/linux` 能看到 README 与文件列表，站内链接可点 |
| M2 | `asset.js` + CSS `url()` 改写 + 缓存策略 | 页面样式与图片正常，代码页可见带行号文本，重复访问命中缓存 |
| M3 | 安全加固（白名单、SSRF、CSP、限流、大小限制） | 私有 IP / 元数据地址被拒；页面无脚本执行；超限返回 413 |
| M4 | 适配 Issue/PR/Release 页面 | 三类页面可读，链接不跳出代理 |

---

## 8. 决策建议

- 如果只是想「在网页里看 GitHub 公开内容」：按 **A** 做 M1～M3，可控、可维护
- 如果想「像浏览器一样完整使用 GitHub」：放弃 Web 方案，选 **D**（VPS 代理），成本更低、体验更好
- 如果只想「查仓库/Issue 数据」：选 **C**，最省事

---

*文档基于现有 `apps/proxy-vercel`（Vercel Serverless + 直连反代）现状编写。*
