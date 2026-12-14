import { resolve } from 'node:path'
import process from 'node:process'
import { readFileSync } from 'node:fs'
import { VantResolver } from '@vant/auto-import-resolver'
import vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import Icons from 'unplugin-icons/vite'
import Components from 'unplugin-vue-components/vite'
import legacy from '@vitejs/plugin-legacy'
import { defineConfig, loadEnv } from 'vite'

/** 读取根 package.json 版本号，构建时注入到前端 */
const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf-8'))
const APP_VERSION = pkg.version
const BUILD_TIME = new Date().toISOString().slice(0, 19).replace('T', ' ')

/**
 * 移除 Vant 图标：Vant 各组件样式会连带引入 icon/index.css（图标字体与字形类），
 * 项目已全站改用 Iconify（AppIcon），这里把这类样式引用替换为空模块，
 * 产物中不再出现 vant-icon 字体与任何 van-icon 字形定义。
 */
function stripVantIconCss() {
  const EMPTY_ID = '\0vant-icon-removed'
  return {
    name: 'strip-vant-icon-css',
    enforce: 'pre' as const,
    resolveId(id: string, importer?: string) {
      const fromVant = importer?.replace(/\\/g, '/').includes('/vant/es/')
      if (id.endsWith('icon/index.css') && fromVant)
        return EMPTY_ID
      return null
    },
    load(id: string) {
      if (id === EMPTY_ID)
        return '/* Vant 图标样式已移除 */'
      return null
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxyTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:3000'

  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __BUILD_TIME__: JSON.stringify(BUILD_TIME),
    },
    plugins: [
      stripVantIconCss(),
      UnoCSS(),
      vue(),
      // Iconify 图标按需编译：只在构建时打包真正引用到的 Phosphor 图标，不请求运行时接口
      Icons({ compiler: 'vue3', scale: 1, defaultClass: 'app-icon' }),
      Components({
        resolvers: [
          VantResolver(),
        ],
      }),
      // 兼容老电视/机顶盒浏览器：额外产出 nomodule 包 + core-js polyfill
      legacy({
        targets: ['chrome >= 49', 'chromeAndroid >= 49', 'safari >= 10', 'ios >= 10'],
        // 现代包按“能识别 module 的最低版本”编译，避免 Chrome 64~79 / iOS 12 这类
        // 支持 module 但不支持 ?. / ?? 的浏览器被误判为现代后解析失败白屏
        modernTargets: 'chrome >= 64, chromeAndroid >= 64, edge >= 79, firefox >= 67, safari >= 12, ios >= 12',
        renderLegacyChunks: true,
      }),
    ],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
