<script setup lang="ts">
/**
 * 统一图标组件 —— 基于 Iconify 的 Phosphor 图标集
 *
 * 构建时按需编译：只有这里登记、且被模板真正用到的图标才会进入产物，
 * 不请求任何运行时图标接口。
 *
 * name 一律使用 Phosphor 的真实图标名（如 heart、music-notes、caret-right），
 * 新增图标请先在下方 ICONS 里登记导入。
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
import IconChartBar from '~icons/ph/chart-bar'
import IconLink from '~icons/ph/link-simple'
import IconQuestion from '~icons/ph/question'

const props = withDefaults(defineProps<{
  /** Phosphor 图标名（如 arrow-left、trash、heart-fill） */
  name: string
  /** 尺寸：数字按 px 处理，字符串原样使用（如 '1.2em'） */
  size?: number | string
  /**
   * 颜色：不传时不写内联样式，交给 CSS / 父级文字颜色决定。
   * 之前默认写死 currentColor，内联样式优先级高于 class，导致
   * `.xxx-icon { color: ... }` 这类样式全部失效（图标显示成黑色）
   */
  color?: string
}>(), {
  size: 16,
  color: '',
})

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
  'chart-bar': IconChartBar,
  'link-simple': IconLink,
  'question': IconQuestion,
}

/** 查到映射就用对应图标，未登记时回退问号，避免整块空白 */
const icon = computed(() => ICONS[props.name] || ICONS.question)

const iconStyle = computed(() => {
  // 数字与纯数字字符串按 px 处理，其余（1.2em / .9rem）原样使用
  const raw = String(props.size)
  const numeric = typeof props.size === 'number' || /^\d+(\.\d+)?$/.test(raw)
  const style: Record<string, string> = { fontSize: numeric ? `${raw}px` : raw }
  // 只有显式传了颜色才写内联样式，否则让 CSS 生效
  if (props.color)
    style.color = props.color
  return style
})
</script>

<template>
  <component :is="icon" :style="iconStyle" />
</template>
