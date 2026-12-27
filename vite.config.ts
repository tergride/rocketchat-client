import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  clearScreen: false,
  server: {
    host: process.env.TAURI_DEV_HOST || '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/var/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,jks,keystore}', '**/.git/**', '**/var/**', '**/src-tauri/**'] },
  },
  build: { target: ['es2022', 'chrome105', 'safari16'] },
  test: { include: ['tests/**/*.test.ts'], restoreMocks: true },
})
