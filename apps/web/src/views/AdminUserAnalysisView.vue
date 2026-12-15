<template>
  <div class="admin-page">
    <header class="admin-header">
      <button type="button" class="back-btn" @click="goBack">
        <AppIcon name="arrow-left" />
      </button>
      <span class="header-title">用户分析</span>
      <button type="button" class="refresh-btn" @click="load">
        <AppIcon name="arrows-clockwise" />
      </button>
    </header>

    <main class="admin-main">
      <van-loading v-if="loading" class="page-loading" color="#a78bfa" size="24" />

      <p v-else-if="!stats" class="empty-tip">
        暂无数据，或没有管理员权限
      </p>

      <template v-else>
        <!-- 今日概览 -->
        <section class="block">
          <div class="block-title">
            今日概览
            <span class="block-sub">按北京时间统计，与昨日对比</span>
          </div>
          <div class="stat-grid">
            <div v-for="card in todayCards" :key="card.label" class="stat-card">
              <div class="stat-label">{{ card.label }}</div>
              <div class="stat-value">{{ card.value }}</div>
              <div class="stat-delta" :class="card.trend">{{ card.delta }}</div>
              <div v-if="card.sub" class="stat-sub">{{ card.sub }}</div>
            </div>
          </div>
        </section>

        <!-- 用户总览 -->
        <section class="block">
          <div class="block-title">用户总览</div>
          <div class="overview-grid">
            <div class="overview-item">
              <span class="num">{{ stats.users.total }}</span>
              <span class="txt">总用户</span>
            </div>
            <div class="overview-item">
              <span class="num">{{ stats.users.vip }}</span>
              <span class="txt">VIP 用户</span>
            </div>
            <div class="overview-item">
              <span class="num">{{ stats.users.active7 }}</span>
              <span class="txt">近 7 天活跃</span>
            </div>
            <div class="overview-item">
              <span class="num">{{ stats.users.active30 }}</span>
              <span class="txt">近 30 天活跃</span>
            </div>
            <div class="overview-item">
              <span class="num">{{ stats.users.activeRate30 }}%</span>
              <span class="txt">30 天活跃率</span>
            </div>
            <div class="overview-item">
              <span class="num">{{ stats.users.banned }}</span>
              <span class="txt">封禁中</span>
            </div>
            <div class="overview-item">
              <span class="num">{{ stats.users.pending }}</span>
              <span class="txt">待审批注册</span>
            </div>
          </div>
          <p class="block-note">活跃按最近登录时间统计；听歌数据见下方趋势。</p>
        </section>

        <!-- 近 14 天趋势 -->
        <section class="block">
          <div class="block-title">近 14 天趋势</div>
          <div class="trend-tabs">
            <button
              v-for="t in trendTabs"
              :key="t.key"
              type="button"
              class="trend-tab"
              :class="{ active: trendTab === t.key }"
              @click="trendTab = t.key"
            >
              {{ t.label }}
            </button>
          </div>
          <div class="chart">
            <div
              v-for="(day, i) in stats.trends.days"
              :key="day"
              class="bar-item"
            >
              <span class="bar-value">{{ trendValues[i] || '' }}</span>
              <div class="bar-track">
                <div
                  class="bar-fill"
                  :style="{ height: `${(trendValues[i] / trendMax) * 100}%` }"
                />
              </div>
              <span class="bar-day">{{ day.slice(5) }}</span>
            </div>
          </div>
        </section>

        <!-- 热门歌曲 -->
        <section class="block">
          <div class="block-title">
            近 7 天热门歌曲
            <span class="block-sub">按听歌人数排序</span>
          </div>
          <p v-if="!stats.topSongs.length" class="empty-line">近 7 天暂无播放记录</p>
          <div v-for="(song, i) in stats.topSongs" :key="song.id" class="rank-row">
            <span class="rank" :class="{ top: i < 3 }">{{ i + 1 }}</span>
            <div class="rank-info">
              <div class="rank-title">{{ song.title }}</div>
              <div class="rank-sub">{{ song.artist || '未知歌手' }}</div>
            </div>
            <span class="rank-num">{{ song.listeners }} 人听过</span>
          </div>
        </section>

        <!-- 活跃用户 -->
        <section class="block">
          <div class="block-title">
            近 7 天活跃用户
            <span class="block-sub">按听歌首数排序</span>
          </div>
          <p v-if="!stats.topUsers.length" class="empty-line">近 7 天暂无活跃用户</p>
          <div v-for="(user, i) in stats.topUsers" :key="user.id" class="rank-row">
            <span class="rank" :class="{ top: i < 3 }">{{ i + 1 }}</span>
            <div class="rank-info">
              <div class="rank-title">{{ user.nickname }}</div>
              <div class="rank-sub">最近活跃 {{ formatUtc(user.lastActive) }}</div>
            </div>
            <span class="rank-num">{{ user.songCount }} 首</span>
          </div>
        </section>

        <p class="block-note footer-note">
          说明：播放记录为「用户 × 歌曲」的最近播放数据，听歌人数为去重用户，不代表真实播放次数。
        </p>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import type { AdminStatsResp, DayCount } from '@/api/admin-stats'
import { getAdminStats } from '@/api/admin-stats'
import { LOGIN_RETURN_OWNER_KEY } from '@/constants/auth'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const loading = ref(true)
const stats = ref<AdminStatsResp | null>(null)

type TrendKey = 'newUsers' | 'listeners' | 'playRecords'
const trendTab = ref<TrendKey>('listeners')
const trendTabs: Array<{ key: TrendKey, label: string }> = [
  { key: 'listeners', label: '听歌人数' },
  { key: 'newUsers', label: '新增用户' },
  { key: 'playRecords', label: '播放记录' },
]

const trendValues = computed<number[]>(() => stats.value?.trends[trendTab.value] ?? [])
const trendMax = computed(() => Math.max(1, ...trendValues.value))

/** 环比文案：昨日为 0 时不算百分比，避免误导 */
function deltaOf(c: DayCount) {
  const diff = c.today - c.yesterday
  if (c.yesterday === 0) {
    return {
      text: c.today > 0 ? '昨日 0 · 今日新增' : '昨日 0',
      trend: c.today > 0 ? 'up' : 'flat',
    }
  }
  const pct = Math.round(diff / c.yesterday * 100)
  return {
    text: `昨日 ${c.yesterday} · ${diff >= 0 ? '+' : ''}${pct}%`,
    trend: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat',
  }
}

const todayCards = computed(() => {
  const t = stats.value?.today
  if (!t) return []
  const build = (label: string, c: DayCount, sub = '') => {
    const { text, trend } = deltaOf(c)
    return { label, value: c.today, delta: text, trend, sub }
  }
  return [
    build('新增用户', t.newUsers),
    build('听歌人数', t.listeners, `人均 ${t.avgSongsPerListener} 首`),
    build('播放记录', t.playRecords, '用户 × 歌曲'),
    build('新增收藏', t.favorites),
    build('新增评论', t.comments),
    build('新愿望', t.wishes),
  ]
})

/** UTC 'YYYY-MM-DD HH:MM:SS' → 本地 'M-D HH:mm' */
function formatUtc(value: string) {
  if (!value) return '-'
  const ms = Date.parse(`${value.replace(' ', 'T')}Z`)
  if (!Number.isFinite(ms)) return value
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function load() {
  loading.value = true
  try {
    stats.value = await getAdminStats()
  } catch {
    stats.value = null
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

load()
</script>

<style scoped>
.admin-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: #fff;
}

.admin-header {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  flex-shrink: 0;

  .back-btn,
  .refresh-btn {
    width: 34px;
    height: 34px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    font-size: 18px;
    cursor: pointer;
  }

  .header-title {
    font-size: 15px;
    opacity: 0.8;
    flex: 1;
    text-align: center;
  }
}

.admin-main {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  padding: 10px 14px 24px;
  overflow-y: auto;
}

.page-loading {
  margin-top: 40%;
  display: block;
}
.empty-tip {
  text-align: center;
  font-size: 12px;
  opacity: 0.4;
  padding: 40px 0;
}
.empty-line {
  font-size: 12px;
  opacity: 0.4;
  padding: 8px 0;
}

.block {
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
}

.block-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 13px;
  font-weight: 600;

  .block-sub {
    font-size: 10.5px;
    font-weight: 400;
    opacity: 0.4;
  }
}

.block-note {
  margin: 8px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  opacity: 0.35;
}
.footer-note {
  text-align: center;
}

/* 今日概览卡片 */
.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.stat-card {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);

  .stat-label {
    font-size: 11px;
    opacity: 0.5;
  }
  .stat-value {
    margin-top: 2px;
    font-size: 24px;
    font-weight: 600;
    line-height: 1.3;
  }
  .stat-delta {
    margin-top: 2px;
    font-size: 10.5px;
    opacity: 0.55;

    &.up {
      color: #6ee7a8;
      opacity: 0.9;
    }
    &.down {
      color: #ff8da1;
      opacity: 0.9;
    }
  }
  .stat-sub {
    margin-top: 2px;
    font-size: 10px;
    opacity: 0.35;
  }
}

/* 用户总览 */
.overview-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px 6px;
}

.overview-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;

  .num {
    font-size: 18px;
    font-weight: 600;
  }
  .txt {
    font-size: 10px;
    opacity: 0.45;
    white-space: nowrap;
  }
}

/* 趋势图 */
.trend-tabs {
  display: flex;
  gap: 6px;
  margin-bottom: 12px;
}
.trend-tab {
  flex: 1;
  padding: 5px 0;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  color: inherit;
  font-size: 11px;
  cursor: pointer;

  &.active {
    background: rgba(127, 90, 240, 0.25);
    border-color: rgba(127, 90, 240, 0.6);
  }
}

.chart {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 130px;
}

.bar-item {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100%;

  .bar-value {
    height: 14px;
    font-size: 9px;
    opacity: 0.6;
  }
  .bar-track {
    flex: 1;
    width: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .bar-fill {
    width: 70%;
    min-height: 2px;
    border-radius: 3px 3px 0 0;
    background: linear-gradient(180deg, #a78bfa, #7f5af0);
  }
  .bar-day {
    margin-top: 4px;
    font-size: 8px;
    opacity: 0.35;
    white-space: nowrap;
  }
}

/* 榜单 */
.rank-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);

  &:last-child {
    border-bottom: 0;
  }
}

.rank {
  flex-shrink: 0;
  width: 20px;
  text-align: center;
  font-size: 12px;
  opacity: 0.4;

  &.top {
    color: #ffd166;
    opacity: 1;
    font-weight: 600;
  }
}

.rank-info {
  flex: 1;
  min-width: 0;

  .rank-title {
    font-size: 12.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rank-sub {
    font-size: 10.5px;
    opacity: 0.4;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.rank-num {
  flex-shrink: 0;
  font-size: 11px;
  opacity: 0.6;
}
</style>
