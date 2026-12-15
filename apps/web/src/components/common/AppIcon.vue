<script setup lang="ts">
/**
 * 统一图标组件 —— 基于 Iconify 的 Phosphor 图标集
 *
 * 构建时按需编译：只有这里登记、且被模板真正用到的图标才会进入产物，
 * 不请求任何运行时图标接口。
 *
 * 兼容历史 Vant 图标名：旧调用点通过 ALIASES 自动映射到对应 Phosphor 图标，
 * 新增图标请直接使用 Phosphor 名称（如 heart、music-notes、skip-forward）。
 */
import type { Component } from 'vue'
import { computed } from 'vue'
import IconArrowLeft from '~icons/ph/arrow-left'
import IconArrowUpRight from '~icons/ph/caret-right'
import IconCaretUp from '~icons/ph/caret-up'
import IconCaretDown from '~icons/ph/caret-down'
import IconRotate from '~icons/ph/arrows-clockwise'
import IconOrderedList from '~icons/ph/list-numbers'
import IconPencil from '~icons/ph/pencil-simple'
import IconSearch from '~icons/ph/magnifying-glass'
import IconClear from '~icons/ph/x-circle-fill'
import IconTrash from '~icons/ph/trash'
import IconClose from '~icons/ph/x'
import IconList from '~icons/ph/list'
import IconShare from '~icons/ph/share-network'
import IconPlus from '~icons/ph/plus'
import IconDiamond from '~icons/ph/diamond'
import IconDiamondFill from '~icons/ph/diamond-fill'
import IconCrown from '~icons/ph/crown-simple-fill'
import IconMusic from '~icons/ph/music-notes'
import IconStar from '~icons/ph/star'
import IconStarFill from '~icons/ph/star-fill'
import IconMore from '~icons/ph/dots-three-bold'
import IconMoreVertical from '~icons/ph/dots-three-vertical-bold'
import IconUser from '~icons/ph/user'
import IconBell from '~icons/ph/bell'
import IconPlay from '~icons/ph/play'
import IconPause from '~icons/ph/pause'
import IconPlayCircle from '~icons/ph/play-circle'
import IconComment from '~icons/ph/chat-circle-dots'
import IconChat from '~icons/ph/chat-circle'
import IconLock from '~icons/ph/lock-simple'
import IconHeart from '~icons/ph/heart'
import IconHeartFill from '~icons/ph/heart-fill'
import IconSmiley from '~icons/ph/smiley'
import IconFileText from '~icons/ph/file-text'
import IconGear from '~icons/ph/gear-six'
import IconImage from '~icons/ph/image'
import IconPhone from '~icons/ph/phone'
import IconInfo from '~icons/ph/info'
import IconMail from '~icons/ph/envelope-simple'
import IconCheckCircle from '~icons/ph/check-circle-fill'
import IconEye from '~icons/ph/eye'
import IconEyeSlash from '~icons/ph/eye-slash'
import IconFlower from '~icons/ph/flower-lotus'
import IconFire from '~icons/ph/fire'
import IconBulb from '~icons/ph/lightbulb'
import IconClock from '~icons/ph/clock'
import IconUmbrella from '~icons/ph/umbrella'
import IconBookmark from '~icons/ph/bookmark-simple'
import IconDesktop from '~icons/ph/desktop'
import IconSpeaker from '~icons/ph/speaker-high'
import IconLocation from '~icons/ph/map-pin'
import IconCake from '~icons/ph/cake'
import IconGift from '~icons/ph/gift'
import IconSparkle from '~icons/ph/sparkle'
import IconMic from '~icons/ph/microphone-stage'
import IconBrush from '~icons/ph/paint-brush'
import IconFlag from '~icons/ph/flag'
import IconFilm from '~icons/ph/film-strip'
import IconLightning from '~icons/ph/lightning'
import IconVinyl from '~icons/ph/vinyl-record'
import IconPlaylistPlus from '~icons/ph/list-plus'
import IconDownload from '~icons/ph/download-simple'
import IconQuestion from '~icons/ph/question'

/** 已登记图标：新增图标需要在这里补一行导入 + 一条映射 */
const ICONS: Record<string, Component> = {
  'arrow-left': IconArrowLeft,
  'caret-right': IconArrowUpRight,
  'caret-up': IconCaretUp,
  'caret-down': IconCaretDown,
  'arrows-clockwise': IconRotate,
  'list-numbers': IconOrderedList,
  'pencil-simple': IconPencil,
  'magnifying-glass': IconSearch,
  'x-circle-fill': IconClear,
  'trash': IconTrash,
  'x': IconClose,
  'list': IconList,
  'share-network': IconShare,
  'plus': IconPlus,
  'diamond': IconDiamond,
  'diamond-fill': IconDiamondFill,
  'crown-simple-fill': IconCrown,
  'music-notes': IconMusic,
  'star': IconStar,
  'star-fill': IconStarFill,
  'dots-three': IconMore,
  'dots-three-vertical': IconMoreVertical,
  'user': IconUser,
  'bell': IconBell,
  'play': IconPlay,
  'pause': IconPause,
  'play-circle': IconPlayCircle,
  'chat-circle-dots': IconComment,
  'chat-circle': IconChat,
  'lock-simple': IconLock,
  'heart': IconHeart,
  'heart-fill': IconHeartFill,
  'smiley': IconSmiley,
  'file-text': IconFileText,
  'gear-six': IconGear,
  'image': IconImage,
  'phone': IconPhone,
  'info': IconInfo,
  'envelope-simple': IconMail,
  'check-circle-fill': IconCheckCircle,
  'eye': IconEye,
  'eye-slash': IconEyeSlash,
  'flower-lotus': IconFlower,
  'fire': IconFire,
  'lightbulb': IconBulb,
  'clock': IconClock,
  'umbrella': IconUmbrella,
  'bookmark-simple': IconBookmark,
  'desktop': IconDesktop,
  'speaker-high': IconSpeaker,
  'map-pin': IconLocation,
  'cake': IconCake,
  'gift': IconGift,
  'sparkle': IconSparkle,
  'microphone-stage': IconMic,
  'paint-brush': IconBrush,
  'flag': IconFlag,
  'film-strip': IconFilm,
  'lightning': IconLightning,
  'vinyl-record': IconVinyl,
  'list-plus': IconPlaylistPlus,
  'download-simple': IconDownload,
  'question': IconQuestion,
}

/** 历史 Vant 图标名 → Phosphor 图标名，兼容尚未改写的调用点 */
const ALIASES: Record<string, string> = {
  'arrow': 'caret-right',
  'arrow-up': 'caret-up',
  'arrow-down': 'caret-down',
  'replay': 'arrows-clockwise',
  'sort': 'list-numbers',
  'edit': 'pencil-simple',
  'search': 'magnifying-glass',
  'clear': 'x-circle-fill',
  'delete-o': 'trash',
  'cross': 'x',
  'close': 'x',
  'bars': 'list',
  'share-o': 'share-network',
  'add': 'plus',
  // VIP / 游戏标签：小尺寸用实心宝石，细线条菱形在 12~14px 下会被看成占位符
  'gem-o': 'diamond-fill',
  'gem': 'diamond',
  // VIP 专属标识：实心皇冠，比宝石更能体现会员价值
  'vip': 'crown-simple-fill',
  'music-o': 'music-notes',
  'star': 'star-fill',
  'star-o': 'star',
  'ellipsis': 'dots-three',
  'user-o': 'user',
  'bell': 'bell',
  'play': 'play',
  'pause': 'pause',
  'play-circle-o': 'play-circle',
  'comment-o': 'chat-circle-dots',
  'chat-o': 'chat-circle',
  'lock': 'lock-simple',
  'like': 'heart-fill',
  'liked': 'heart-fill',
  'like-o': 'heart',
  'heart-o': 'heart',
  'smile-o': 'smiley',
  'description': 'file-text',
  'setting-o': 'gear-six',
  'photograph': 'image',
  'phone-o': 'phone',
  'info-o': 'info',
  'envelop-o': 'envelope-simple',
  'success': 'check-circle-fill',
  'checked': 'check-circle-fill',
  'eye-o': 'eye',
  'closed-eye': 'eye-slash',
  'flower-o': 'flower-lotus',
  'fire-o': 'fire',
  'hot-o': 'fire',
  'bulb-o': 'lightbulb',
  'clock-o': 'clock',
  'umbrella-circle': 'umbrella',
  'bookmark-o': 'bookmark-simple',
  'desktop-o': 'desktop',
  'volume-o': 'speaker-high',
  'location-o': 'map-pin',
  'birthday-cake-o': 'cake',
  'gift-o': 'gift',
  'new-o': 'sparkle',
  'service-o': 'microphone-stage',
  'brush-o': 'paint-brush',
  'flag-o': 'flag',
  'video-o': 'film-strip',
  'flash-o': 'lightning',
  'records': 'vinyl-record',
}

const props = withDefaults(defineProps<{
  /** Phosphor 图标名；同时兼容历史 Vant 图标名 */
  name: string
  /** 尺寸：数字按 px 处理，字符串原样使用（如 '1.2em'） */
  size?: number | string
  /** 颜色，默认跟随父级文字颜色 */
  color?: string
}>(), {
  size: 16,
  color: 'currentColor',
})

/** 查到映射就用对应图标，未登记时回退问号，避免整块空白 */
const icon = computed(() => ICONS[ALIASES[props.name] || props.name] || ICONS.question)

const iconStyle = computed(() => {
  // 数字与纯数字字符串按 px 处理，其余（1.2em / .9rem）原样使用
  const raw = String(props.size)
  const numeric = typeof props.size === 'number' || /^\d+(\.\d+)?$/.test(raw)
  return {
    fontSize: numeric ? `${raw}px` : raw,
    color: props.color,
  }
})
</script>

<template>
  <component :is="icon" :style="iconStyle" />
</template>
