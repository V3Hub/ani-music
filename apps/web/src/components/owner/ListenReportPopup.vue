<template>
  <van-popup
    :show="visible"
    position="bottom"
    teleport="body"
    class="report-popup"
    @update:show="emit('update:visible', $event)"
  >
    <div class="report-page">
      <!-- 氛围光斑：纯装饰，不参与交互 -->
      <div class="ambient ambient-a" />
      <div class="ambient ambient-b" />

      <header class="report-header">
        <AppIcon name="arrow-left" size="20" class="back-btn" @click="emit('update:visible', false)" />
        <div class="header-text">
          <h2 class="header-title">
            听歌报告
          </h2>
          <p class="header-sub">
            {{ headerSub }}
          </p>
        </div>
        <span class="vip-chip">
          <AppIcon name="crown-simple-fill" :size="11" />
          VIP
        </span>
      </header>

      <div class="report-tabs">
        <button
          v-for="tab in TABS"
          :key="tab.key"
          type="button"
          class="tab-btn"
          :class="{ 'is-active': activeTab === tab.key }"
          @click="switchTab(tab.key)"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="report-scroll">
        <!-- 听歌画像 -->
        <template v-if="activeTab === 'profile'">
          <div v-if="profileLoading" class="empty-tip">
            正在生成…
          </div>
          <div v-else-if="!report || (!report.favoriteCount && !report.historyCount)" class="empty-tip">
            还没有足够的听歌数据，多听几首再来看看
          </div>
          <template v-else>
            <div class="hero-row">
              <div class="hero-card">
                <span class="hero-num">{{ report.favoriteCount }}</span>
                <span class="hero-label">收藏歌曲</span>
              </div>
              <div class="hero-card">
                <span class="hero-num">{{ report.historyCount }}</span>
                <span class="hero-label">最近在听</span>
              </div>
              <div class="hero-card">
                <span class="hero-num">{{ report.topGenres.length }}</span>
                <span class="hero-label">曲风种类</span>
              </div>
            </div>

            <section v-if="report.topArtists.length" class="block">
              <h3 class="block-title">
                常听歌手
              </h3>
              <div v-for="(item, index) in report.topArtists" :key="item.name" class="rank-row">
                <span class="rank-no" :class="`no-${index + 1}`">{{ index + 1 }}</span>
                <span class="rank-name">{{ item.name }}</span>
                <div class="bar">
                  <div class="bar-inner" :style="{ width: `${barWidth(item.count, maxArtist)}%` }" />
                </div>
              </div>
            </section>

            <section v-if="report.topGenres.length" class="block">
              <h3 class="block-title">
                曲风分布
              </h3>
              <div v-for="item in report.topGenres" :key="item.name" class="genre-row">
                <div class="genre-head">
                  <span>{{ item.name }}</span>
                  <span class="genre-percent">{{ item.percent }}%</span>
                </div>
                <div class="bar">
                  <div class="bar-inner" :style="{ width: `${Math.max(4, item.percent)}%` }" />
                </div>
              </div>
            </section>

            <section v-if="report.topTags.length" class="block">
              <h3 class="block-title">
                常听标签
              </h3>
              <div class="tag-cloud">
                <span v-for="item in report.topTags" :key="item.name" class="tag">{{ item.name }}</span>
              </div>
            </section>
          </template>
        </template>

        <!-- 年度报告 -->
        <template v-else>
          <div v-if="yearLoading" class="empty-tip">
            正在统计…
          </div>
          <div v-else-if="!yearReport || !yearReport.totalPlays" class="empty-tip">
            今年还没有播放记录，听几首歌再来生成吧
          </div>
          <template v-else>
            <div class="year-hero">
              <p class="year-label">
                {{ yearReport.year }} 年度
              </p>
              <p class="year-total">
                {{ yearReport.totalPlays }}
              </p>
              <p class="year-unit">
                次播放
              </p>
              <div class="year-meta">
                <span>{{ yearReport.songCount }} 首歌</span>
                <span>{{ listenHours }} 小时</span>
                <span>{{ yearReport.activeDays }} 天</span>
                <span>{{ yearReport.favoriteCount }} 次收藏</span>
              </div>
            </div>

            <section class="block">
              <h3 class="block-title">
                月度分布
              </h3>
              <div class="month-chart">
                <div v-for="item in yearReport.months" :key="item.month" class="month-col">
                  <div class="month-bar" :style="{ height: `${monthHeight(item.plays)}%` }" />
                  <span class="month-label">{{ item.month }}</span>
                </div>
              </div>
            </section>

            <section class="block">
              <h3 class="block-title">
                最常听
              </h3>
              <ul class="song-list">
                <li v-for="(song, index) in yearReport.topSongs" :key="song.id" class="song-item">
                  <span class="song-no" :class="{ 'is-top': index < 3 }">{{ index + 1 }}</span>
                  <van-image width="42" height="42" radius="8" fit="cover" :src="song.cover || LOGO_URL">
                    <template #error>
                      <img class="cover-fallback" :src="LOGO_URL" alt="">
                    </template>
                  </van-image>
                  <div class="song-meta">
                    <p class="song-title">
                      {{ song.title }}
                    </p>
                    <p class="song-sub">
                      {{ song.artist }}
                    </p>
                  </div>
                  <span class="song-plays">{{ song.plays }} 次</span>
                </li>
              </ul>
            </section>

            <section v-if="yearReport.topArtists.length" class="block">
              <h3 class="block-title">
                年度歌手
              </h3>
              <div v-for="(item, index) in yearReport.topArtists" :key="item.name" class="rank-row">
                <span class="rank-no" :class="`no-${index + 1}`">{{ index + 1 }}</span>
                <span class="rank-name">{{ item.name }}</span>
                <div class="bar">
                  <div class="bar-inner" :style="{ width: `${barWidth(item.plays, maxYearArtist)}%` }" />
                </div>
              </div>
            </section>

            <section v-if="yearReport.topGenres.length" class="block">
              <h3 class="block-title">
                年度曲风
              </h3>
              <div v-for="item in yearReport.topGenres" :key="item.name" class="genre-row">
                <div class="genre-head">
                  <span>{{ item.name }}</span>
                  <span class="genre-percent">{{ item.percent }}%</span>
                </div>
                <div class="bar">
                  <div class="bar-inner" :style="{ width: `${Math.max(4, item.percent)}%` }" />
                </div>
              </div>
            </section>

            <p class="foot-note">
              统计按天累计，新功能上线后的播放开始计入
            </p>
          </template>
        </template>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { ListenReport, YearReport } from '@/api/music'
import { getListenReport, getYearReport } from '@/api/music'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const LOGO_URL = '/qs.svg'
const TABS = [
  { key: 'profile' as const, label: '听歌画像' },
  { key: 'year' as const, label: '年度报告' },
]

const activeTab = ref<'profile' | 'year'>('profile')
const profileLoading = ref(false)
const yearLoading = ref(false)
const report = ref<ListenReport | null>(null)
const yearReport = ref<YearReport | null>(null)

const headerSub = computed(() =>
  activeTab.value === 'profile'
    ? '由收藏与最近播放聚合而成'
    : `${yearReport.value?.year ?? new Date().getFullYear()} 年度回顾`,
)

/** 条形长度按第一名归一化，第一名占满 */
const maxArtist = computed(() => Math.max(1, ...(report.value?.topArtists.map(item => item.count) || [])))
const maxYearArtist = computed(() => Math.max(1, ...(yearReport.value?.topArtists.map(item => item.plays) || [])))
const maxMonth = computed(() => Math.max(1, ...(yearReport.value?.months.map(item => item.plays) || [])))
/** 累计时长换算成小时，保留一位小数 */
const listenHours = computed(() => {
  const seconds = yearReport.value?.totalSeconds || 0
  return (seconds / 3600).toFixed(1)
})

function barWidth(value: number, max: number) {
  return Math.max(6, Math.round((value / max) * 100))
}

function monthHeight(plays: number) {
  // 最少的月份也留 4% 高度，避免柱子完全消失
  return plays ? Math.max(4, Math.round((plays / maxMonth.value) * 100)) : 0
}

async function loadProfile() {
  if (profileLoading.value)
    return
  profileLoading.value = true
  try {
    report.value = await getListenReport()
  } catch {
    report.value = null
  } finally {
    profileLoading.value = false
  }
}

async function loadYear() {
  if (yearLoading.value || yearReport.value)
    return
  yearLoading.value = true
  try {
    yearReport.value = await getYearReport()
  } catch {
    yearReport.value = null
  } finally {
    yearLoading.value = false
  }
}

/** 切换分段：年度数据按需加载，避免每次打开都多一次统计查询 */
function switchTab(tab: 'profile' | 'year') {
  activeTab.value = tab
  if (tab === 'year')
    void loadYear()
}

/** 打开时总是回到画像并重新拉取，保证收藏 / 播放变化后数据最新 */
watch(() => props.visible, (visible) => {
  if (!visible) {
    yearReport.value = null
    return
  }
  activeTab.value = 'profile'
  void loadProfile()
})
</script>

<style lang="scss" scoped>
.report-popup {
  height: 100%;
  background: transparent;
}

.report-page {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  color: var(--theme-text, #fff);
  background: var(--popup-bg);
}

// 两团氛围光斑：给全屏页一点高级感，但不影响可读性
.ambient {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  opacity: 0.5;
  pointer-events: none;
}

.ambient-a {
  top: -60px;
  left: -40px;
  width: 220px;
  height: 220px;
  background: rgba(120, 140, 255, 0.55);
}

.ambient-b {
  right: -70px;
  bottom: 60px;
  width: 260px;
  height: 260px;
  background: rgba(64, 220, 180, 0.4);
}

.report-header {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 18px 20px 6px;

  .back-btn {
    flex-shrink: 0;
    opacity: 0.75;
    cursor: pointer;
  }

  .header-text {
    flex: 1;
    min-width: 0;
  }

  .header-title {
    margin: 0;
    font-size: 21px;
    font-weight: 600;
    letter-spacing: 0.5px;
    line-height: 28px;
  }

  .header-sub {
    margin: 2px 0 0;
    font-size: 12px;
    opacity: 0.55;
  }

  .vip-chip {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 3px 9px;
    border: 1px solid rgba(242, 201, 125, 0.4);
    border-radius: 999px;
    font-size: 10px;
    color: #f2c97d;
  }
}

.report-tabs {
  position: relative;
  z-index: 1;
  display: flex;
  gap: 8px;
  padding: 10px 20px 4px;

  .tab-btn {
    flex: 1;
    height: 34px;
    border: none;
    border-radius: 999px;
    font-family: inherit;
    font-size: 13px;
    color: inherit;
    background: rgba(128, 128, 128, 0.16);
    opacity: 0.7;
    cursor: pointer;
    transition: background 0.2s, opacity 0.2s;

    &.is-active {
      color: var(--theme-background, #0a0b16);
      background: var(--theme-text, #fff);
      font-weight: 600;
      opacity: 1;
    }
  }
}

.report-scroll {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  padding: 12px 20px 28px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.empty-tip {
  padding: 90px 0;
  font-size: 13px;
  text-align: center;
  opacity: 0.5;
}

.hero-row {
  display: flex;
  gap: 10px;
  margin-bottom: 22px;
}

.hero-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 0;
  border-radius: 16px;
  background: rgba(128, 128, 128, 0.14);
  backdrop-filter: blur(6px);

  .hero-num {
    font-size: 22px;
    font-weight: 600;
  }

  .hero-label {
    font-size: 11px;
    opacity: 0.55;
  }
}

.block {
  margin-bottom: 24px;
}

.block-title {
  margin: 0 0 12px;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 1px;
  opacity: 0.75;
}

.rank-row,
.genre-row {
  margin-bottom: 12px;
}

.rank-row {
  display: flex;
  align-items: center;
  gap: 10px;

  .rank-no {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    font-size: 10px;
    background: rgba(128, 128, 128, 0.2);

    &.no-1 {
      color: #2b1c00;
      background: linear-gradient(135deg, #ffe6a8, #f2c97d);
    }

    &.no-2 {
      color: #1d2433;
      background: linear-gradient(135deg, #e8eef7, #c3cedd);
    }

    &.no-3 {
      color: #2a1608;
      background: linear-gradient(135deg, #f3c39a, #d99b6c);
    }
  }

  .rank-name {
    flex-shrink: 0;
    max-width: 42%;
    overflow: hidden;
    font-size: 13px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}

.bar {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background: rgba(128, 128, 128, 0.2);
  overflow: hidden;
}

.bar-inner {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, rgba(140, 170, 255, 0.95), rgba(96, 220, 190, 0.85));
}

.genre-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 13px;

  .genre-percent {
    opacity: 0.5;
  }
}

.tag-cloud {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  .tag {
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 12px;
    background: rgba(128, 128, 128, 0.18);
  }
}

.year-hero {
  padding: 22px 0 26px;
  text-align: center;

  .year-label {
    margin: 0;
    font-size: 12px;
    letter-spacing: 2px;
    opacity: 0.6;
  }

  .year-total {
    margin: 6px 0 0;
    font-size: 54px;
    font-weight: 700;
    line-height: 1.1;
    background: linear-gradient(135deg, #ffe6a8, #f2c97d 45%, #8cabff);
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
  }

  .year-unit {
    margin: 2px 0 0;
    font-size: 12px;
    opacity: 0.6;
  }

  .year-meta {
    display: flex;
    justify-content: center;
    gap: 14px;
    margin-top: 14px;
    font-size: 12px;
    opacity: 0.65;

    span {
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
    }
  }
}

.month-chart {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 120px;
  padding: 0 2px;
}

.month-col {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
  gap: 6px;

  .month-bar {
    width: 100%;
    max-width: 16px;
    min-height: 2px;
    border-radius: 4px 4px 2px 2px;
    background: linear-gradient(180deg, rgba(150, 180, 255, 0.95), rgba(96, 220, 190, 0.55));
    transition: height 0.3s;
  }

  .month-label {
    font-size: 9px;
    opacity: 0.45;
  }
}

.song-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.song-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;

  .cover-fallback {
    width: 100%;
    height: 100%;
    padding: 10px;
    box-sizing: border-box;
    object-fit: contain;
    background: rgba(128, 128, 128, 0.16);
  }

  .song-no {
    flex-shrink: 0;
    width: 16px;
    font-size: 12px;
    text-align: center;
    opacity: 0.4;

    &.is-top {
      color: #f2c97d;
      opacity: 1;
      font-weight: 600;
    }
  }

  .song-meta {
    flex: 1;
    min-width: 0;
  }

  .song-title {
    margin: 0;
    overflow: hidden;
    font-size: 14px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .song-sub {
    margin: 3px 0 0;
    overflow: hidden;
    font-size: 11px;
    white-space: nowrap;
    text-overflow: ellipsis;
    opacity: 0.5;
  }

  .song-plays {
    flex-shrink: 0;
    font-size: 12px;
    opacity: 0.55;
  }
}

.foot-note {
  margin: 4px 0 0;
  font-size: 11px;
  text-align: center;
  opacity: 0.35;
}
</style>
