<template>
  <div class="admin-page">
    <header class="admin-header">
      <button type="button" class="back-btn" @click="goBack"><AppIcon name="arrow-left" /></button>
      <span class="header-title">服务用量</span>
      <button type="button" class="refresh-btn" @click="load"><AppIcon name="arrows-clockwise" /></button>
    </header>

    <main class="admin-main">
      <van-loading v-if="loading" class="page-loading" color="#a78bfa" size="24" />
      <p v-else-if="!usage" class="empty-tip">暂无数据，或没有管理员权限</p>

      <template v-else>
        <section class="block">
          <div class="block-title">今日接口概览<span class="block-sub">本站观测，按北京时间</span></div>
          <div class="stat-grid">
            <div class="stat-card"><span>调用次数</span><strong>{{ formatNumber(usage.today.calls) }}</strong></div>
            <div class="stat-card"><span>错误率</span><strong :class="{ danger: usage.today.errorRate > 0 }">{{ usage.today.errorRate }}%</strong><small>{{ usage.today.errors }} 次错误</small></div>
            <div class="stat-card"><span>平均响应</span><strong>{{ usage.today.avgMs }} ms</strong></div>
            <div class="stat-card"><span>统计接口</span><strong>{{ usage.routes.length }}</strong><small>近 7 天有调用</small></div>
          </div>
        </section>

        <section class="block speed-block">
          <div>
            <div class="block-title">最快接口测速</div>
            <p class="block-note">GET /api/health · 业务处理不查库、不请求上游</p>
          </div>
          <button type="button" class="test-btn" :disabled="testing" @click="runSpeedTest">
            {{ testing ? '测试中…' : '测速 5 次' }}
          </button>
          <div v-if="speedResult" class="speed-result">
            <span>平均 <b>{{ speedResult.avg }} ms</b></span>
            <span>最快 <b>{{ speedResult.min }} ms</b></span>
            <span>最慢 <b>{{ speedResult.max }} ms</b></span>
          </div>
        </section>

        <section class="block">
          <div class="block-title">近 7 天调用趋势</div>
          <div class="chart">
            <div v-for="(day, i) in usage.trends.days" :key="day" class="bar-item">
              <span class="bar-value">{{ usage.trends.calls[i] || '' }}</span>
              <div class="bar-track"><div class="bar-fill" :style="{ height: `${usage.trends.calls[i] / trendMax * 100}%` }" /></div>
              <span class="bar-day">{{ day.slice(5) }}</span>
            </div>
          </div>
        </section>

        <section class="block">
          <div class="block-title">Cloudflare 官方用量<span class="block-sub">近 7 天</span></div>
          <template v-if="cf.configured && cf.workers">
            <div class="stat-grid official-grid">
              <div class="stat-card"><span>Workers 请求</span><strong>{{ formatNumber(cf.workers.requests) }}</strong><small>{{ cf.workers.errors }} 错误 · {{ cf.workers.subrequests }} 子请求</small></div>
              <div class="stat-card"><span>Worker CPU</span><strong>{{ cf.workers.cpuP50 }} μs</strong><small>P50 · P99 峰值 {{ cf.workers.cpuP99 }} μs / 上限 {{ cf.limits?.workersCpuMsPerInvocation || 10 }} ms</small></div>
              <div class="stat-card"><span>D1 存储</span><strong>{{ formatBytes(cf.d1?.sizeBytes || 0) }}</strong><small>今日读 {{ formatNumber(cf.d1?.rowsReadToday || 0) }} · 写 {{ formatNumber(cf.d1?.rowsWrittenToday || 0) }} 行</small></div>
              <div class="stat-card"><span>D1 查询</span><strong>{{ formatNumber((cf.d1?.readQueries || 0) + (cf.d1?.writeQueries || 0)) }}</strong><small>读 {{ formatNumber(cf.d1?.readQueries || 0) }} · 写 {{ formatNumber(cf.d1?.writeQueries || 0) }}</small></div>
              <div class="stat-card"><span>KV 操作</span><strong>{{ formatNumber(cf.kv?.requests || 0) }}</strong><small>读 {{ formatNumber(cf.kv?.reads || 0) }} · 写 {{ formatNumber(cf.kv?.writes || 0) }}</small></div>
              <div class="stat-card"><span>D1 响应 / P90</span><strong>{{ formatBytes(cf.d1?.responseBytes || 0) }}</strong><small>查询 P90 峰值 {{ cf.d1?.p90Ms || 0 }} ms</small></div>
            </div>
            <div class="quota-title">官方限额<span class="block-sub">免费版额度 · 今日按 UTC 自然日</span></div>
            <div v-if="quotas.length" class="quota-list">
              <div v-for="q in quotas" :key="q.label" class="quota-row">
                <div class="quota-head">
                  <span class="quota-label">{{ q.label }}</span>
                  <span class="quota-text">
                    <b :class="{ warn: q.warn, danger: q.danger }">{{ q.usedText }}</b>
                    / {{ q.limitText }}
                    <i class="quota-percent">{{ q.percent }}%</i>
                  </span>
                </div>
                <div class="quota-track">
                  <div
                    class="quota-fill"
                    :class="{ warn: q.warn, danger: q.danger }"
                    :style="{ width: `${Math.min(100, q.ratio * 100)}%` }"
                  />
                </div>
              </div>
            </div>
          </template>
          <p v-else-if="!cf.configured" class="empty-line setup-tip">
            官方用量未启用。为 Worker 配置 CF_API_TOKEN（Account Analytics 与 D1 只读权限）后，可查看 Workers、D1、KV 用量；本站接口统计不受影响。
          </p>
          <p v-for="error in cf.errors || []" :key="error" class="error-tip">{{ error }}</p>
        </section>

        <section class="block">
          <div class="block-title">接口调用排行<span class="block-sub">近 7 天 · 最多 100 条</span></div>
          <p v-if="!usage.routes.length" class="empty-line">暂无接口统计数据</p>
          <div class="route-head"><span>接口</span><span>调用 / 错误</span><span>平均 / 峰值</span></div>
          <div v-for="route in usage.routes" :key="`${route.method}-${route.path}`" class="route-row">
            <div class="route-path"><b>{{ route.method }}</b><span :title="route.path">{{ route.path }}</span></div>
            <span class="route-num">{{ route.calls }} / <i :class="{ danger: route.errors > 0 }">{{ route.errors }}</i></span>
            <span class="route-num">{{ route.avgMs }} / {{ route.maxMs }} ms</span>
          </div>
          <p class="block-note footer-note">统计为实例内异步聚合，极端情况下尾部数据可能丢失；计费请以 Cloudflare 官方数据为准。</p>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { AdminUsageResp } from '@/api/admin-usage'
import { checkApiHealth, getAdminUsage } from '@/api/admin-usage'
import { LOGIN_RETURN_OWNER_KEY } from '@/constants/auth'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const loading = ref(true)
const usage = ref<AdminUsageResp | null>(null)
const testing = ref(false)
const speedResult = ref<{ avg: number, min: number, max: number } | null>(null)
const cf = computed(() => usage.value?.cloudflare || { configured: false })
const trendMax = computed(() => Math.max(1, ...(usage.value?.trends.calls || [])))

interface QuotaItem {
  label: string
  usedText: string
  limitText: string
  percent: number
  ratio: number
  warn: boolean
  danger: boolean
}

/** 官方免费版限额使用情况：今日请求 / 近 24h 行读写 / 存储占用 / 今日 KV 操作 */
const quotas = computed<QuotaItem[]>(() => {
  const data = usage.value?.cloudflare
  const limits = data?.limits
  if (!data?.configured || !limits)
    return []
  const items: QuotaItem[] = []
  const push = (label: string, used: number, limit: number, fmt: (n: number) => string = formatNumber) => {
    const ratio = limit > 0 ? used / limit : 0
    items.push({
      label,
      usedText: fmt(used),
      limitText: fmt(limit),
      percent: Math.round(ratio * 1000) / 10,
      ratio,
      warn: ratio >= 0.8,
      danger: ratio >= 1,
    })
  }
  const w = data.workers
  const d1 = data.d1
  const kv = data.kv
  push('Workers 今日请求', w?.todayRequests ?? 0, limits.workersRequestsPerDay)
  push('D1 存储占用', d1?.sizeBytes ?? 0, limits.d1StorageBytes, formatBytes)
  push('D1 今日读取行数', d1?.rowsReadToday ?? 0, limits.d1RowsReadPerDay)
  push('D1 今日写入行数', d1?.rowsWrittenToday ?? 0, limits.d1RowsWrittenPerDay)
  push('KV 今日读取', kv?.todayReads ?? 0, limits.kvReadsPerDay)
  push('KV 今日写入', kv?.todayWrites ?? 0, limits.kvWritesPerDay)
  push('KV 今日删除', kv?.todayDeletes ?? 0, limits.kvDeletesPerDay)
  push('KV 今日列举', kv?.todayLists ?? 0, limits.kvListsPerDay)
  return items
})

function formatNumber(n: number) {
  return new Intl.NumberFormat('zh-CN').format(n)
}
function formatBytes(bytes: number) {
  if (!bytes) return '0 B'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(2)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

async function load() {
  loading.value = true
  try { usage.value = await getAdminUsage() }
  catch { usage.value = null }
  finally { loading.value = false }
}

async function runSpeedTest() {
  testing.value = true
  speedResult.value = null
  const times: number[] = []
  try {
    for (let i = 0; i < 5; i++) {
      const start = performance.now()
      await checkApiHealth()
      times.push(Math.round(performance.now() - start))
    }
    speedResult.value = {
      avg: Math.round(times.reduce((a, b) => a + b, 0) / times.length),
      min: Math.min(...times),
      max: Math.max(...times),
    }
  } finally {
    testing.value = false
  }
}

function goBack() {
  sessionStorage.setItem(LOGIN_RETURN_OWNER_KEY, '1')
  if (window.history.length > 1) router.back()
  else router.replace('/')
}

load()
</script>

<style scoped>
.admin-page { display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden; color: #fff; }
.admin-header { display: flex; align-items: center; justify-content: space-between; padding: 0 14px; flex-shrink: 0; }
.back-btn, .refresh-btn { width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 50%; background: rgba(255,255,255,.08); color: #fff; font-size: 18px; cursor: pointer; }
.header-title { flex: 1; text-align: center; font-size: 15px; opacity: .8; }
.admin-main { flex: 1; display: flex; flex-direction: column; gap: 12px; padding: 10px 14px 24px; overflow-y: auto; }
.page-loading { margin-top: 40%; display: block; }
.empty-tip { padding: 40px 0; text-align: center; font-size: 12px; opacity: .4; }
.block { padding: 12px; border: 1px solid rgba(255,255,255,.1); border-radius: 12px; background: rgba(255,255,255,.05); }
.block-title { display: flex; align-items: baseline; gap: 8px; margin-bottom: 10px; font-size: 13px; font-weight: 600; }
.block-sub { font-size: 10.5px; font-weight: 400; opacity: .4; }
.block-note { margin: 4px 0 0; font-size: 10.5px; line-height: 1.6; opacity: .4; }
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.stat-card { display: flex; flex-direction: column; padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,.05); }
.stat-card > span { font-size: 11px; opacity: .5; }
.stat-card strong { margin-top: 3px; font-size: 22px; font-weight: 600; line-height: 1.3; }
.stat-card small { margin-top: 3px; font-size: 10px; opacity: .4; }
.danger { color: #ff8da1; }
.quota-title { display: flex; align-items: baseline; gap: 8px; margin: 14px 0 8px; font-size: 12px; font-weight: 600; }
.quota-list { display: flex; flex-direction: column; gap: 9px; }
.quota-row { display: flex; flex-direction: column; gap: 5px; }
.quota-head { display: flex; justify-content: space-between; gap: 10px; font-size: 11px; }
.quota-label { opacity: .6; }
.quota-text { flex-shrink: 0; opacity: .55; white-space: nowrap; }
.quota-text b { color: #c4b5fd; font-weight: 600; }
.quota-text b.warn { color: #fbbf67; }
.quota-text b.danger { color: #ff8da1; }
.quota-percent { margin-left: 4px; font-style: normal; opacity: .8; }
.quota-track { height: 5px; overflow: hidden; border-radius: 999px; background: rgba(255,255,255,.08); }
.quota-fill { height: 100%; border-radius: inherit; background: linear-gradient(90deg,#7f5af0,#a78bfa); transition: width .3s ease; }
.quota-fill.warn { background: linear-gradient(90deg,#f59e0b,#fbbf24); }
.quota-fill.danger { background: linear-gradient(90deg,#ef4444,#ff8da1); }
.speed-block { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 8px; }
.speed-block .block-title { margin-bottom: 0; }
.test-btn { padding: 8px 14px; border: 1px solid rgba(167,139,250,.45); border-radius: 999px; background: rgba(127,90,240,.22); color: #fff; font-size: 12px; cursor: pointer; }
.test-btn:disabled { opacity: .45; }
.speed-result { grid-column: 1 / -1; display: flex; justify-content: space-between; padding-top: 9px; border-top: 1px solid rgba(255,255,255,.07); font-size: 11px; opacity: .65; }
.speed-result b { color: #c4b5fd; font-weight: 600; }
.chart { display: flex; align-items: flex-end; gap: 5px; height: 125px; }
.bar-item { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; height: 100%; }
.bar-value { height: 14px; font-size: 9px; opacity: .6; }
.bar-track { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.bar-fill { width: 65%; min-height: 2px; border-radius: 3px 3px 0 0; background: linear-gradient(180deg,#a78bfa,#7f5af0); }
.bar-day { margin-top: 4px; font-size: 9px; opacity: .35; }
.empty-line { margin: 4px 0; font-size: 11px; line-height: 1.7; opacity: .45; }
.setup-tip { padding: 6px 0; }
.error-tip { margin: 7px 0 0; color: #ff9aac; font-size: 10.5px; line-height: 1.5; overflow-wrap: anywhere; }
.route-head, .route-row { display: grid; grid-template-columns: minmax(0,1fr) 76px 96px; gap: 8px; align-items: center; }
.route-head { padding: 0 0 7px; color: rgba(255,255,255,.35); font-size: 9.5px; }
.route-row { padding: 9px 0; border-top: 1px solid rgba(255,255,255,.06); }
.route-path { min-width: 0; display: flex; align-items: center; gap: 6px; font-size: 10.5px; }
.route-path b { flex-shrink: 0; color: #a78bfa; font-size: 9px; }
.route-path span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.route-num { text-align: right; font-size: 10px; white-space: nowrap; opacity: .65; }
.route-num i { font-style: normal; }
.footer-note { margin-top: 10px; text-align: center; }
</style>
