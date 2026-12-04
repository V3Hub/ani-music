#!/usr/bin/env node
/* eslint-disable regexp/no-unused-capturing-group, regexp/no-super-linear-backtracking, regexp/no-useless-assertions */
/* eslint-disable no-console */
/**
 * 版本号自动 bump + changelog 追加脚本
 *
 * 手动用法：
 *   npm run release                         # 默认 bump patch (0.1.4 → 0.1.5)
 *   npm run release -- feat:新增xxx fix:修复xxx
 *   npm run release:minor
 *   npm run release:major
 *   node scripts/release.mjs --from-git-message --auto-commit
 *
 * 钩子自动用法（post-commit）：
 *   git commit -m "feat:新增标签"          → 自动 bump + commit
 *   git commit -m "fix:修复切歌错位"        → 自动 bump + commit
 *   git commit -m "chore:脚手架调整"         → 跳过（不 bump）
 *   git commit -m "chore(release): v0.1.5"  → 跳过（避免循环触发）
 *
 * 约定格式：类型:描述 或 类型：描述（中英文冒号都支持）
 *   类型：feat / fix / opt / docs / other
 *
 * 一天只保留一个版本：当天已有版本时，新条目直接融合进该版本，不再 bump 版本号。
 * 破坏性更新例外：commit 带 `feat!:` / `BREAKING CHANGE` 或使用 --breaking 时，当天单独发一个版本。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
// 支持从根目录调用（pnpm release）和从 apps/web 目录直接调用
const WEB_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(WEB_ROOT, '..', '..')
const PKG_PATHS = [
  resolve(REPO_ROOT, 'package.json'), // 根 workspace：唯一 bump 版本号的文件
]
const CHANGELOG_PATH = resolve(WEB_ROOT, 'src/constants/changelog.ts')

const args = process.argv.slice(2)
const fromGitMessage = args.includes('--from-git-message')
const autoCommit = args.includes('--auto-commit')
const dryRun = args.includes('--dry-run')
const level = args.find(a => ['patch', 'minor', 'major'].includes(a)) || 'patch'
const itemArgs = args.filter(a =>
  !['patch', 'minor', 'major', '--from-git-message', '--auto-commit', '--dry-run', '--breaking'].includes(a),
)
/** 破坏性更新：当天也单独发版本 */
let breaking = args.includes('--breaking')

/** 读取最新一条 commit message */
function readLatestCommitMessage() {
  try {
    return execFileSync('git', ['log', '-1', '--pretty=%B'], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    }).trim()
  } catch {
    return ''
  }
}

/** 判断这条 commit 是否需要 bump 版本 */
function shouldBump(message) {
  const firstLine = message.split('\n')[0].trim()
  // release commit 自己不触发
  if (/^(chore\(release\)|release):/i.test(firstLine))
    return false
  // chore 类型（非 release）跳过
  if (/^chore[:(]/i.test(firstLine))
    return false
  // merge / revert / fixup / squash 等自动生成的 commit 跳过
  if (/^(Merge|Revert|Reapply|fixup!|squash!)\b/i.test(firstLine))
    return false
  // 空消息跳过
  if (!firstLine)
    return false
  return true
}

/** 从一整段 commit message 解析变更条目 */
function parseItemsFromMessage(message) {
  const lines = message.split('\n')
  const result = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line)
      continue
    // 跳过 Conventional Commits 的 footer 区块
    if (/^[A-Z-]+:/i.test(line) && line.length < 20)
      continue
    // 过滤 merge / revert / chore 等
    if (/^(Merge|Revert|chore|ci|style|perf|refactor)\b/i.test(line))
      continue
    const item = parseItem(line)
    if (item)
      result.push(item)
  }
  return result
}

/** 解析单行 item，支持 Conventional Commits 风格和中文风格 */
function parseItem(raw) {
  // Conventional Commits: type(scope)!: description
  const ccMatch = raw.match(/^(feat|fix|opt|docs|other|build|test)\b(?:\([^)]*\))?!?[:：]\s*(.+)$/i)
  if (ccMatch) {
    const type = ccMatch[1].toLowerCase()
    // build / test 归入 other
    const normalized = ['feat', 'fix', 'opt', 'docs'].includes(type) ? type : 'other'
    return { type: normalized, text: ccMatch[2].trim() }
  }
  // 中文前缀
  const cnMatch = raw.match(/^(新增|修复|优化|文档|其他)\s*(?:[：:]\s*)?(.+)$/)
  if (cnMatch) {
    const map = { 新增: 'feat', 修复: 'fix', 优化: 'opt', 文档: 'docs', 其他: 'other' }
    return { type: map[cnMatch[1]], text: cnMatch[2].trim() }
  }
  // 纯文本描述，不识别为 item（避免把无关内容带进去）
  return null
}

function bump(version, level) {
  const [major, minor, patch] = version.split('.').map(Number)
  if (level === 'major') return `${major + 1}.0.0`
  if (level === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

function formatDate(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// ===== 入口 =====

let items = []

if (fromGitMessage) {
  const message = readLatestCommitMessage()
  if (!message) {
    console.log('  (无 commit message，跳过 bump)')
    process.exit(0)
  }
  if (!shouldBump(message)) {
    console.log(`  (commit "${message.split('\n')[0]}" 不需 bump，跳过)`)
    process.exit(0)
  }
  // 破坏性标记：首行 `类型!:描述`、正文 BREAKING CHANGE 或文案含「破坏性 / 重大」
  breaking = breaking
    || /^[^\n]*!\s*[:：]/.test(message)
    || /BREAKING[ -]CHANGE/i.test(message)
    || /破坏性|重大更新|重大变更/.test(message)
  items = parseItemsFromMessage(message)
  if (!items.length) {
    // commit message 里没提取到明确条目，把第一行兜底
    items = [{ type: 'other', text: message.split('\n')[0].trim() }]
  }
} else {
  items = itemArgs.length
    ? itemArgs.map(parseItem).filter(Boolean)
    : [{ type: 'other', text: '在此填写本次更新内容' }]
}

// 更新日志只保留纯中文条目：含拉丁字母的多为内部标识（字段名、英文框架名），不对外展示
items = items.filter(item => !/[a-z]/i.test(item.text))

if (!items.length) {
  console.log('  (无有效条目，跳过 bump)')
  process.exit(0)
}

// 1. 读取 changelog，判断今天是否已有版本：一天只保留一个版本，后续条目融合进当天版本
const changelogSrc = readFileSync(CHANGELOG_PATH, 'utf-8')
const today = formatDate(new Date())
const topMatch = changelogSrc.match(/version: '([^']+)',\s*\n\s*date: '([^']+)',/)
const sameDayVersion = topMatch && topMatch[2] === today && !breaking ? topMatch[1] : null

const formatItem = item => `      { type: '${item.type}', text: '${item.text.replace(/'/g, '\\\'')}' },`

if (sameDayVersion) {
  const versionIndex = changelogSrc.indexOf(`version: '${sameDayVersion}'`)
  const itemsStart = changelogSrc.indexOf('items: [', versionIndex)
  const itemsEnd = changelogSrc.indexOf('    ],', itemsStart)
  if (versionIndex < 0 || itemsStart < 0 || itemsEnd < 0) {
    console.error('✗ 无法定位今日版本的条目区块，脚本未修改 changelog.ts')
    process.exit(1)
  }
  // 已存在的同文案条目不再重复写入
  const existBlock = changelogSrc.slice(itemsStart, itemsEnd)
  const merged = items.filter(item => !existBlock.includes(`text: '${item.text.replace(/'/g, '\\\'')}'`))
  if (!merged.length) {
    console.log(`  (今日 v${sameDayVersion} 已包含相同条目，跳过)`)
    process.exit(0)
  }

  if (dryRun) {
    console.log(`  [dry-run] 今日已有 v${sameDayVersion}，将融合以下条目：`)
    merged.forEach(it => console.log(`    - ${it.type}: ${it.text}`))
    process.exit(0)
  }

  const nextSrc = `${changelogSrc.slice(0, itemsEnd)}${merged.map(formatItem).join('\n')}\n${changelogSrc.slice(itemsEnd)}`
  writeFileSync(CHANGELOG_PATH, nextSrc)
  console.log(`  changelog.ts: 已融合进今日 v${sameDayVersion}`)

  if (autoCommit) {
    try {
      execFileSync('git', ['add', 'apps/web/src/constants/changelog.ts'], {
        cwd: REPO_ROOT,
        stdio: 'inherit',
      })
      execFileSync(
        'git',
        ['commit', '--no-verify', '-m', `chore(changelog): 融合今日更新条目 v${sameDayVersion}`],
        { cwd: REPO_ROOT, stdio: 'inherit' },
      )
      console.log('\n✓ 已自动提交今日更新条目')
    } catch (err) {
      console.error(`\n✗ 自动提交失败：${err.message}`)
      console.log('  请手动提交 apps/web/src/constants/changelog.ts')
      process.exit(1)
    }
  } else {
    console.log('\n✓ 今日条目已融合')
    console.log('  git add apps/web/src/constants/changelog.ts')
    console.log(`  git commit -m "chore(changelog): 融合今日更新条目 v${sameDayVersion}"`)
  }
  process.exit(0)
}

// 2. 当天第一个版本：bump 根 package.json（apps/web 的版本号不再跟随）
let oldVersion = null
for (const PKG_PATH of PKG_PATHS) {
  const pkg = JSON.parse(readFileSync(PKG_PATH, 'utf-8'))
  if (!oldVersion) oldVersion = pkg.version
  const newVersion = bump(oldVersion, level)

  if (dryRun) {
    console.log(`  [dry-run] ${oldVersion} → ${newVersion} (${PKG_PATH})`)
    continue
  }

  pkg.version = newVersion
  writeFileSync(PKG_PATH, `${JSON.stringify(pkg, null, 2)}\n`)
  console.log(`  ${PKG_PATH}: ${oldVersion} → ${newVersion} (${level})`)
}
const newVersion = bump(oldVersion, level)

if (dryRun) {
  console.log(`  [dry-run] items:`)
  items.forEach(it => console.log(`    - ${it.type}: ${it.text}`))
  process.exit(0)
}

// 3. 在 CHANGELOG 数组首项前插入新版本
const newEntry = `  {
    version: '${newVersion}',
    date: '${today}',
    items: [
${items.map(formatItem).join('\n')}
    ],
  },`

const nextSrc = changelogSrc.replace(
  /(export const CHANGELOG: ChangelogEntry\[\] = \[)\s*\n/,
  `$1\n${newEntry}\n`,
)

if (nextSrc === changelogSrc) {
  console.error('✗ 无法定位 CHANGELOG 数组，脚本未修改 changelog.ts')
  process.exit(1)
}

writeFileSync(CHANGELOG_PATH, nextSrc)
console.log(`  changelog.ts: 已追加 v${newVersion}`)

// 3. 可选自动 commit（供 git 钩子触发时使用，--no-verify 避免循环触发 post-commit）
if (autoCommit) {
  try {
    execFileSync('git', ['add', 'package.json', 'apps/web/src/constants/changelog.ts'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    })
    execFileSync(
      'git',
      ['commit', '--no-verify', '-m', `chore(release): v${newVersion}`],
      { cwd: REPO_ROOT, stdio: 'inherit' },
    )
    console.log(`\n✓ 已自动提交 release commit`)
  } catch (err) {
    console.error(`\n✗ 自动提交失败：${err.message}`)
    console.log(`  请手动执行：git add package.json apps/web/src/constants/changelog.ts && git commit -m "release: v${newVersion}"`)
    process.exit(1)
  }
} else {
  console.log(`\n✓ 版本更新完成`)
  console.log(`  git add package.json apps/web/src/constants/changelog.ts`)
  console.log(`  git commit -m "chore(release): v${newVersion}"`)
}
