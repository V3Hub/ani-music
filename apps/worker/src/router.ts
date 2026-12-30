import type { Env } from './config'
import { handleAddAdminMessage, handleAdminInboxList, handleAdminMessageDetail, handleAdminReplyMessage, handleDeleteAdminMessage, handleGetAdminMessages } from './admin-message'
import { handleAdminAddIpBlacklist, handleAdminBanUser, handleAdminDeleteUser, handleAdminListIpBlacklist, handleAdminListRegistrations, handleAdminListSessions, handleAdminListUsers, handleAdminRemoveIpBlacklist, handleAdminResetPassword, handleAdminReviewRegistration, handleAdminSetVipLevel, handleAdminUnbanUser, handleAdminVipRecords } from './admin'
import { handleAdminStats } from './admin-stats'
import { handleAdminUsage } from './admin-usage'
import { handleBlockUser, handleUnblockUser } from './blacklist'
import { handleAddComment, handleDeleteComment, handleGetCommentCount, handleGetComments, handleToggleCommentLike } from './comment'
import { handleAdminClearErrorLogs, handleAdminDeleteErrorLog, handleAdminListErrorLogs, handleAdminUpdateErrorLogStatus, handleReportErrorLog } from './error-log'
import { handleImageProxy } from './image-proxy'
import { handleFileDelete, handleFileDownload, handleFileUpload } from './file'
import { handleAddPlayDuration, handleAddRecentPlay, handleGetDailyRecommend, handleGetHotList, handleGetListenReport, handleGetRankList, handleGetRecentPlay, handleGetSimilarSongs, handleGetYearReport, handleRemoveRecentPlay } from './hot'
import { handleDeleteNotification, handleListNotifications, handleMarkNotificationsRead, handleNotificationUnreadCount } from './notification'
import { handleAddFavorite, handleAddPlaylistSong, handleCreatePlaylist, handleDeletePlaylist, handleGetDiscoverPlaylists, handleGetFavorites, handleGetMyPlaylists, handleGetPlaylistDetail, handleGetPlaylistInfo, handleImportNeteasePlaylist, handleRemoveFavorite, handleRemovePlaylistSong, handleSearchPlaylists, handleSortPlaylistSongs, handleSubscribePlaylist, handleUnsubscribePlaylist, handleUpdatePlaylist } from './playlist'
import { handleGetHotKeywords, handleSearchMusic, handleSongDirectUrl } from './search'
import { handleReportPlayFail } from './play-fail'
import { handleCreateShareToken, handleGetPlaylistShareCount, handleGetSongShareCount, handleReportPlaylistShare, handleReportSongShare, handleResolveShareToken } from './share'
import { handleGetSongDetail, handleGetSongLyric, handleGetSongStats, handleRefetchSongLyric, handleSaveSongLyric, handleUpsertSong } from './song'
import { handleAdminListSongSources, handleAdminToggleSongSource, handleGetSongSources } from './source'
import { handleAddSongTag, handleAdminDeleteSongTag, handleAdminDeleteSongTagByName, handleAdminListSongTags, handleDeleteSongTag, handleGetHotSongTags, handleGetSongTags } from './tag'
import { handleGetSongThemeColor, handleUpdateSongMeta } from './theme-color'
import { handleHealthCheck, handleServerStatus } from './status'
import { handleDeleteUserMessage, handleGetUserMessages, handleReplyUserMessage, handleSendUserMessage } from './user-message'
import { handleAdminDeleteUserReport, handleAdminListUserReports, handleAdminUpdateUserReport, handleReportUser } from './user-report'
import { handleAutoLogin, handleChangePassword, handleGetPublicUserProfile, handleGetUserProfile, handleRefreshToken, handleRegister, handleRegisterStatus, handleUpdateUserProfile, handleUserLogin } from './user'
import { handleAddWish, handleAddWishMessage, handleDeleteWish, handleGetWishMessages, handleGetWishes, handleToggleWishLike } from './wish'

/** 路由处理函数签名 */
export type RouteHandler = (request: Request, env: Env) => Promise<Response>

export const ROUTES: Record<string, Partial<Record<'GET' | 'POST', RouteHandler>>> = {
  '/api/user/auto': { POST: handleAutoLogin },
  '/api/user/login': { POST: handleUserLogin },
  '/api/user/refresh': { POST: handleRefreshToken },
  '/api/user/profile': { GET: handleGetUserProfile, POST: handleUpdateUserProfile },
  '/api/user/public-profile': { GET: handleGetPublicUserProfile },
  '/api/user/message': { POST: handleSendUserMessage },
  '/api/user/messages': { GET: handleGetUserMessages },
  '/api/user/message/reply': { POST: handleReplyUserMessage },
  '/api/user/message/delete': { POST: handleDeleteUserMessage },
  '/api/admin/message/add': { POST: handleAddAdminMessage },
  '/api/admin/messages': { GET: handleGetAdminMessages },
  '/api/admin/message/detail': { GET: handleAdminMessageDetail },
  '/api/admin/message/delete': { POST: handleDeleteAdminMessage },
  '/api/user/password': { POST: handleChangePassword },
  '/api/user/block': { POST: handleBlockUser },
  '/api/user/unblock': { POST: handleUnblockUser },
  '/api/user/report': { POST: handleReportUser },
  '/api/user/listen-report': { GET: handleGetListenReport },
  '/api/user/year-report': { GET: handleGetYearReport },
  '/api/playRecord/duration': { POST: handleAddPlayDuration },
  '/api/admin/user-reports': { GET: handleAdminListUserReports },
  '/api/admin/user-report/status': { POST: handleAdminUpdateUserReport },
  '/api/admin/user-report/delete': { POST: handleAdminDeleteUserReport },
  '/api/user/register': { POST: handleRegister },
  '/api/user/register/status': { GET: handleRegisterStatus },
  '/api/admin/registrations': { GET: handleAdminListRegistrations },
  '/api/admin/registration/review': { POST: handleAdminReviewRegistration },
  '/api/admin/user/vip-level': { POST: handleAdminSetVipLevel },
  '/api/admin/user/vip-records': { GET: handleAdminVipRecords },
  '/api/admin/inbox': { GET: handleAdminInboxList },
  '/api/admin/inbox/reply': { POST: handleAdminReplyMessage },
  '/api/error-log/report': { POST: handleReportErrorLog },
  '/api/admin/error-logs': { GET: handleAdminListErrorLogs },
  '/api/admin/error-log/status': { POST: handleAdminUpdateErrorLogStatus },
  '/api/admin/error-log/delete': { POST: handleAdminDeleteErrorLog },
  '/api/admin/error-log/clear': { POST: handleAdminClearErrorLogs },
  '/api/admin/song-tags': { GET: handleAdminListSongTags },
  '/api/admin/song-tag/delete': { POST: handleAdminDeleteSongTag },
  '/api/admin/song-tag/delete-tag': { POST: handleAdminDeleteSongTagByName },
  '/api/admin/users': { GET: handleAdminListUsers },
  '/api/admin/stats': { GET: handleAdminStats },
  '/api/admin/usage': { GET: handleAdminUsage },
  '/api/admin/user/ban': { POST: handleAdminBanUser },
  '/api/admin/user/unban': { POST: handleAdminUnbanUser },
  '/api/admin/user/reset-password': { POST: handleAdminResetPassword },
  '/api/admin/user/delete': { POST: handleAdminDeleteUser },
  '/api/admin/user/sessions': { GET: handleAdminListSessions },
  '/api/admin/ip-blacklist': { GET: handleAdminListIpBlacklist },
  '/api/admin/ip-blacklist/add': { POST: handleAdminAddIpBlacklist },
  '/api/admin/ip-blacklist/remove': { POST: handleAdminRemoveIpBlacklist },
  '/api/song/add': { POST: handleUpsertSong },
  '/api/song/sources': { GET: handleGetSongSources },
  '/api/song/play-fail': { POST: handleReportPlayFail },
  '/api/admin/song-sources': { GET: handleAdminListSongSources },
  '/api/admin/song-source/toggle': { POST: handleAdminToggleSongSource },
  '/api/recommend/hot': { GET: handleGetHotList },
  '/api/recommend/daily': { GET: handleGetDailyRecommend },
  '/api/recommend/rank': { GET: handleGetRankList },
  '/api/playRecord/list': { GET: handleGetRecentPlay },
  '/api/playRecord/add': { POST: handleAddRecentPlay },
  '/api/playRecord/remove': { POST: handleRemoveRecentPlay },
  '/api/music/search': { GET: handleSearchMusic },
  '/api/search/hot': { GET: handleGetHotKeywords },
  '/api/favorite/list': { GET: handleGetFavorites },
  '/api/favorite/add': { POST: handleAddFavorite },
  '/api/favorite/remove': { POST: handleRemoveFavorite },
  '/api/playlist/owner': { GET: handleGetMyPlaylists },
  '/api/playlist/create': { POST: handleCreatePlaylist },
  '/api/playlist/import': { POST: handleImportNeteasePlaylist },
  '/api/playlist/update': { POST: handleUpdatePlaylist },
  '/api/subPlaylist/create': { POST: handleSubscribePlaylist },
  '/api/playlist/delete': { POST: handleDeletePlaylist },
  '/api/subPlaylist/delete': { POST: handleUnsubscribePlaylist },
  '/api/playlist/detail': { GET: handleGetPlaylistDetail },
  '/api/playlist/add-song': { POST: handleAddPlaylistSong },
  '/api/playlist/sort-song': { POST: handleSortPlaylistSongs },
  '/api/playlist/remove-song': { POST: handleRemovePlaylistSong },
  '/api/playlist/discover': { GET: handleGetDiscoverPlaylists },
  '/api/playlist/search': { GET: handleSearchPlaylists },
  '/api/playlist/info': { GET: handleGetPlaylistInfo },
  '/api/share/token': { GET: handleCreateShareToken },
  '/api/share/resolve': { GET: handleResolveShareToken },
  '/api/song/detail': { GET: handleGetSongDetail },
  '/api/song/lyric': { GET: handleGetSongLyric, POST: handleSaveSongLyric },
  '/api/song/lyric/refetch': { POST: handleRefetchSongLyric },
  '/api/song/stats': { GET: handleGetSongStats },
  '/api/song/tags': { GET: handleGetHotSongTags },
  '/api/song/similar': { GET: handleGetSimilarSongs },
  '/api/song/tag': { GET: handleGetSongTags, POST: handleAddSongTag },
  '/api/song/tag/delete': { POST: handleDeleteSongTag },
  '/api/song/share': { GET: handleGetSongShareCount, POST: handleReportSongShare },
  '/api/song/comment': { GET: handleGetComments, POST: handleAddComment },
  '/api/song/comment/count': { GET: handleGetCommentCount },
  '/api/song/comment/like': { POST: handleToggleCommentLike },
  '/api/song/comment/delete': { POST: handleDeleteComment },
  '/api/wish/list': { GET: handleGetWishes },
  '/api/wish/add': { POST: handleAddWish },
  '/api/wish/like': { POST: handleToggleWishLike },
  '/api/wish/messages': { GET: handleGetWishMessages },
  '/api/wish/message/add': { POST: handleAddWishMessage },
  '/api/wish/delete': { POST: handleDeleteWish },
  '/api/notification/list': { GET: handleListNotifications },
  '/api/notification/unread': { GET: handleNotificationUnreadCount },
  '/api/notification/read': { POST: handleMarkNotificationsRead },
  '/api/notification/delete': { POST: handleDeleteNotification },
  '/api/playlist/share': { GET: handleGetPlaylistShareCount, POST: handleReportPlaylistShare },
  '/api/song/theme-color': { GET: handleGetSongThemeColor },
  '/api/song/direct-url': { GET: handleSongDirectUrl },
  // 图片代理：<img> 无法自定义请求头，必须免 token，仅转发 https 图片
  '/api/img/proxy': { GET: handleImageProxy },
  // 通用文件服务：上传到 Backblaze B2，下载经 Worker 中转（带 CORS 与边缘缓存）
  '/api/file/upload': { POST: handleFileUpload },
  '/api/file/delete': { POST: handleFileDelete },
  '/api/file': { GET: handleFileDownload },
  '/api/song/meta': { POST: handleUpdateSongMeta },
  '/api/status': { GET: handleServerStatus },
  '/api/health': { GET: handleHealthCheck },
}

/** 免 token 白名单：登录注册、服务状态与错误上报；歌曲直连地址必须携带有效用户 token */
export const PUBLIC_PATHS = new Set([
  '/api/user/auto',
  '/api/user/login',
  '/api/user/refresh',
  '/api/user/register',
  '/api/user/register/status',
  // 服务状态页：公开可查，不含任何用户数据
  '/api/status',
  // 健康检查：业务处理不查库、不请求上游，用于接口测速
  '/api/health',
  // 错误上报：登录失效（401）时也要能记录，token 有则关联用户、无则匿名
  '/api/error-log/report',
  // 图片代理：浏览器 <img> / canvas 加载无法携带自定义头，只能免 token
  '/api/img/proxy',
  // 文件下载：浏览器 <img> / 下载无法携带自定义头，只能免 token
  '/api/file',
])

export function isPublicPath(path: string) {
  return PUBLIC_PATHS.has(path)
}

/** 按 path + method 解析处理函数 */
export function matchRoute(path: string, method: string): RouteHandler | undefined {
  return ROUTES[path]?.[method as 'GET' | 'POST']
}

/** 已确认存在的用户 id 缓存：userId → 校验时间戳（isolate 内存，5 分钟有效） */
