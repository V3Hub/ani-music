/**
 * 歌单库 —— 用户创建歌单、播放历史、当前歌单上下文
 */
import type { PlaylistContext, PlaylistItem, Song } from '@/types/music'
import {
  addSongToPlaylist as apiAddSongToPlaylist,
  createPlaylist as apiCreatePlaylist,
  createSubPlaylist,
  deletePlaylist as apiDeletePlaylist,
  deleteSubPlaylist as apiDeleteSubPlaylist,
  getPlaylistDetail,
  getPlaylistOwner,
  getPlayRecordList,
  removeSongFromFavorite,
  removeSongFromPlaylist as apiRemoveSongFromPlaylist,
  removeSongFromPlayRecord,
} from '@/api/music'
import { PlaylistSource } from '@/constants/playlist'
import { GUEST_USER_TOKEN, toUserToken } from '@/utils/user-token'
import { useUserProfileStore } from '@/stores/userProfile'
import { useUserStore } from '@/stores/user'
import { showToast } from 'vant'
import type { Ref } from 'vue'
import { computed, ref } from 'vue'

export function usePlaylistLibrary({ favoriteSongs }: { favoriteSongs: Ref<Song[]> }) {
  const userStore = useUserStore()
  const profileStore = useUserProfileStore()
  // token 为随机串不再含用户信息，用户标识取自资料接口返回的编码 id
  const userToken = computed(() => {
    if (!userStore.getToken() || !profileStore.id)
      return GUEST_USER_TOKEN
    return toUserToken(profileStore.id)
  })
  const playlists = ref<PlaylistItem[]>([])
  const playHistory = ref<Song[]>([])
  /** 历史播放封面缓存：刷新过程中即使新列表为空也保留原图 */
  const historyCover = ref('')
  const activePlaylist = ref<PlaylistItem | null>(null)
  const activeSongs = ref<Song[]>([])

  /** 设置当前打开的歌单上下文 */
  function openContext(context: PlaylistContext) {
    activePlaylist.value = context.playlist
    activeSongs.value = context.songs
  }

  /** 拉取当前用户的歌单列表 */
  async function fetchUserPlaylists() {
    try {
      playlists.value = await getPlaylistOwner() || []
    } catch (err) {
      console.warn('[playlist] 获取用户歌单失败', err)
      playlists.value = []
    }
  }

  /** 拉取播放记录 */
  async function fetchPlayHistory() {
    try {
      playHistory.value = await getPlayRecordList() || []
    } catch (err) {
      console.warn('[playlist] 获取播放记录失败', err)
      playHistory.value = []
    }
  }

  /** 打开「我喜欢的」 */
  function openFavoritePlaylist() {
    const songs = favoriteSongs.value
    openContext({
      playlist: {
        id: '',
        name: '我喜欢的',
        pic: songs[0]?.pic ?? '',
        count: songs.length,
        source: PlaylistSource.favorite,
        userToken: userToken.value,
        nickname: profileStore.nickname,
        avatar: profileStore.avatar,
      },
      songs,
    })
  }

  /** 打开「历史播放」：先用现有数据打开，仅刷新歌曲列表，不动名称/封面 */
  async function openPlayHistory() {
    const buildContext = (songs: Song[]) => {
      const pic = songs[0]?.pic || historyCover.value || ''
      if (pic)
        historyCover.value = pic
      return {
        playlist: {
          id: '',
          name: '历史播放',
          pic,
          count: songs.length,
          source: PlaylistSource.playRecord,
          userToken: userToken.value,
          nickname: profileStore.nickname,
          avatar: profileStore.avatar,
        },
        songs,
      }
    }

    // 立即打开（沿用上次的列表和封面），不在打开瞬间清空
    openContext(buildContext(playHistory.value))

    // 仅替换列表数据
    await fetchPlayHistory()
    openContext(buildContext(playHistory.value))
  }

  /** 打开用户创建/收藏的歌单：先弹出基础信息，再异步补全歌曲 */
  async function openUserPlaylist(id: string) {
    const matched = playlists.value.find(item => item.id === id)
    // 收藏来的歌单要显示源作者：优先用后端 userToken，其次由源作者 user_id 转换
    const authorToken = matched?.userToken
      ?? (matched?.user_id != null ? toUserToken(matched.user_id) : userToken.value)
    openContext({
      playlist: {
        id,
        name: matched?.name ?? '',
        desc: matched?.desc ?? '',
        pic: matched?.pic ?? '',
        count: matched?.count ?? 0,
        source: PlaylistSource.playlist,
        userToken: authorToken,
        nickname: matched?.nickname ?? '',
        avatar: matched?.avatar ?? '',
      },
      songs: [],
    })

    try {
      const songs = await getPlaylistDetail(id) || []
      activeSongs.value = songs
      if (activePlaylist.value)
        activePlaylist.value = { ...activePlaylist.value, count: songs.length }
    } catch (err) {
      console.warn('[playlist] 获取歌单详情失败', err)
      showToast('获取歌单详情失败')
    }
  }

  /** 从当前歌单移除歌曲 */
  async function removeSongFromActive(songId: string | number) {
    const playlist = activePlaylist.value
    if (!playlist)
      return

    let ok = false
    if (playlist.source === PlaylistSource.favorite) {
      ok = await removeSongFromFavorite(songId)
      if (ok) {
        const removed = activeSongs.value.find(song => song.id === songId)
        if (removed)
          removed.favorite = false
        favoriteSongs.value = favoriteSongs.value.filter(song => song.id !== songId)
      }
    } else if (playlist.source === PlaylistSource.playRecord) {
      ok = await removeSongFromPlayRecord(String(songId))
    } else if (playlist.source === PlaylistSource.playlist) {
      ok = await apiRemoveSongFromPlaylist(String(songId), playlist.id)
    }

    if (!ok) {
      showToast('移除失败')
      return
    }
    activeSongs.value = activeSongs.value.filter(song => song.id !== songId)
    if (playlist.source === PlaylistSource.playRecord)
      playHistory.value = playHistory.value.filter(song => song.id !== songId)
    showToast('已从列表移除')
  }

  /** 添加歌曲到指定歌单 */
  async function addSongToPlaylist(songId: string | number, playlistId: string) {
    const { ok, existed } = await apiAddSongToPlaylist(String(songId), playlistId)
    if (!ok) {
      showToast('添加失败')
      return
    }
    if (existed) {
      showToast('这首歌已在歌单中')
      return
    }
    await fetchUserPlaylists()
  }

  /** 创建歌单 */
  async function createPlaylist(name: string, desc: string) {
    const ok = await apiCreatePlaylist(name, desc)
    if (!ok) {
      showToast('创建歌单失败')
      return false
    }
    showToast('歌单已创建')
    await fetchUserPlaylists()
    return true
  }

  /** 删除歌单 */
  async function deletePlaylist(id: string) {
    const ok = await apiDeletePlaylist(id)
    if (!ok) {
      showToast('删除歌单失败')
      return
    }
    playlists.value = playlists.value.filter(item => item.id !== id)
    showToast('歌单已删除')
    await fetchUserPlaylists()
  }

  /** 收藏歌单 */
  async function savePlaylist(id: string) {
    const ok = await createSubPlaylist(id)
    showToast(ok ? '已收藏该歌单' : '收藏失败')
    if (ok)
      await fetchUserPlaylists()
  }

  /** 取消收藏歌单 */
  async function removeSavedPlaylist(id: string) {
    const ok = await apiDeleteSubPlaylist(id)
    if (!ok) {
      showToast('取消收藏失败')
      return
    }
    playlists.value = playlists.value.filter(item => item.id !== id)
    showToast('已取消收藏')
    await fetchUserPlaylists()
  }

  /** 编辑歌单信息成功后，同步本地歌单列表与当前打开的歌单 */
  function applyPlaylistInfo(payload: { id: string, name: string, desc: string }) {
    const target = playlists.value.find(item => item.id === payload.id)
    if (target) {
      target.name = payload.name
      target.desc = payload.desc
    }
    if (activePlaylist.value?.id === payload.id) {
      activePlaylist.value.name = payload.name
      activePlaylist.value.desc = payload.desc
    }
  }

  return {
    userToken,
    playlists,
    playHistory,
    activePlaylist,
    activeSongs,
    openContext,
    fetchUserPlaylists,
    fetchPlayHistory,
    openFavoritePlaylist,
    openPlayHistory,
    openUserPlaylist,
    removeSongFromActive,
    addSongToPlaylist,
    createPlaylist,
    deletePlaylist,
    savePlaylist,
    removeSavedPlaylist,
    applyPlaylistInfo,
  }
}
