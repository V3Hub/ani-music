<template>
  <van-popup
    v-model:show="visible"
    position="right"
    :style="{ width: '100%', height: '100%' }"
    class="search-popup"
    :close-on-click-overlay="false"
    @closed="reset"
  >
    <div class="search-wrap" :style="swipeStyle" v-on="handlers">
      <div class="search-header">
        <div class="search-input-wrap">
          <AppIcon name="magnifying-glass" size="16" class="search-icon" />
          <form action="#" @submit.prevent="submitSearch()">
            <input
              v-model="keyword"
              type="search"
              class="search-input"
              placeholder="搜索歌曲、歌手"
              maxlength="20"
              enterkeyhint="search"
              autofocus
            >
          </form>
          <AppIcon
            v-if="keyword"
            name="x-circle-fill"
            size="16"
            class="clear-icon"
            @click="keyword = ''"
          />
        </div>
        <span class="cancel-btn" @click="closeSearch">取消</span>
      </div>

      <div class="search-body" @scroll="onBodyScroll">
        <template v-if="!state.searched && !keyword.trim()">
          <div v-if="history.length" class="keyword-section">
            <div class="section-head">
              <span>搜索历史</span>
              <button type="button" class="section-action" title="清空历史" @click="clearHistory">
                <AppIcon name="trash" :size="14" />
              </button>
            </div>
            <div class="keyword-list">
              <button
                v-for="kw in history"
                :key="kw"
                type="button"
                class="keyword-chip"
                @click="searchWith(kw)"
              >
                {{ kw }}
                <AppIcon name="x" :size="12" class="chip-close" @click.stop="removeHistory(kw)" />
              </button>
            </div>
          </div>

          <div v-if="hotKeywords.length" class="keyword-section">
            <div class="section-head">
              <span>热门搜索</span>
            </div>
            <div class="keyword-list">
              <button
                v-for="(kw, index) in hotKeywords"
                :key="kw"
                type="button"
                class="keyword-chip"
                @click="searchWith(kw)"
              >
                <span class="chip-rank" :class="{ 'is-top': index < 3 }">{{ index + 1 }}</span>
                {{ kw }}
              </button>
            </div>
          </div>

          <div v-if="!history.length && !hotKeywords.length" class="empty-tip guide-tip">
            <AppIcon name="music-notes" size="40" class="guide-icon" />
            <div class="guide-text">输入关键词开始搜索</div>
          </div>
        </template>
        <van-loading v-else-if="state.loading" size="24px" vertical color="var(--theme-text)" class="center-loader">
          加载中...
        </van-loading>
        <div v-else-if="!state.resultList.length" class="empty-tip">
          <AppIcon name="magnifying-glass" size="36" class="guide-icon" />
          <div>没有相关歌曲</div>
        </div>
        <ul v-else class="song-list">
          <li
            v-for="song in state.resultList"
            :key="song.id"
            class="song-row"
            :class="{ 'is-current': isSongPlaying(song) }"
            @click="addSongToQueue(song)"
          >
            <div class="row-cover">
              <div
                v-if="isSongPlaying(song)"
                class="wave-overlay"
              >
                <WaveBox :playing="player.isPlaying" />
              </div>
              <van-image width="52" height="52" fit="cover" :src="song.pic ?? LOGO_URL">
                <template #error>
                  <img class="cover-fallback" :src="LOGO_URL" alt="">
                </template>
              </van-image>
            </div>
            <div class="row-main">
              <div class="row-title">{{ song.title }}</div>
              <div class="row-sub">
                {{ song.singer }}
                <template v-if="song.album"> · {{ song.album }}</template>
              </div>
            </div>
            <div class="row-actions">
              <van-loading
                v-if="state.addingId === song.id"
                size="18"
                color="var(--theme-text)"
              />
              <button
                v-else
                type="button"
                class="more-btn"
                title="更多操作"
                @click.stop="toggleMenu($event, song)"
              >
                <!-- 竖向三点图标，跟随主题文字色 -->
                <AppIcon name="dots-three-vertical" :size="16" />
              </button>
            </div>
          </li>
          <li v-if="state.loadingMore" class="load-more-tip">
            <van-loading size="16" color="var(--theme-text)" />
            <span>加载中...</span>
          </li>
          <li v-else-if="state.hasMore" class="load-more-tip">
            上拉加载更多
          </li>
        </ul>
      </div>
    </div>
  </van-popup>

  <!-- 每行的竖向操作菜单：播放 / 加入歌单，teleport 到 body 避免被列表滚动区域裁剪 -->
  <teleport to="body">
    <div v-if="menuVisible" class="row-menu-mask" @click="closeMenu" />
    <div v-if="menuVisible" class="row-menu" :style="menuStyle">
      <button type="button" class="menu-item" @click="onMenuPlay">
        <AppIcon name="play-circle" size="16" />
        <span>播放</span>
      </button>
      <button type="button" class="menu-item" @click="onMenuAddToPlaylist">
        <AppIcon name="plus" size="16" />
        <span>加入歌单</span>
      </button>
    </div>
  </teleport>
</template>

<script setup lang="ts">
import type { Song } from '@/types/music'
import { useSongSearch } from '@/composables/player/useSongSearch'
import { usePlayerStore } from '@/stores/player'
import { useSwipeClose } from '@/composables/useSwipeClose'
import WaveBox from '@/components/waveBox/WaveBox.vue'
import { ref, watch } from 'vue'

const emit = defineEmits<{
  /** 加入歌单：可能是尚未入库的搜索结果，上层确认歌单时再确保注册 */
  (e: 'addToPlaylist', song: Song): void
}>()

const LOGO_URL = '/qs.svg'

/** 竖向操作菜单的宽度（用于靠右对齐定位） */
const MENU_WIDTH = 132
/** 菜单高度估算：两个选项 + 内边距，用于下方空间不足时向上弹出 */
const MENU_HEIGHT = 96

const keyword = defineModel<string>('keyword', { required: true })
const visible = defineModel<boolean>('visible', { required: true })

const player = usePlayerStore()
const { state, history, hotKeywords, submitSearch, loadMore, addSongToQueue, warmUpSong, isSongPlaying, closeSearch, searchWith, removeHistory, clearHistory } = useSongSearch(keyword, visible)

/** 行操作菜单：当前展开的歌曲与定位 */
const menuVisible = ref(false)
const menuSong = ref<Song | null>(null)
const menuStyle = ref<Record<string, string>>({})

/** 打开/收起某一行的竖向菜单，位置贴着触发按钮，下方空间不足时向上弹 */
function toggleMenu(event: MouseEvent, song: Song) {
  if (menuVisible.value && menuSong.value?.id === song.id) {
    closeMenu()
    return
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const left = Math.min(Math.max(8, rect.right - MENU_WIDTH), window.innerWidth - MENU_WIDTH - 8)
  const top = window.innerHeight - rect.bottom < MENU_HEIGHT + 12
    ? rect.top - MENU_HEIGHT - 6
    : rect.bottom + 6
  menuSong.value = song
  menuStyle.value = { top: `${top}px`, left: `${left}px` }
  menuVisible.value = true
}

function closeMenu() {
  menuVisible.value = false
  menuSong.value = null
}

/** 结果区滚动：收起行菜单，接近底部时自动加载下一页 */
function onBodyScroll(event: Event) {
  closeMenu()
  const el = event.target as HTMLElement | null
  if (!el || state.loadingMore || !state.hasMore)
    return
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 80)
    void loadMore()
}

/** 菜单「播放」：和点击整行一致 */
function onMenuPlay() {
  const song = menuSong.value
  closeMenu()
  if (song)
    addSongToQueue(song)
}

/** 菜单「加入歌单」：立即打开歌单选择弹层，真实歌曲在后台注册入库 */
function onMenuAddToPlaylist() {
  const song = menuSong.value
  closeMenu()
  if (!song)
    return
  warmUpSong(song)
  emit('addToPlaylist', song)
}

/** 搜索弹窗关闭时收起菜单，避免菜单残留在页面上 */
watch(visible, (val) => {
  if (!val)
    closeMenu()
})

const { swipeStyle, handlers, reset } = useSwipeClose(closeSearch)
</script>

<style lang="scss" scoped>
.search-popup {
  background: transparent !important;
}

.search-wrap {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  color: var(--theme-text, #fff);
  background: var(--popup-bg);
  touch-action: pan-y;
}

.search-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px 12px;

  .search-input-wrap {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    height: 36px;
    border-radius: 18px;
    background: rgba(128, 128, 128, 0.14);

    .search-icon {
      flex-shrink: 0;
      opacity: 0.6;
    }

    form {
      flex: 1;
      display: flex;
    }

    .search-input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      background: transparent;
      color: var(--theme-text, #fff);
      font-size: 14px;

      &::placeholder {
        opacity: 0.45;
      }

      &::-webkit-search-cancel-button {
        -webkit-appearance: none;
        appearance: none;
      }
    }

    .clear-icon {
      flex-shrink: 0;
      opacity: 0.55;
      cursor: pointer;
    }
  }

  .cancel-btn {
    flex-shrink: 0;
    font-size: 14px;
    opacity: 0.75;
    cursor: pointer;
  }
}

.search-body {
  flex: 1;
  overflow-y: auto;
}

.center-loader {
  display: flex;
  justify-content: center;
  padding-top: 80px;
}

.empty-tip {
  text-align: center;
  padding: 60px 20px;
  font-size: 14px;
  opacity: 0.4;

  .guide-icon {
    margin-bottom: 12px;
    opacity: 0.35;
  }
}

.guide-tip {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-top: 120px;
  opacity: 0.5;

  .guide-text {
    margin-top: 4px;
    font-size: 14px;
  }
}

/* 搜索历史 / 热门搜索 */
.keyword-section {
  padding: 16px 16px 0;

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    font-size: 13px;
    opacity: 0.6;
  }

  .section-action {
    display: flex;
    padding: 4px;
    border: none;
    background: transparent;
    color: inherit;
    opacity: 0.7;
    cursor: pointer;
  }

  .keyword-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .keyword-chip {
    display: flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 7px 12px;
    border: none;
    border-radius: 999px;
    font-size: 13px;
    color: inherit;
    background: rgba(128, 128, 128, 0.16);
    cursor: pointer;

    &:active {
      background: rgba(128, 128, 128, 0.26);
    }
  }

  .chip-close {
    opacity: 0.45;
  }

  .chip-rank {
    font-size: 11px;
    font-weight: 600;
    opacity: 0.45;

    &.is-top {
      color: #35c46a;
      opacity: 1;
    }
  }
}

.song-list {
  list-style: none;
  margin: 0;
  padding: 4px 8px 24px;
}

.load-more-tip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 0;
  font-size: 12px;
  opacity: 0.45;
}

.song-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 10px;
  cursor: pointer;
  transition: background 0.12s;

  &:active {
    background: rgba(128, 128, 128, 0.12);
  }

  &.is-current .row-title {
    color: #35c46a;
  }

  .row-cover {
    position: relative;
    flex-shrink: 0;
    width: 52px;
    height: 52px;
    border-radius: 8px;
    overflow: hidden;
    background: rgba(128, 128, 128, 0.18);

    .wave-overlay {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      z-index: 2;
    }

    img,
    .van-image {
      border-radius: 8px;
    }
  }

  .cover-fallback {
    width: 100%;
    height: 100%;
    object-fit: contain;
    padding: 8px;
    background: rgba(128, 128, 128, 0.14);
    box-sizing: border-box;
  }

  .row-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .row-title {
    overflow: hidden;
    font-size: 15px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--theme-text, #fff);
  }

  .row-sub {
    overflow: hidden;
    font-size: 12px;
    white-space: nowrap;
    text-overflow: ellipsis;
    opacity: 0.5;
  }

  .row-actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    min-width: 30px;
    justify-content: flex-end;
  }

  .more-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: none;
    border-radius: 50%;
    color: var(--theme-text, #fff);
    background: transparent;
    opacity: 0.55;
    cursor: pointer;

    &:active {
      opacity: 1;
      background: rgba(128, 128, 128, 0.18);
    }
  }
}

/* 行操作菜单：跟随主题色的竖向列表，浮在搜索弹层之上 */
.row-menu-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: transparent;
}

.row-menu {
  position: fixed;
  z-index: 3001;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 132px;
  padding: 6px;
  box-sizing: border-box;
  border-radius: 12px;
  color: var(--theme-text, #fff);
  background: var(--popup-bg-raised);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);

  .menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: none;
    border-radius: 8px;
    color: inherit;
    font-size: 14px;
    text-align: left;
    background: transparent;
    cursor: pointer;

    &:active {
      background: rgba(128, 128, 128, 0.2);
    }
  }
}
</style>
