import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import tauriConfig from './src-tauri/tauri.conf.json' with { type: 'json' }

export default defineConfig({
  plugins: [vue(), {
    name: 'compact-emoji-search',
    enforce: 'pre',
    transform(raw, id) {
      if (!/\/emojibase-data\/(en|ru)\/compact\.json$/.test(id)) return
      // The picker already maps skin variants via shortcodes. Keep only the localized search index.
      const data: Record<string, unknown>[] = JSON.parse(raw)
      return JSON.stringify(data.filter(item => item.group !== undefined && item.group !== 2)
        .map(({ unicode, label, tags, group, order }) => ({ unicode, label, tags, group, order })))
    },
  }],
  optimizeDeps: { include: ['markdown-it', 'qrcode', 'katex', 'highlight.js/lib/common', 'reka-ui', '@lucide/vue', 'vue', 'vue-i18n'] },
  define: { __APP_VERSION__: JSON.stringify(tauriConfig.version) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  clearScreen: false,
  server: {
    host: process.env.TAURI_DEV_HOST || '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/var/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,jks,keystore}', '**/.git/**', '**/var/**', '**/src-tauri/**'] },
  },
  build: {
    target: ['es2022', 'chrome105', 'safari16'],
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vue', test: /[\\/]node_modules[\\/](?:vue|@vue|vue-i18n|@intlify)[\\/]/ },
            { name: 'emoji', test: /[\\/]node_modules[\\/]emojibase-data[\\/]en[\\/]shortcodes[\\/]/ },
            { name: 'reka', test: /[\\/]node_modules[\\/]reka-ui[\\/]/ },
          ],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], restoreMocks: true },
})
