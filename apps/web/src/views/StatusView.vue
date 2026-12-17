<template>
  <div class="status-page">
    <header class="status-header">
      <button type="button" class="back-btn" @click="goBack">
        <AppIcon name="arrow-left" :size="18" />
      </button>
      <span class="header-title">服务器状态</span>
      <button type="button" class="refresh-btn" :disabled="loading" @click="load()">
        <AppIcon name="arrows-clockwise" :size="18" />
      </button>
    </header>

    <main class="status-main">
      <section class="overview" :class="`is-${overall}`">
        <div class="overview-head">
          <span class="dot" />
          <span class="overview-text">{{ overallText }}</span>
        </div>
        <p class="overview-sub">
          {{ loading && !data ? '正在检测…' : `更新于 ${updatedAt}` }}
          <template v-if="data?.cached"> · 缓存结果</template>
        </p>
        <p v-if="regionText" class="overview-meta">
          {{ regionText }}
        </p>
      </section>

      <section class="status-card">
        <h2 class="card-title">
          服务组件
        </h2>
        <ul class="row-list">
          <li v-for="item in serviceRows" :key="item.key" class="status-row">
            <span class="row-name">{{ item.name }}</span>
            <span class="row-state" :class="stateOf(item.ok, item.ms)">{{ stateText(item.ok, item.ms) }}</span>
            <span class="row-ms">{{ item.ok && item.ms > 0 ? `${item.ms} ms` : '-' }}</span>
          </li>
          <li v-if="!serviceRows.length" class="empty-tip">
            暂无数据
          </li>
        </ul>
      </section>

      <section class="status-card">
        <h2 class="card-title">
          播放源
          <span class="card-sub">{{ okSourceCount }}/{{ activeSourceCount }} 可用</span>
        </h2>
        <ul class="row-list">
          <li v-for="item in data?.sources || []" :key="item.source" class="status-row">
            <span class="row-name">
              {{ obfuscateSourceLabel(item.source) }}
              <span v-if="item.enabled === 0" class="source-disabled-tag">已禁用</span>
              <span v-else-if="item.enabled === 2" class="source-disabled-tag">自动禁用</span>
            </span>
            <span class="row-state" :class="stateOf(item.ok, item.ms)">
              {{ item.ok ? stateText(true, item.ms) : (item.error || '异常') }}
            </span>
            <span class="row-ms">{{ item.ok ? `${item.ms} ms` : '-' }}</span>
          </li>
          <li v-if="!data?.sources?.length" class="empty-tip">
            暂无播放源
          </li>
        </ul>
      </section>

      <p class="foot-tip">
        状态每 30 秒自动刷新；播放源耗时取自上游解析接口的一次真实请求，
        首次访问包含探测耗时，之后命中 30 秒缓存。
      </p>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { ServerStatus } from '@/api/status'
import { checkApiHealth, getServerStatus } from '@/api/status'
import { LOGIN_RETURN_OWNER_KEY } from '@/constants/auth'
import { obfuscateSourceLabel } from '@/constants/player-ui'
import { loadPlaybackSources } from '@/composables/player/usePlaybackSource'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

/** 自动刷新间隔：与后端 30 秒缓存对齐 */
const REFRESH_INTERVAL = 30 * 1000

const router = useRouter()
const data = ref<ServerStatus | null>(null)
const loading = ref(false)
const updatedAt = ref('-')
/** 首次加载失败时展示错误态，避免页面一直停在「检测中」 */
const loadError = ref('')
let timer: ReturnType<typeof setInterval> | undefined

const overall = computed(() => (loadError.value && !data.value ? 'down' : data.value?.status || 'ok'))
const overallText = computed(() => {
  if (!data.value)
    return loadError.value ? '状态获取失败' : '状态检测中'
  return { ok: '服务运行正常', degraded: '部分播放源异常', down: '服务异常' }[data.value.status]
})

/** 启用中的播放源（管理员手动禁用 0 不参与可用性统计） */
const activeSources = computed(() => (data.value?.sources || []).filter(item => item.enabled !== 0))
const activeSourceCount = computed(() => activeSources.value.length)
const okSourceCount = computed(() => activeSources.value.filter(item => item.ok).length)

/** 本站接口响应时间：用最轻量健康检查接口单独探测（不查库、不请求上游） */
const apiMs = ref(0)

/** 服务组件列表：本站接口 + 后端下发的数据库 / 缓存 */
const serviceRows = computed(() => [
  { key: 'site', name: '本站接口', ok: !loadError.value, ms: apiMs.value },
  ...(data.value?.services || []),
])

const regionText = computed(() => {
  const region = data.value?.region || ''
  const colo = data.value?.colo || ''
  if (!region && !colo)
    return ''
  return [region && `区域 ${region}`, colo && `节点 ${colo}`].filter(Boolean).join(' · ')
})

/** 状态分级：连通且 1.5 秒内算正常，超过算较慢，失败算异常 */
function stateOf(ok: boolean, ms: number) {
  if (!ok)
    return 'is-down'
  return ms > 1500 ? 'is-slow' : 'is-ok'
}

function stateText(ok: boolean, ms: number) {
  if (!ok)
    return '异常'
  return ms > 1500 ? '较慢' : '正常'
}

async function load() {
  if (loading.value)
    return
  loading.value = true
  try {
    // 「本站接口」用最轻量健康检查接口单独探测，避免被 /api/status 的上下游探测耗时干扰
    const probeStartedAt = performance.now()
    await checkApiHealth().catch(() => null)
    apiMs.value = Math.round(performance.now() - probeStartedAt)

    data.value = await getServerStatus()
    loadError.value = ''
    updatedAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  } catch {
    // 请求失败时保留上次结果，避免页面被清空
    loadError.value = '获取失败'
    if (!data.value)
      updatedAt.value = '-'
  } finally {
    loading.value = false
  }
}

function goBack() {
  sessionStorage.setItem(LOGIN_RETURN_OWNER_KEY, '1')
  if (window.history.length > 1) {
    router.back()
    return
  }
  router.replace('/')
}

onMounted(() => {
  // 先注册播放源顺序，页面上的「音源 N」编号才能与播放器保持一致
  void loadPlaybackSources()
  void load()
  timer = setInterval(() => void load(), REFRESH_INTERVAL)
})

onBeforeUnmount(() => {
  if (timer)
    clearInterval(timer)
})
</script>

<style scoped>
.status-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: var(--theme-text, #fff);
}

.status-header {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
}

.back-btn,
.refresh-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  color: var(--theme-text, #fff);
  cursor: pointer;
}

.refresh-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.header-title {
  font-size: 15px;
  opacity: 0.8;
}

.status-main {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  padding: 18px 20px 32px;
  overflow-y: auto;
}

.overview {
  padding: 18px 18px 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.05);

  .overview-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #4ade80;
    box-shadow: 0 0 10px rgba(74, 222, 128, 0.75);
  }

  .overview-text {
    font-size: 18px;
    font-weight: 600;
  }

  .overview-sub {
    margin: 10px 0 0;
    font-size: 12px;
    opacity: 0.55;
  }

  .overview-meta {
    margin: 4px 0 0;
    font-size: 12px;
    opacity: 0.4;
  }

  &.is-degraded .dot {
    background: #fbbf24;
    box-shadow: 0 0 10px rgba(251, 191, 36, 0.7);
  }

  &.is-down .dot {
    background: #f87171;
    box-shadow: 0 0 10px rgba(248, 113, 113, 0.7);
  }
}

.status-card {
  padding: 14px 16px 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.04);
}

.card-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 600;
  opacity: 0.78;

  .card-sub {
    font-size: 11px;
    font-weight: 400;
    opacity: 0.55;
  }
}

.row-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.status-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 0;
  font-size: 13px;

  & + .status-row {
    border-top: 1px solid rgba(255, 255, 255, 0.07);
  }

  .row-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .source-disabled-tag {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 10px;
    color: #a5b4fc;
    background: rgba(129, 140, 248, 0.16);
  }

  .row-state {
    flex-shrink: 0;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 11px;

    &.is-ok {
      color: #86efac;
      background: rgba(74, 222, 128, 0.14);
    }

    &.is-slow {
      color: #fcd34d;
      background: rgba(251, 191, 36, 0.14);
    }

    &.is-down {
      color: #fca5a5;
      background: rgba(248, 113, 113, 0.14);
    }
  }

  .row-ms {
    flex-shrink: 0;
    width: 62px;
    text-align: right;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    opacity: 0.6;
  }
}

.empty-tip {
  padding: 12px 0 16px;
  font-size: 12px;
  text-align: center;
  opacity: 0.45;
}

.foot-tip {
  margin: 2px 0 0;
  font-size: 11px;
  line-height: 1.7;
  text-align: center;
  opacity: 0.4;
}
</style>
