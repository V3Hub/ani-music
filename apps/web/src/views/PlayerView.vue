<template>
  <div class="player-layout" v-on="layoutSwipeHandlers">
    <!-- 背景层：PlayerStage 独立一层，absolute 铺满整个屏幕含安全区 -->
    <ListeningModeSidebar
      :current-mode="currentMode"
      :width="sidebarWidth"
      :dragging="dragging"
      :playing="player.isPlaying && player.canplay"
      :mode-list="modeList"
      :scene-list="sceneList"
      @update:current-mode="onSelectMode"
      @close="toggleSidebar"
    />
    <div class="player-stage-container">
      <PlayerStage
        v-show="currentTab === 'music'"
        class="player-stage-absolute"
        :favorite-songs="favoriteSongs"
        :share-counts="shareCounts"
        :comment-counts="commentCounts"
        :song-tags="songTags"
        @favorite="onFavorite"
        @share="onShareSong"
        @open-comment="onOpenComment"
        @open-queue="queueVisible = true"
        @open-tags="onOpenSongTags"
      />
      <!-- 前景层：工具栏 + 底栏，z-index 高于 PlayerStage -->
      <div v-show="currentTab === 'music'" class="player-main">
        <div class="main-content">
          <PlayerToolbar
            :mode-name="currentModeName"
            @toggle-sidebar="toggleSidebar"
            @open-search="searchVisible = true"
          />
        </div>
      </div>

      <OwnerPanel
        v-if="currentTab === 'owner'"
        :class="tabEnterClass"
        :user-token="userToken"
        :logged-in="!!profileStore.username"
        :nickname="profileStore.nickname"
        :avatar="profileStore.avatar"
        :playlists="playlists"
        :play-history="playHistory"
        :favorite-songs="favoriteSongs"
        :playing-playlist="playingPlaylist"
        :is-playing="player.isPlaying"
        :listen-time="listenTimeText"
        @open-favorite="onOpenFavorite"
        @open-history="onOpenHistory"
        @open-playlist="onOpenPlaylist"
        @create-playlist="createVisible = true"
        @open-settings="openSettings"
        @open-notifications="router.push('/notifications')"
        @open-login="router.push('/login')"
        @open-account="router.push('/account')"
        @open-vip="router.push('/vip')"
        @open-report="onOpenReport"
        @import-playlist="onOpenImportPlaylist"
      />

      <DiscoverPanel
        v-if="currentTab === 'discover'"
        :class="tabEnterClass"
        :items="discoverPlaylists"
        :playing-playlist="playingPlaylist"
        :is-playing="player.isPlaying"
        @open="onOpenDiscover"
        @open-daily="onOpenDaily"
        @open-rank="onOpenRank"
      />

      <WelfarePanel v-if="currentTab === 'benefit'" :class="tabEnterClass" />

      <WishPanel v-if="currentTab === 'wish'" :class="tabEnterClass" />

      <div class="bottom-bar">
        <PlayerBottomNav
          :nav-items="navList"
          :current-tab="currentTab"
          :is-playing="player.isPlaying"
          :can-play="!!player.currentSong?.id && player.canplay"
          :cover="player.currentSong?.pic ?? ''"
          @navigate="onNavigate"
          @toggle-playback="togglePlayback"
        />
      </div>
    </div>
    <SongSearchPopup
      v-model:keyword="keyword"
      v-model:visible="searchVisible"
      @add-to-playlist="onSearchAddToPlaylist"
    />

    <PlaybackQueuePopup
      v-model:visible="queueVisible"
      :play-mode="playMode"
      :queue-source="queueSourceText"
      :show-playlist-card="!!queuePlaylistForCard"
      @toggle-play-mode="togglePlayMode"
      @share="onShareSong(player.currentSong)"
      @lyric-card="onShareLyricCard"
      @playlist-card="onOpenQueuePlaylistCard"
      @similar-radio="onStartSimilarRadio"
      @download="onDownloadCurrent"
      @remove-song="removeSong"
      @open-add-to-playlist="openAddToPlaylistFromQueue"
      @open-detail="onOpenCurrentSongDetail"
      @more="onOpenQueueSongActions"
    />

    <PlaylistDetailDrawer
      ref="drawerRef"
      :active-playlist="activePlaylist"
      :active-songs="activeSongs"
      :is-owner="activePlaylistIsOwner"
      :subscribed="activePlaylistSubscribed"
      @more="onOpenSongActions"
      @delete-song="onDeleteSongFromPlaylist"
      @delete-playlist="deletePlaylist"
      @add-sub-playlist="savePlaylist"
      @remove-sub-playlist="removeSavedPlaylist"
      @sorted="onSongsSorted"
      @playlist-updated="applyPlaylistInfo"
    />

    <PlayerSettingsPopup
      v-model:visible="settingsVisible"
      v-model:picker-visible="pickerVisible"
      v-model:sleep-visible="sleepVisible"
      :source-label="currentSourceLabel"
      :source-options="sourceOptions"
      :current-source="source"
      :sleep-label="sleepLabel"
      :sleep-minutes="sleepMinutes"
      :logged-in="!!profileStore.username"
      :is-admin="profileStore.isAdmin"
      :accounts="userStore.savedAccounts"
      :current-user-id="profileStore.id"
      @confirm-source="confirmSource"
      @set-sleep-timer="setSleepTimer"
      @logout="handleLogout"
      @switch-account="handleSwitchAccount"
      @remove-account="handleRemoveAccount"
      @add-account="handleAddAccount"
      @about="openAbout"
      @admin-review="openAdminReview"
      @admin-error-logs="openAdminErrorLogs"
      @admin-song-tags="openAdminSongTags"
      @admin-messages="openAdminMessages"
      @admin-users="openAdminUsers"
      @admin-sessions="openAdminSessions"
      @admin-user-analysis="openAdminUserAnalysis"
      @admin-usage="openAdminUsage"
      @admin-user-reports="openAdminUserReports"
      @admin-ip-blacklist="openAdminIpBlacklist"
      @admin-song-sources="openAdminSongSources"
      @contact-admin="contactAdminVisible = true"
    />

    <CreatePlaylistPopup v-model:visible="createVisible" :submitting="creatingPlaylist" @submit="onCreatePlaylist" />

    <ImportPlaylistPopup v-model:visible="importVisible" @imported="onPlaylistImported" />

    <ListenReportPopup v-model:visible="reportVisible" />

    <ContactAdminSheet v-model:visible="contactAdminVisible" />

    <SongActionSheet
      v-model:visible="songActionVisible"
      :song="actionSong"
      :is-favorite="actionSong ? isFavoriteSong(actionSong) : false"
      :can-delete="canDeleteActionSong"
      @favorite="onActionFavorite"
      @add-to-playlist="addToPlaylistVisible = true"
      @similar="onActionSimilar"
      @share="onActionShare"
      @detail="onOpenSongDetail"
      @download="onActionDownload"
      @delete="onActionDelete"
    />

    <SongDetailPopup v-model:visible="songDetailVisible" :song="songDetail" />

    <LyricCardPopup
      v-model:visible="lyricCardVisible"
      :song="player.currentSong"
      :current-time="player.currentTime"
    />

    <PlaylistCardPopup
      v-model:visible="playlistCardVisible"
      :playlist="queuePlaylistForCard"
      :songs="player.playList"
    />

    <SongTagPopup
      v-model:visible="tagVisible"
      :song="tagSong"
      @tags-change="onSongTagsChange"
    />

    <AddToPlaylistSheet
      v-model:visible="addToPlaylistVisible"
      :playlists="playlists"
      :favorite-count="favoriteSongs.length"
      :favorite-cover="favoriteSongs[0]?.pic"
      @select="onSelectPlaylistTarget"
      @create="onCreatePlaylistFromSheet"
    />

    <SongCommentPopup
      v-model:visible="commentVisible"
      :song="commentSong"
      @count-change="onCommentCountChange"
    />

    <WelcomeVipDialog />
  </div>
</template>

<script setup lang="ts">
import type { PlaylistItem, Song } from '@/types/music'
import type { SongTagItem } from '@/types/songTag'
import type { RankType } from '@/api/music'
import { addSongToFavorite, fetchSongs, getDailyRecommend, getFavoriteList, getPlaylistInfo, getRankList, getRecommendList, getSimilarSongs, getSongCommentCount, getSongDetail, getSongShareCount, removeSongFromFavorite, reportPlayDuration, resolveShareToken } from '@/api/music'
import { getSongTags } from '@/api/song-tag'
import { ensureAutoToken } from '@/api/user'
import { PlaylistSource } from '@/constants/playlist'
import { showToast } from 'vant'
import { useListeningMode } from '@/composables/player/useListeningMode'
import { usePlaybackControl } from '@/composables/player/usePlaybackControl'
import { usePlaylistDiscovery } from '@/composables/player/usePlaylistDiscovery'
import { toUserToken } from '@/utils/user-token'
import { usePlaylistLibrary } from '@/composables/player/usePlaylistLibrary'
import { usePlayQueue } from '@/composables/player/usePlayQueue'
import { PLAYER_TABS, usePlayerNavigation } from '@/composables/player/usePlayerNavigation'
import { isPendingSearchSong, resolveSearchSong } from '@/composables/player/useSongSearch'
import { usePlaybackSource } from '@/composables/player/usePlaybackSource'
import { useListenTimeStat } from '@/composables/useListenTimeStat'
import { usePlayerSkin } from '@/composables/usePlayerSkin'
import { setThemeOverride } from '@/services/theme-color'
import { usePlayerStore } from '@/stores/player'
import { useUserStore } from '@/stores/user'
import { useUserProfileStore } from '@/stores/userProfile'
import { LOGIN_RETURN_OWNER_KEY } from '@/constants/auth'
import { PLAYER_RETURN_TAB_KEY, SETTINGS_RETURN_KEY } from '@/constants/player-ui'
import { downloadSong } from '@/utils/download'
import { shareSong } from '@/utils/share'
import { play, next, prev, seek } from '@/services/audio-player'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import DiscoverPanel from '@/components/discover/DiscoverPanel.vue'
import ListeningModeSidebar from '@/components/player/ListeningModeSidebar.vue'
import PlaybackQueuePopup from '@/components/player/PlaybackQueuePopup.vue'
import LyricCardPopup from '@/components/player/LyricCardPopup.vue'
import PlaylistCardPopup from '@/components/playlist/PlaylistCardPopup.vue'
import PlayerBottomNav from '@/components/player/PlayerBottomNav.vue'
import PlayerSettingsPopup from '@/components/player/PlayerSettingsPopup.vue'
import PlayerStage from '@/components/player/PlayerStage.vue'
import PlayerToolbar from '@/components/player/PlayerToolbar.vue'
import SongSearchPopup from '@/components/player/SongSearchPopup.vue'
import SongCommentPopup from '@/components/player/SongCommentPopup.vue'
import PlaylistDetailDrawer from '@/components/playlist/PlaylistDetailDrawer.vue'
import ContactAdminSheet from '@/components/settings/ContactAdminSheet.vue'
import CreatePlaylistPopup from '@/components/playlist/CreatePlaylistPopup.vue'
import ImportPlaylistPopup from '@/components/playlist/ImportPlaylistPopup.vue'
import SongActionSheet from '@/components/playlist/SongActionSheet.vue'
import SongDetailPopup from '@/components/player/SongDetailPopup.vue'
import SongTagPopup from '@/components/playlist/SongTagPopup.vue'
import AddToPlaylistSheet from '@/components/playlist/AddToPlaylistSheet.vue'
import OwnerPanel from '@/components/owner/OwnerPanel.vue'
import ListenReportPopup from '@/components/owner/ListenReportPopup.vue'
import WelfarePanel from '@/components/welfare/WelfarePanel.vue'
import WishPanel from '@/components/wish/WishPanel.vue'
import WelcomeVipDialog from '@/components/common/WelcomeVipDialog.vue'

const player = usePlayerStore()
/** 播放页皮肤：仅影响背景氛围层 */
const { skin } = usePlayerSkin()
// 皮肤可固定底色与高亮色（如黑金：纯黑底 + 金色），未配置时继续跟随封面取色
watch(
  () => skin.value,
  (current) => {
    setThemeOverride(
      current.background && current.primary
        ? { background: current.background, primary: current.primary }
        : null,
    )
    // 黑金皮肤在根节点打标，供播放器按钮、歌词、标签等做金色强调
    document.documentElement.classList.toggle('player-skin-noir', current.id === 'noir')
  },
  { immediate: true },
)
// 离开播放页恢复正常跟随封面的取色，避免皮肤覆盖色带到其它页面
onUnmounted(() => {
  setThemeOverride(null)
  document.documentElement.classList.remove('player-skin-noir')
})
const router = useRouter()
const userStore = useUserStore()
const profileStore = useUserProfileStore()
const {
  settingsVisible,
  pickerVisible,
  source,
  sourceOptions,
  currentSourceLabel,
  openSettings,
  confirmSource,
  sleepLabel,
  sleepMinutes,
  setSleepTimer,
} = usePlaybackSource()

/** 退出登录：真实退出账号，同时立即分配游客身份，进登录页后无需再手动点「以游客身份继续」 */
async function handleLogout() {
  settingsVisible.value = false
  userStore.setLoggedOut(true)
  userStore.clearToken()
  profileStore.applyProfile(null)
  // 先换取游客 token；失败也不阻塞跳转，登录页仍可手动进入游客
  await ensureAutoToken({ asGuest: true }).catch(() => null)
  // 整页重载会重建全部内存状态（歌单、队列、资料等）
  window.location.replace('/login')
}

/** 从历史账号列表中删除账号 */
function handleRemoveAccount(userId: string) {
  userStore.removeAccount(userId)
}

/** 切换到历史账号：先验证 token 是否有效，失效则清除并去登录页 */
/** 切换账号：历史账号不再静默登录，跳登录页回填用户名，需重新输入密码 */
function handleSwitchAccount(userId: string) {
  const account = userStore.savedAccounts.find(a => a.userId === userId)
  settingsVisible.value = false
  sessionStorage.setItem(LOGIN_RETURN_OWNER_KEY, '1')
  router.push({ path: '/login', query: account ? { account: account.username } : undefined })
}

/** 添加新账号：跳转登录页 */
function handleAddAccount() {
  settingsVisible.value = false
  sessionStorage.setItem(LOGIN_RETURN_OWNER_KEY, '1')
  router.push('/login')
}

/** 从设置弹框跳转其他页面：先收起弹层并打标记，返回播放页时自动重新打开 */
function leaveSettingsFor(path: string) {
  sessionStorage.setItem(SETTINGS_RETURN_KEY, '1')
  settingsVisible.value = false
  router.push(path)
}

/** 打开关于页：先收起设置弹层，返回时回到播放页 */
function openAbout() {
  leaveSettingsFor('/about')
}

/** 打开注册审批页（仅管理员可见入口，接口侧仍有权限校验） */
function openAdminReview() {
  leaveSettingsFor('/admin/review')
}

/** 打开错误日志页（仅管理员可见入口，接口侧仍有权限校验） */
function openAdminErrorLogs() {
  leaveSettingsFor('/admin/error-logs')
}

/** 打开举报管理页（仅管理员可见入口，接口侧仍有权限校验） */
function openAdminUserReports() {
  leaveSettingsFor('/admin/user-reports')
}

const drawerRef = ref<InstanceType<typeof PlaylistDetailDrawer>>()
const searchVisible = ref(false)
const queueVisible = ref(false)
const createVisible = ref(false)
const creatingPlaylist = ref(false)
const songActionVisible = ref(false)
const addToPlaylistVisible = ref(false)
const actionSong = ref<Song | null>(null)
/** 歌曲操作面板是否来自播放队列：决定删除项是「移出队列」还是「移出歌单」 */
const songActionFromQueue = ref(false)
/** 歌曲详细弹框 */
const songDetailVisible = ref(false)
const songDetail = ref<Song | null>(null)
/** 听歌画像 / 导入网易云歌单 / 歌词卡片弹层 */
const reportVisible = ref(false)
const importVisible = ref(false)
const lyricCardVisible = ref(false)
const playlistCardVisible = ref(false)

/** 从歌曲更多操作打开详细页：收起操作面板，展示详情 */
function onOpenSongDetail() {
  if (!actionSong.value)
    return
  songDetail.value = actionSong.value
  songActionVisible.value = false
  songDetailVisible.value = true
}

/** 播放列表快捷行「详情」：查看当前播放歌曲的详细信息 */
function onOpenCurrentSongDetail() {
  if (!player.currentSong)
    return
  songDetail.value = player.currentSong
  queueVisible.value = false
  songDetailVisible.value = true
}
/** 歌曲标签弹框 */
const tagVisible = ref(false)
const tagSong = ref<Song | null>(null)

const keyword = ref('')
const sleepVisible = ref(false)
const contactAdminVisible = ref(false)

const favoriteSongs = ref<Song[]>([])

/** 歌曲分享人数缓存：歌曲 id -> 人数，切歌时按需拉取 */
const shareCounts = ref<Record<string, number>>({})

/** 歌曲评论数缓存：歌曲 id -> 评论数，切歌时按需拉取 */
const commentCounts = ref<Record<string, number>>({})

/** 歌曲标签缓存：歌曲 id -> 标签列表，播放页标题旁展示 */
const songTags = ref<Record<string, SongTagItem[]>>({})
const commentVisible = ref(false)
const commentSong = ref<Song | null>(null)

watch(() => player.currentSong?.id, (id) => {
  if (id == null)
    return
  const key = String(id)
  if (shareCounts.value[key] == null) {
    getSongShareCount(id).then(({ count }) => {
      shareCounts.value[key] = count
    }).catch(() => {})
  }
  if (commentCounts.value[key] == null) {
    getSongCommentCount(id).then(({ count }) => {
      commentCounts.value[key] = count
    }).catch(() => {})
  }
  if (songTags.value[key] == null) {
    getSongTags(id).then((tags) => {
      songTags.value[key] = tags
    }).catch(() => {})
  }
}, { immediate: true })

// ========== 组合业务模块 ==========
const { currentTab, navList, navigate } = usePlayerNavigation()

// 记住当前 Tab：刷新页面或从其他页面返回时，继续停留在原来的页
watch(currentTab, (tab) => {
  sessionStorage.setItem(PLAYER_RETURN_TAB_KEY, tab)
})

/** Tab 切换方向：按底部导航顺序判断新页面从哪侧滑入 */
const tabEnterClass = ref<'tab-enter-left' | 'tab-enter-right'>('tab-enter-left')
watch(currentTab, (tab, prev) => {
  const order = navList.value.map(item => item.key)
  tabEnterClass.value = order.indexOf(tab) >= order.indexOf(prev)
    ? 'tab-enter-left'
    : 'tab-enter-right'
})
const {
  isCollapsed,
  sidebarWidth,
  dragging,
  currentMode,
  modeList,
  sceneList,
  currentModeName,
  toggleSidebar,
  swipeHandlers,
} = useListeningMode()

// ========== 左右滑动切换底部 Tab ==========
/** 触发切 Tab 的最小横向位移 */
const TAB_SWIPE_DISTANCE = 60
let tabStartX = 0
let tabStartY = 0
let tabSwiping = false

/** 这些区域内的横向手势交给控件本身：进度条、弹层；侧栏展开时用于收起侧栏 */
function blockTabSwipe(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el || !isCollapsed.value)
    return true
  return Boolean(el.closest('.van-slider, .van-popup, .van-overlay, input, textarea'))
}

function onTabTouchStart(event: TouchEvent) {
  tabSwiping = false
  if (event.touches.length !== 1 || blockTabSwipe(event.target))
    return
  tabStartX = event.touches[0].clientX
  tabStartY = event.touches[0].clientY
  tabSwiping = true
}

function onTabTouchMove(event: TouchEvent) {
  if (!tabSwiping || event.touches.length !== 1)
    return
  const dx = event.touches[0].clientX - tabStartX
  const dy = event.touches[0].clientY - tabStartY
  // 竖向手势交给 Swiper / 列表滚动
  if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10)
    tabSwiping = false
}

function onTabTouchEnd(event: TouchEvent) {
  if (!tabSwiping)
    return
  tabSwiping = false
  const touch = event.changedTouches[0]
  if (!touch)
    return
  const dx = touch.clientX - tabStartX
  const dy = touch.clientY - tabStartY
  if (Math.abs(dx) < TAB_SWIPE_DISTANCE || Math.abs(dx) <= Math.abs(dy) * 1.2)
    return
  const tabs = navList.value.map(item => item.key)
  const index = tabs.indexOf(currentTab.value)
  if (index < 0)
    return
  // 左滑下一页、右滑上一页
  const next = tabs[dx < 0 ? index + 1 : index - 1]
  if (next)
    navigate(next)
}

/** 布局层手势：侧栏开合 + 切换 Tab 共用同一组 touch 事件 */
const layoutSwipeHandlers = {
  touchstart: (event: TouchEvent) => {
    swipeHandlers.touchstart(event)
    onTabTouchStart(event)
  },
  touchmove: (event: TouchEvent) => {
    swipeHandlers.touchmove(event)
    onTabTouchMove(event)
  },
  touchend: (event: TouchEvent) => {
    swipeHandlers.touchend()
    onTabTouchEnd(event)
  },
  touchcancel: () => {
    swipeHandlers.touchcancel()
    tabSwiping = false
  },
}
const { togglePlayback } = usePlaybackControl()

/** 桌面快捷键：空格播放/暂停、←/→ 快退快进、↑/↓ 切歌 */
const KEYBOARD_SEEK_STEP = 5

function onKeydown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey)
    return
  const target = event.target as HTMLElement | null
  // 输入框 / 可编辑区域内的按键交给控件本身
  if (target && (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))
    return
  if (!player.currentSong)
    return
  switch (event.code) {
    case 'Space':
      event.preventDefault()
      void togglePlayback()
      break
    case 'ArrowLeft':
      event.preventDefault()
      seek(Math.max(0, player.currentTime - KEYBOARD_SEEK_STEP))
      break
    case 'ArrowRight':
      event.preventDefault()
      seek(player.currentTime + KEYBOARD_SEEK_STEP)
      break
    case 'ArrowUp':
      event.preventDefault()
      void prev()
      break
    case 'ArrowDown':
      event.preventDefault()
      void next()
      break
  }
}

/** 打开歌曲标签管理页（仅管理员可见入口，接口侧仍有权限校验） */
function openAdminSongTags() {
  leaveSettingsFor('/admin/song-tags')
}

/** 打开用户留言管理页（仅管理员可见入口，接口侧仍有权限校验） */
function openAdminMessages() {
  leaveSettingsFor('/admin/messages')
}

/** 打开用户管理页 */
function openAdminUsers() {
  leaveSettingsFor('/admin/users')
}

/** 打开登录会话 / 设备列表页 */
function openAdminSessions() {
  leaveSettingsFor('/admin/sessions')
}

/** 打开用户分析页 */
function openAdminUserAnalysis() {
  leaveSettingsFor('/admin/user-analysis')
}

/** 打开服务用量与接口调用统计页 */
function openAdminUsage() {
  leaveSettingsFor('/admin/usage')
}

/** 打开 IP 黑名单页 */
function openAdminIpBlacklist() {
  leaveSettingsFor('/admin/ip-blacklist')
}

/** 打开播放源管理页 */
function openAdminSongSources() {
  leaveSettingsFor('/admin/song-sources')
}
const { listenTimeText } = useListenTimeStat()

const {
  userToken,
  playlists,
  playHistory,
  activePlaylist,
  activeSongs,
  openContext,
  fetchUserPlaylists,
  fetchPlayHistory,
  openFavoritePlaylist: openFavoriteContext,
  openPlayHistory: openHistoryContext,
  openUserPlaylist,
  removeSongFromActive,
  addSongToPlaylist,
  createPlaylist,
  deletePlaylist,
  savePlaylist,
  removeSavedPlaylist,
  applyPlaylistInfo,
} = usePlaylistLibrary({ favoriteSongs })

const { discoverPlaylists, fetchDiscoverPlaylists, buildDiscoverContext, insertDiscoverPlaylist } = usePlaylistDiscovery()

/** 播放搜索到的发现页歌单后，把它插入发现页列表 */
watch(() => player.queueSource, (source) => {
  if (source?.type !== 'playlist' || source.playlist.source !== 'discover')
    return
  insertDiscoverPlaylist(source.playlist)
})

/** 当前打开的歌单是否已收藏（自己创建的或已订阅），已收藏则播放时不再自动收藏 */
const activePlaylistSubscribed = computed(() => {
  const id = activePlaylist.value?.id
  return !!id && playlists.value.some(item => item.id === id)
})

/** 拥有者在歌单抽屉里手动排序成功后，同步本地歌曲顺序，避免重新拉取闪烁 */
function onSongsSorted(list: Song[]) {
  activeSongs.value = list
}

const {
  playMode,
  togglePlayMode,
  removeSong,
} = usePlayQueue()

// ========== 导航与数据加载 ==========
/** 刷新「我的」页数据：收藏歌曲 + 用户歌单 + 播放历史 */
function refreshOwnerData() {
  getFavoriteList().then((songs) => {
    favoriteSongs.value = songs
  }).catch(() => {})
  fetchUserPlaylists()
  fetchPlayHistory()
}

function onNavigate(tab: string) {
  navigate(tab)
  if (tab === 'owner') {
    // 每次进入「我的」都重新拉取，保证收藏/歌单/历史是最新的
    refreshOwnerData()
  } else if (tab === 'discover') {
    fetchDiscoverPlaylists()
  }
}

// ========== 听歌模式 ==========
const switchingMode = ref(false)

/** 当前队列所属歌单（只有队列来自歌单时用于波纹提示，与「打开了哪个歌单」无关） */
const playingPlaylist = computed(() =>
  player.queueSource?.type === 'playlist' ? player.queueSource.playlist : null,
)

/** 播放列表展示的队列来源：歌单名 / 听歌模式名 */
const queueSourceText = computed(() => {
  const source = player.queueSource
  if (source?.type === 'playlist') {
    // 从发现页打开的歌单标明来源，便于和「我的歌单」区分
    return source.playlist.source === PlaylistSource.discover
      ? `发现 · ${source.playlist.name}`
      : source.playlist.name
  }
  if (source?.type === 'mode') {
    // 默认模式首屏加载的就是最热榜单
    return source.mode === 'default' ? '最热榜单' : currentModeName.value
  }
  if (source?.type === 'list')
    return source.label
  return ''
})

/** 队列来源不是听歌模式（播放歌单 / 搜索列表）时，取消模式的选中态 */
watch(() => player.queueSource, (source) => {
  currentMode.value = source?.type === 'mode' ? source.mode : ''
}, { immediate: true })

/** 选择任意模式/场景：按该模式刷新最热歌曲并播放 */
async function onSelectMode(mode: string) {
  if (switchingMode.value)
    return
  switchingMode.value = true
  const prevSource = player.queueSource
  // 先占位高亮，失败时回滚到播放前的来源
  player.setQueueSource({ type: 'mode', mode })
  try {
    // 模式参与最热歌曲排序：切换模式即刷新对应榜单
    const songs = await getRecommendList(mode)
    if (!songs.length) {
      player.setQueueSource(prevSource)
      showToast('暂时没有推荐歌曲')
      return
    }
    await play(songs[0], songs)
  } catch (err) {
    player.setQueueSource(prevSource)
    console.warn('[mode] 获取最热歌曲失败', err)
    showToast('获取最热歌曲失败，请重试')
  } finally {
    switchingMode.value = false
  }
}

/** 每日推荐：按收藏 / 历史 / 标签生成，整份加入队列并从第一首开始播放 */
const dailyLoading = ref(false)
async function onOpenDaily() {
  if (dailyLoading.value)
    return
  dailyLoading.value = true
  try {
    const songs = await getDailyRecommend()
    if (!songs.length) {
      showToast('暂时没有推荐歌曲')
      return
    }
    player.setQueueSource({ type: 'list', label: '每日推荐' })
    await play(songs[0], songs)
    // 开播后直接回到播放页，不用再手动切 Tab
    navigate(PLAYER_TABS.music)
  } catch {
    showToast('获取每日推荐失败，请重试')
  } finally {
    dailyLoading.value = false
  }
}

/** 排行榜名称：用于抽屉标题与队列来源 */
const RANK_LABELS: Record<RankType, string> = { week: '周榜', new: '新歌榜', rising: '飙升榜' }
const rankLoading = ref(false)

/**
 * 排行榜：先打开弹框（歌曲稍后填充），再按歌单上下文补全歌曲，
 * 避免等待接口造成点击无响应；取不到数据时收起弹框。
 */
async function onOpenRank(type: RankType) {
  if (rankLoading.value)
    return
  rankLoading.value = true
  const buildContext = (songs: Song[]) => ({
    playlist: {
      id: `rank-${type}`,
      name: RANK_LABELS[type],
      pic: songs[0]?.pic ?? '',
      count: songs.length,
      // rank 不在已定义的歌单来源里，抽屉会隐藏编辑 / 删除等操作
      source: 'rank',
    },
    songs,
  })
  openContext(buildContext([]))
  drawerRef.value?.open()
  try {
    const songs = await getRankList(type)
    if (!songs.length) {
      drawerRef.value?.close()
      showToast('榜单暂时没有数据')
      return
    }
    openContext(buildContext(songs))
  } catch {
    drawerRef.value?.close()
  } finally {
    rankLoading.value = false
  }
}

/**
 * 会员专属功能统一入口：非会员提示并跳会员页。
 * 返回 false 表示调用方应直接结束，不再请求接口。
 */
function requireVipFor(feature: string) {
  if (profileStore.vipLevel > 0)
    return true
  showToast(`${feature}为会员功能`)
  router.push('/vip')
  return false
}

/** 打开听歌画像 */
function onOpenReport() {
  if (!requireVipFor('听歌画像'))
    return
  reportVisible.value = true
}

/** 打开网易云歌单导入 */
function onOpenImportPlaylist() {
  if (!requireVipFor('歌单导入'))
    return
  importVisible.value = true
}

// ========== 相似电台 ==========
/** 相似电台请求中：避免重复点击发起多次请求 */
const similarLoading = ref(false)

/**
 * 以某首歌为种子开启相似电台：队首是种子歌曲，其后是本地相似歌曲。
 * 队列快播完时 player 会按当前歌曲继续拉相似歌曲，实现无限续歌。
 */
async function startSimilarRadio(song: Song) {
  if (similarLoading.value)
    return
  if (!requireVipFor('相似电台'))
    return
  similarLoading.value = true
  try {
    // 搜索结果尚未入库：先注册拿到真实歌曲 id，否则查不到相似歌曲
    let seed = song
    if (isPendingSearchSong(seed)) {
      const realSong = await resolveSearchSong(seed)
      if (!realSong)
        return
      seed = realSong
    }
    const similar = await getSimilarSongs(seed.id, 30)
    const list = [seed, ...similar.filter(item => item.id !== seed.id)]
    if (list.length <= 1) {
      showToast('暂时没有相似歌曲')
      return
    }
    player.setQueueSource({ type: 'list', label: '相似电台', radio: true })
    await play(seed, list)
  } catch {
    // 失败原因由请求层统一提示
  } finally {
    similarLoading.value = false
  }
}

/** 歌曲操作面板「相似歌曲」：以该歌曲开启相似电台 */
function onActionSimilar() {
  const song = actionSong.value
  songActionVisible.value = false
  if (song)
    void startSimilarRadio(song)
}

/** 播放列表快捷行「相似电台」：以当前播放歌曲为种子 */
function onStartSimilarRadio() {
  const song = player.currentSong
  if (!song) {
    showToast('还没有播放中的歌曲')
    return
  }
  queueVisible.value = false
  void startSimilarRadio(song)
}

/** 导入完成：刷新「我的」页歌单列表，新歌单立即出现 */
function onPlaylistImported() {
  fetchUserPlaylists()
}

// ========== 歌单抽屉打开 ==========
function onOpenFavorite() {
  openFavoriteContext()
  drawerRef.value?.open()
}

function onOpenHistory() {
  // 立即打开抽屉（先显示空列表），记录在后台拉取后自动刷新
  openHistoryContext()
  drawerRef.value?.open()
}

function onOpenPlaylist(id: string) {
  // 先打开详情页，再异步拉取歌曲，避免等待接口造成点击无响应
  drawerRef.value?.open()
  void openUserPlaylist(id)
}

/** 创建歌单（标题 + 描述），成功后关闭弹窗；请求中禁止重复提交 */
async function onCreatePlaylist(payload: { name: string, desc: string }) {
  if (creatingPlaylist.value)
    return
  creatingPlaylist.value = true
  try {
    const ok = await createPlaylist(payload.name, payload.desc)
    if (ok)
      createVisible.value = false
  } finally {
    creatingPlaylist.value = false
  }
}

// ========== 歌曲操作面板 ==========
/** 当前歌单是否属于自己（用于判断显示删除还是收藏） */
const activePlaylistIsOwner = computed(() => {
  const ctx = activePlaylist.value
  if (!ctx)
    return false
  // 以作者标识为准：收藏的歌单作者是源作者，不能当作本人歌单删除
  if (ctx.userToken)
    return ctx.userToken === userToken.value
  if (typeof ctx.owner === 'boolean')
    return ctx.owner
  return false
})

/** 当前上下文是否允许删除歌曲 */
const canDeleteActionSong = computed(() => {
  // 播放队列内始终允许「移出队列」
  if (songActionFromQueue.value)
    return true
  const ctx = activePlaylist.value
  if (!ctx)
    return false
  return ctx.source === PlaylistSource.favorite
    || ctx.source === PlaylistSource.playRecord
    || ctx.userToken === userToken.value
})

function onOpenSongActions(song: Song) {
  songActionFromQueue.value = false
  actionSong.value = song
  songActionVisible.value = true
}

/** 播放队列的「更多」：删除项执行「移出播放队列」 */
function onOpenQueueSongActions(song: Song) {
  songActionFromQueue.value = true
  actionSong.value = song
  songActionVisible.value = true
}

/** 点击播放页歌曲标签 / 无标签占位：只打开标签弹框 */
function onOpenSongTags(song: Song) {
  tagSong.value = song
  tagVisible.value = true
}

/** 标签面板增删后同步缓存，标题旁即时刷新 */
function onSongTagsChange(songId: number | string, tags: SongTagItem[]) {
  songTags.value[String(songId)] = tags
}

/** 喜欢 / 取消喜欢当前操作歌曲（即时生效，接口后台同步） */
function onActionFavorite() {
  const song = actionSong.value
  if (!song)
    return
  applyFavorite(song, !isFavoriteSong(song))
}

/** 从当前歌单移除操作歌曲 */
function onActionDelete() {
  const song = actionSong.value
  songActionVisible.value = false
  if (!song)
    return
  // 播放队列来源：按 id 找到当前索引后移出队列
  if (songActionFromQueue.value) {
    const index = player.playList.findIndex(item => item.id === song.id)
    if (index >= 0)
      removeSong(index)
    return
  }
  removeSongFromActive(song.id)
}

/** 歌单抽屉左滑删除：按当前歌单来源移除（收藏 / 播放历史 / 歌单） */
function onDeleteSongFromPlaylist(song: Song) {
  removeSongFromActive(song.id)
}

/** 分享单曲：成功后同步分享人数 */
async function onShareSong(song: Song | null | undefined) {
  if (!song)
    return
  const count = await shareSong(song)
  if (typeof count === 'number')
    shareCounts.value[String(song.id)] = count
}

/** 生成当前歌曲的歌词卡片：关闭队列弹层后按当前播放进度截取歌词 */
function onShareLyricCard() {
  if (!player.currentSong) {
    showToast('还没有播放中的歌曲')
    return
  }
  queueVisible.value = false
  lyricCardVisible.value = true
}

/** 当前播放队列对应的真实歌单：系统歌单（我喜欢的、历史播放、排行榜等）不生成卡片 */
const queuePlaylistForCard = computed(() => {
  const source = player.queueSource
  if (source?.type !== 'playlist')
    return null
  const playlist = source.playlist
  if (!playlist.id || (playlist.source !== PlaylistSource.playlist && playlist.source !== PlaylistSource.discover))
    return null
  return playlist
})

/** 生成当前歌单卡片：关闭队列弹层后按队列歌曲展示 */
function onOpenQueuePlaylistCard() {
  if (!queuePlaylistForCard.value) {
    showToast('系统歌单暂不支持生成卡片')
    return
  }
  queueVisible.value = false
  playlistCardVisible.value = true
}

/** 打开评论弹层 */
function onOpenComment(song: Song) {
  commentSong.value = song
  commentVisible.value = true
}

/** 评论数变化时同步到播放页 */
function onCommentCountChange(count: number) {
  if (commentSong.value)
    commentCounts.value[String(commentSong.value.id)] = count
}

/** 分享当前操作的单曲 */
function onActionShare() {
  onShareSong(actionSong.value)
  songActionVisible.value = false
}

/** 下载当前操作的单曲 */
function onActionDownload() {
  const song = actionSong.value
  songActionVisible.value = false
  if (song)
    downloadSong(song)
}

/** 下载正在播放的歌曲 */
function onDownloadCurrent() {
  const song = player.currentSong
  if (!song) {
    showToast('还没有播放中的歌曲')
    return
  }
  downloadSong(song)
}

/** 搜索结果加入歌单：传入的已是真实歌曲，直接复用歌单选择弹层 */
function onSearchAddToPlaylist(song: Song) {
  actionSong.value = song
  addToPlaylistVisible.value = true
}

/** 播放列表页「加歌单」：把当前播放歌曲加入歌单（和歌曲操作面板共用同一个选择弹层） */
function openAddToPlaylistFromQueue() {
  const song = player.currentSong
  if (!song) {
    showToast('还没有播放中的歌曲')
    return
  }
  actionSong.value = song
  addToPlaylistVisible.value = true
}

/** 选择目标歌单：立即收起弹层，注册与加歌单全部后台完成 */
function onSelectPlaylistTarget(target: string | 'favorite') {
  const song = actionSong.value
  if (!song)
    return

  // 先响应界面：不等接口返回
  addToPlaylistVisible.value = false
  songActionVisible.value = false

  void (async () => {
    // 搜索结果尚未入库：注册请求在打开弹层时已后台发出，这里通常直接命中缓存
    let targetSong = song
    if (isPendingSearchSong(song)) {
      const realSong = await resolveSearchSong(song)
      if (!realSong)
        return
      targetSong = realSong
    }

    if (target === 'favorite') {
      if (isFavoriteSong(targetSong)) {
        showToast('已在喜欢的歌单中')
        return
      }
      applyFavorite(targetSong, true)
      return
    }

    await addSongToPlaylist(targetSong.id, target)
  })()
}

/** 添加到歌单面板里点「创建歌单」 */
function onCreatePlaylistFromSheet() {
  addToPlaylistVisible.value = false
  createVisible.value = true
}

async function onOpenDiscover(item: PlaylistItem) {
  // 先用歌单基础信息占位打开，再异步补全歌曲
  openContext({
    playlist: { ...item, source: PlaylistSource.discover, userToken: toUserToken(item.user_id) },
    songs: [],
  })
  drawerRef.value?.open()
  const context = await buildDiscoverContext(item)
  openContext(context)
  return context
}

/** 判断歌曲是否已收藏：优先用播放时获取的状态，其次查本地收藏列表 */
function isFavoriteSong(song: Song): boolean {
  if (typeof song.favorite === 'boolean')
    return song.favorite
  return favoriteSongs.value.some(item => item.id === song.id)
}

/** 收藏态即时生效：先更新页面，再后台同步接口，失败回滚 */
function applyFavorite(song: Song, next: boolean) {
  const prev = isFavoriteSong(song)
  if (prev === next)
    return
  const prevCount = song.favoriteCount

  // 1. 立即更新页面：歌曲标记 + 收藏列表
  song.favorite = next
  // 收藏数默认按 0 处理，收藏 / 取消时本地 ±1
  song.favoriteCount = Math.max(0, (song.favoriteCount ?? 0) + (next ? 1 : -1))
  favoriteSongs.value = next
    ? [song, ...favoriteSongs.value.filter(item => item.id !== song.id)]
    : favoriteSongs.value.filter(item => item.id !== song.id)

  // 2. 后台同步接口
  function rollback() {
    song.favorite = prev
    song.favoriteCount = prevCount
    const others = favoriteSongs.value.filter(item => item.id !== song.id)
    favoriteSongs.value = prev ? [song, ...others] : others
    showToast(next ? '收藏失败' : '取消收藏失败')
  }

  const request = next ? addSongToFavorite(song.id) : removeSongFromFavorite(song.id)
  request.then((ok) => {
    if (!ok) {
      rollback()
      return
    }
    // 3. 接口成功后拉一次详情，用真实收藏数校正本地估算值
    getSongDetail(song.id).then((detail) => {
      if (typeof detail.favorite === 'boolean')
        song.favorite = detail.favorite
      if (typeof detail.favoriteCount === 'number')
        song.favoriteCount = detail.favoriteCount
      const others = favoriteSongs.value.filter(item => item.id !== song.id)
      favoriteSongs.value = song.favorite ? [song, ...others] : others
    }).catch(() => {})
  }).catch(rollback)
}

/** 收藏 / 取消收藏当前歌曲，并同步本地收藏列表 */
function onFavorite(id?: string | number) {
  const song = player.currentSong
  if (!song || (id != null && song.id !== id))
    return
  applyFavorite(song, !isFavoriteSong(song))
}

onMounted(async () => {
  // 刷新页面 / 从其他页面返回时，恢复离开前的 Tab（登录回「我的」的标记优先级更高）
  const savedTab = sessionStorage.getItem(PLAYER_RETURN_TAB_KEY)
  if (savedTab) {
    const tab = Object.values(PLAYER_TABS).find(item => item === savedTab)
    if (tab)
      navigate(tab)
  }
  // 从登录 / 注册审批 / 关于等页面返回时：切回「我的」页，资料与列表按新账号重新拉取
  if (sessionStorage.getItem(LOGIN_RETURN_OWNER_KEY)) {
    sessionStorage.removeItem(LOGIN_RETURN_OWNER_KEY)
    navigate('owner')
  }
  // 从设置弹框进入的页面返回时，重新打开设置弹框
  if (sessionStorage.getItem(SETTINGS_RETURN_KEY)) {
    sessionStorage.removeItem(SETTINGS_RETURN_KEY)
    openSettings()
  }
  profileStore.fetchProfile()
  if (player.playList.length === 0) {
    // 首屏播放的是最热歌曲，对应「默认模式」，进入页面即选中（不等接口返回）
    player.setQueueSource({ type: 'mode', mode: 'default' })
    const songs = await fetchSongs()
    player.setPlayList(songs, 0)
  }
  refreshOwnerData()
  fetchDiscoverPlaylists()
  handleShareLink()
  window.addEventListener('keydown', onKeydown)
})

// ========== 收听时长统计 ==========
/** 每 15 秒累计一次；累计满一分钟或离开页面时上报，异常关闭最多丢一分钟 */
const LISTEN_TICK_SECONDS = 15
const pendingListen = new Map<string, number>()

/** 把累计时长批量提交给后端（年度报告统计用） */
function flushListenSeconds() {
  if (!pendingListen.size)
    return
  const entries = [...pendingListen.entries()]
  pendingListen.clear()
  for (const [songId, seconds] of entries) {
    if (seconds < LISTEN_TICK_SECONDS)
      continue
    void reportPlayDuration(songId, seconds).catch(() => {})
  }
}

const listenTimer = window.setInterval(() => {
  if (!player.isPlaying)
    return
  const song = player.currentSong
  if (!song?.id)
    return
  const songId = String(song.id)
  pendingListen.set(songId, (pendingListen.get(songId) || 0) + LISTEN_TICK_SECONDS)
  const total = [...pendingListen.values()].reduce((sum, value) => sum + value, 0)
  if (total >= 60)
    flushListenSeconds()
}, LISTEN_TICK_SECONDS * 1000)

/** 切到后台时先落一次，减少丢失 */
function onListenVisibilityChange() {
  if (document.visibilityState === 'hidden')
    flushListenSeconds()
}
document.addEventListener('visibilitychange', onListenVisibilityChange)

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('visibilitychange', onListenVisibilityChange)
  clearInterval(listenTimer)
  flushListenSeconds()
})

/** 处理分享链接：/song/<token> 播放单曲；/playlist/<token> 打开歌单（可收藏） */
async function handleShareLink() {
  const pathMatch = window.location.pathname.match(/^\/(song|playlist)\/([\w-]+)\/?$/)
  const params = new URLSearchParams(window.location.search)
  const type = pathMatch ? pathMatch[1] : params.get('share')
  const rawId = pathMatch ? pathMatch[2] : params.get('id')
  if (!type || !rawId)
    return

  // 处理完立即回到首页，避免刷新后重复触发
  window.history.replaceState(null, '', '/')

  try {
    let shareType = type
    let id = rawId
    // 非纯数字视为加密 token，解析出真实类型与 id
    if (!/^\d+$/.test(rawId)) {
      const resolved = await resolveShareToken(rawId)
      shareType = resolved.type
      id = String(resolved.id)
    }

    if (shareType === 'song') {
      const song = await getSongDetail(id)
      if (!song?.id) {
        showToast('分享的歌曲不存在')
        return
      }
      // 分享歌曲直接进入临时播放列表，来源标记为「分享」
      player.setQueueSource({ type: 'list', label: '分享' })
      await play(song, [song])
    } else if (shareType === 'playlist') {
      const item = await getPlaylistInfo(id)
      if (!item?.id) {
        showToast('分享的歌单不存在')
        return
      }
      // 分享歌单：整单加入临时播放列表，队列来源带上歌单名称
      const context = await buildDiscoverContext(item)
      if (context.songs.length) {
        player.setQueueSource({ type: 'list', label: item.name ? `分享 · ${item.name}` : '分享' })
        await play(context.songs[0], context.songs)
      }
    }
  } catch {
    showToast('分享链接无效或已失效')
  }
}
</script>

<style lang="scss" scoped>
.player-layout {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  overflow: hidden;
  // 竖向滚动交给浏览器，横向手势交给侧栏开合
  touch-action: pan-y;

  .player-stage-container {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  // 背景层：PlayerStage absolute 铺满 + 延伸进安全区
  .player-stage-absolute {
    position: absolute;
    inset: 0;
    z-index: 100;
  }

  // 前景层：工具栏 / 底栏 / panel 浮在 PlayerStage 之上
  .player-main {
    position: relative;
    z-index: 200;
    display: flex;
    width: 100%;
    flex: 1;
    min-height: 0;
    pointer-events: none;
  }

  .main-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    position: relative;
    overflow: hidden;
    padding-top: 0;
    box-sizing: border-box;
    pointer-events: none;
  }

  // 占位：让 PlayerToolbar 和 bottom-bar 保持 flex 布局，中间留给 PlayerStage 的 Swiper
  .swiper-spacer {
    flex: 1;
    min-height: 0;
    // 不设背景，让底层 PlayerStage 的深色透出来
    pointer-events: none;
  }

  // 交互元素恢复 pointer-events
  .player-main :deep(.player-toolbar),
  .player-main :deep(.bottom-bar),
  .player-main :deep(.van-tabbar),
  .player-main :deep(.player-bottom-nav) {
    pointer-events: auto;
  }

  // Tab 切换：仅给新页面加入场滑动，不改变原有布局
  .tab-enter-left {
    animation: tab-in-from-right 0.26s cubic-bezier(0.22, 0.7, 0.3, 1);
  }

  .tab-enter-right {
    animation: tab-in-from-left 0.26s cubic-bezier(0.22, 0.7, 0.3, 1);
  }

  @keyframes tab-in-from-right {
    from {
      opacity: 0;
      transform: translate3d(28%, 0, 0);
    }

    to {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes tab-in-from-left {
    from {
      opacity: 0;
      transform: translate3d(-28%, 0, 0);
    }

    to {
      opacity: 1;
      transform: none;
    }
  }

  .bottom-bar {
    flex-shrink: 0;
    position: relative;
    z-index: 200;
    pointer-events: auto;
  }
}
</style>
