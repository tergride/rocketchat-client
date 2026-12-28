import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import tauriConfig from './src-tauri/tauri.conf.json' with { type: 'json' }

export default defineConfig({
  plugins: [vue()],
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
          groups: [{ name: 'vue', test: /[\\/]node_modules[\\/](?:vue|@vue|vue-i18n|@intlify)[\\/]/ }],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], restoreMocks: true },
})
