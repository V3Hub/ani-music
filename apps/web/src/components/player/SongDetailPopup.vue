<template>
  <van-popup
    :show="visible"
    position="bottom"
    round
    teleport="body"
    class="song-detail-popup"
    @update:show="emit('update:visible', $event)"
    @closed="resetDrag"
  >
    <div
      class="detail-sheet"
      :style="dragStyle"
      v-on="dragHandlers"
    >
      <div class="sheet-handle" />

      <template v-if="song">
        <div class="detail-head">
          <img class="cover" :src="song.pic || LOGO_URL" alt="">
          <div class="head-meta">
            <div class="title">
              {{ song.title }}
            </div>
            <div class="singer">
              {{ song.singer || '未知歌手' }}
            </div>
            <div class="tags">
              <span v-if="song.sourceName" class="tag">{{ song.sourceName }}</span>
              <span v-if="song.unavailable" class="tag is-warn">播放源已停用</span>
            </div>
          </div>
        </div>

        <ul class="detail-list">
          <li v-for="row in rows" :key="row.label">
            <span class="label">{{ row.label }}</span>
            <span class="value">{{ row.value }}</span>
          </li>
        </ul>

        <div v-if="lyricText" class="lyric-block">
          <div class="lyric-title">歌词</div>
          <pre class="lyric-body">{{ lyricText }}</pre>
        </div>
      </template>

      <p v-else class="empty-tip">
        没有可展示的歌曲信息
      </p>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import type { SongStats } from '@/api/music'
import { getSongDetail, getSongLyric, getSongStats } from '@/api/music'
import { useSwipeDownClose } from '@/composables/useSwipeDownClose'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  visible: boolean
  song: Song | null
}>()

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const LOGO_URL = '/qs.svg'

/** 下滑关闭：仅当详情内容滚动到顶部时才接管手势，避免与内部滚动冲突 */
const {
  dragStyle,
  handlers: dragHandlers,
  reset: resetDrag,
} = useSwipeDownClose({
  onClose: () => emit('update:visible', false),
  threshold: 90,
  lockDirection: true,
  canStart: (event) => {
    const el = event.currentTarget as HTMLElement | null
    return !el || el.scrollTop <= 0
  },
})

/** 展示用数据：先用列表项占位，详情接口返回后覆盖 */
const detail = ref<Song | null>(null)
/** 互动统计与歌词分别来自独立接口，打开时按需拉取 */
const stats = ref<SongStats | null>(null)
const lyric = ref('')

watch([() => props.visible, () => props.song?.id], async ([visible]) => {
  if (!visible)
    return
  detail.value = props.song ? { ...props.song } : null
  stats.value = null
  lyric.value = ''
  if (!props.song?.id)
    return
  const [meta, statResult, lyricText] = await Promise.all([
    getSongDetail(props.song.id).catch(() => null),
    getSongStats(props.song.id).catch(() => null),
    getSongLyric(props.song.id).catch(() => ''),
  ])
  if (meta)
    detail.value = meta
  stats.value = statResult
  lyric.value = lyricText
}, { immediate: true })

const song = computed(() => detail.value)

function formatDuration(sec?: number) {
  const total = Math.max(0, Math.round(Number(sec) || 0))
  if (!total)
    return '未知'
  return `${Math.floor(total / 60)} 分 ${String(total % 60).padStart(2, '0')} 秒`
}

/** 详情字段：尽量把歌曲元信息完整展示出来 */
const rows = computed(() => {
  const item = song.value
  if (!item)
    return []
  const source = item.sourceName
    ? `${item.sourceName}${item.source ? `（${item.source}）` : ''}`
    : (item.source || '未知')
  return [
    { label: '歌曲 ID', value: String(item.id) },
    { label: '歌手', value: item.singer || '未知' },
    { label: '专辑', value: item.album || '未知' },
    { label: '曲风', value: item.genre || '未标注' },
    { label: '时长', value: formatDuration(item.duration) },
    { label: '发行时间', value: item.releaseTime || '未知' },
    { label: '入库时间', value: item.createTime || '未知' },
    { label: '播放源', value: source },
    { label: '听过人数', value: `${stats.value?.listenerCount ?? 0} 人` },
    { label: '被分享', value: `${stats.value?.shareCount ?? 0} 次` },
    { label: '收藏数', value: String(item.favoriteCount ?? 0) },
    { label: '评论数', value: String(stats.value?.commentCount ?? 0) },
    { label: '收录歌单', value: `${stats.value?.playlistCount ?? 0} 个` },
    { label: '主题色', value: item.themeColor || '未取色' },
  ]
})

const lyricText = computed(() => lyric.value.trim())
</script>

<style lang="scss" scoped>
.song-detail-popup {
  background: transparent !important;
}

.detail-sheet {
  max-height: 78vh;
  overflow-y: auto;
  padding: 12px 20px 24px;
  color: var(--theme-text, #fff);
  background: var(--popup-bg-raised);
  border-radius: inherit;
  touch-action: pan-y;
}

.sheet-handle {
  width: 40px;
  height: 4px;
  margin: 0 auto 14px;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.3;
}

.detail-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);

  .cover {
    width: 72px;
    height: 72px;
    flex-shrink: 0;
    border-radius: 10px;
    object-fit: cover;
    background: rgba(128, 128, 128, 0.16);
  }

  .head-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .title {
    font-size: 17px;
    font-weight: 600;
    line-height: 1.35;
  }

  .singer {
    font-size: 12.5px;
    opacity: 0.55;
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tag {
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(128, 128, 128, 0.18);
    font-size: 10.5px;
    white-space: nowrap;

    &.is-warn {
      color: #ffb0a3;
      background: rgba(238, 77, 56, 0.16);
    }
  }
}

.detail-list {
  margin: 0;
  padding: 8px 0 0;
  list-style: none;

  li {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    padding: 11px 0;
    border-bottom: 1px solid rgba(128, 128, 128, 0.1);
    font-size: 13px;

    &:last-child {
      border-bottom: 0;
    }
  }

  .label {
    flex-shrink: 0;
    width: 72px;
    opacity: 0.45;
  }

  .value {
    flex: 1;
    min-width: 0;
    word-break: break-all;
  }
}

.lyric-block {
  margin-top: 10px;

  .lyric-title {
    margin-bottom: 8px;
    font-size: 12px;
    opacity: 0.45;
  }

  .lyric-body {
    margin: 0;
    max-height: 180px;
    overflow-y: auto;
    padding: 12px;
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.1);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.7;
    white-space: pre-wrap;
    word-break: break-word;
    opacity: 0.85;
  }
}

.empty-tip {
  padding: 40px 0;
  text-align: center;
  font-size: 12px;
  opacity: 0.4;
}
</style>
