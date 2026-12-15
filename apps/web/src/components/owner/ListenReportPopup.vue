<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="report-popup"
    @update:show="emit('update:visible', $event)"
  >
    <div class="report-sheet">
      <div class="report-head">
        <div class="head-text">
          <h3 class="report-title">
            听歌画像
          </h3>
          <p class="report-sub">
            由收藏与最近播放聚合而成
          </p>
        </div>
        <AppIcon name="x" size="18" class="close-btn" @click="emit('update:visible', false)" />
      </div>

      <div v-if="loading" class="report-empty">
        正在生成…
      </div>
      <div v-else-if="!report || (!report.favoriteCount && !report.historyCount)" class="report-empty">
        还没有足够的听歌数据，多听几首再来看看
      </div>
      <div v-else class="report-body">
        <div class="stat-row">
          <div class="stat">
            <span class="stat-num">{{ report.favoriteCount }}</span>
            <span class="stat-label">收藏歌曲</span>
          </div>
          <div class="stat">
            <span class="stat-num">{{ report.historyCount }}</span>
            <span class="stat-label">最近在听</span>
          </div>
          <div class="stat">
            <span class="stat-num">{{ report.topGenres.length }}</span>
            <span class="stat-label">曲风种类</span>
          </div>
        </div>

        <template v-if="report.topArtists.length">
          <h4 class="section-title">
            常听歌手
          </h4>
          <div v-for="(item, index) in report.topArtists" :key="item.name" class="bar-row">
            <span class="bar-rank">{{ index + 1 }}</span>
            <span class="bar-name">{{ item.name }}</span>
            <div class="bar-track">
              <div class="bar-fill" :style="{ width: `${barWidth(item.count, maxArtist)}%` }" />
            </div>
          </div>
        </template>

        <template v-if="report.topGenres.length">
          <h4 class="section-title">
            曲风分布
          </h4>
          <div class="genre-grid">
            <div v-for="item in report.topGenres" :key="item.name" class="genre-cell">
              <div class="genre-head">
                <span class="genre-name">{{ item.name }}</span>
                <span class="genre-percent">{{ item.percent }}%</span>
              </div>
              <div class="bar-track">
                <div class="bar-fill" :style="{ width: `${Math.max(4, item.percent)}%` }" />
              </div>
            </div>
          </div>
        </template>

        <template v-if="report.topTags.length">
          <h4 class="section-title">
            常听标签
          </h4>
          <div class="tag-row">
            <span v-for="item in report.topTags" :key="item.name" class="tag-chip">{{ item.name }}</span>
          </div>
        </template>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { ListenReport } from '@/api/music'
import { getListenReport } from '@/api/music'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const loading = ref(false)
const report = ref<ListenReport | null>(null)

/** 歌手条长度按第一名归一化，第一名占满 */
const maxArtist = computed(() => Math.max(1, ...(report.value?.topArtists.map(item => item.count) || [])))

function barWidth(count: number, max: number) {
  return Math.max(6, Math.round((count / max) * 100))
}

/** 每次打开都重新拉取，保证收藏 / 播放变化后数据是最新的 */
watch(() => props.visible, (visible) => {
  if (!visible)
    return
  loading.value = true
  getListenReport().then((data) => {
    report.value = data
  }).catch(() => {
    report.value = null
  }).finally(() => {
    loading.value = false
  })
})
</script>

<style lang="scss" scoped>
.report-popup {
  background: var(--popup-bg-raised);
}

.report-sheet {
  display: flex;
  flex-direction: column;
  max-height: 76vh;
  padding: 18px 20px 24px;
  box-sizing: border-box;
  color: var(--theme-text, #fff);
}

.report-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex-shrink: 0;

  .head-text {
    flex: 1;
    min-width: 0;
  }

  .report-title {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    line-height: 24px;
  }

  .report-sub {
    margin: 4px 0 0;
    font-size: 12px;
    opacity: 0.55;
  }

  .close-btn {
    flex-shrink: 0;
    margin-top: 2px;
    opacity: 0.5;
    cursor: pointer;
  }
}

.report-empty {
  padding: 56px 0;
  font-size: 13px;
  text-align: center;
  opacity: 0.5;
}

.report-body {
  flex: 1;
  min-height: 0;
  margin-top: 16px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.stat-row {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;

  .stat {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 14px 0;
    border-radius: 14px;
    background: rgba(128, 128, 128, 0.14);
  }

  .stat-num {
    font-size: 20px;
    font-weight: 600;
  }

  .stat-label {
    font-size: 11px;
    opacity: 0.55;
  }
}

.section-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 500;
  opacity: 0.75;

  &:not(:first-child) {
    margin-top: 20px;
  }
}

.bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;

  .bar-rank {
    flex-shrink: 0;
    width: 16px;
    font-size: 12px;
    text-align: center;
    opacity: 0.4;
  }

  .bar-name {
    flex-shrink: 0;
    max-width: 40%;
    overflow: hidden;
    font-size: 13px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}

.bar-track {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background: rgba(128, 128, 128, 0.2);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, rgba(53, 196, 106, 0.9), rgba(53, 196, 106, 0.55));
}

.genre-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .genre-head {
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
    font-size: 13px;
  }

  .genre-name {
    opacity: 0.8;
  }

  .genre-percent {
    opacity: 0.5;
  }
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  .tag-chip {
    padding: 5px 12px;
    border-radius: 999px;
    font-size: 12px;
    background: rgba(128, 128, 128, 0.18);
  }
}
</style>
