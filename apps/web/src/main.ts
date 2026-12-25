import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import AppIcon from './components/common/AppIcon.vue'
import router from './router'
import { initPlayerService } from './services/audio-player'
import { enableRemoteControls } from './services/remote-control'
import { ensureAutoToken } from './api/user'
import { useUserStore } from './stores/user'
import 'virtual:uno.css'
// Vant 只按需引入程序化调用的组件样式；模板里的组件样式由 unplugin-vue-components 自动引入。
// 不再整包引入 vant/lib/index.css，避免把 Vant 图标字体打进产物。
import 'vant/es/toast/style/index'
import 'vant/es/dialog/style/index'
import './styles/main.scss'

// 描述文件（Web Clip）安装后以独立模式启动，单独为顶部状态栏留白
const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  || window.matchMedia('(display-mode: standalone)').matches
if (standalone)
  document.documentElement.classList.add('is-standalone')

async function bootstrap() {
  try {
    const app = createApp(App)

    app.use(createPinia())
    app.use(router)
    // 全局图标组件：模板里直接写 <AppIcon name="..." />，无需逐个导入
    app.component('AppIcon', AppIcon)

    // 初始化全局唯一的播放器服务（绑定 audio 事件）
    initPlayerService()

    // 启用键盘 / 电视遥控器按键监听（老电视上失败不影响启动）
    try {
      enableRemoteControls()
    } catch (err) {
      console.warn('[bootstrap] 遥控器监听初始化失败', err)
    }

    // 先拿 token 再挂页面，避免首屏请求在无 token 状态下触发重登/刷新循环
    // 指纹采集（内部 5s 上限）与请求（axios 10s 超时）都自带兜底，不会无限等待
    await ensureAutoToken().catch(() => null)

    // 被封禁账号：跳转封禁详情页（封禁详情页 / 登录页 / 注册页 / 状态页允许停留）
    // 主动退出后不再自动登录：直接进入登录页（服务器状态页公开可访问，不拦）
    await router.isReady().catch(() => null)
    const userStore = useUserStore()
    const path = router.currentRoute.value.path
    const onBannedPage = path.startsWith('/banned')
    const publicPage = path.startsWith('/login') || path.startsWith('/register') || path.startsWith('/status') || onBannedPage
    if (userStore.isBanned && !publicPage)
      await router.replace('/banned').catch(() => null)
    else if (!userStore.getToken() && userStore.loggedOut && !publicPage)
      await router.replace('/login').catch(() => null)

    app.mount('#app')
  } catch (err) {
    console.error('[bootstrap] 应用启动失败', err)
  } finally {
    dismissSplash()
  }
}

/** 关闭开屏动画：先淡出再从 DOM 移除（老电视浏览器可能不触发 transitionend，兜底强制移除） */
function dismissSplash() {
  const splash = document.getElementById('splash')
  if (!splash)
    return
  let removed = false
  const remove = () => {
    if (removed)
      return
    removed = true
    splash.remove()
  }
  splash.classList.add('fade-out')
  splash.addEventListener('transitionend', remove, { once: true })
  window.setTimeout(remove, 800)
}

bootstrap()
