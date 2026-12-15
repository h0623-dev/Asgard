import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Capacitor WebView는 파일 상대 경로로 로드하므로 base를 상대 경로로 둔다.
  base: './',
  server: { host: true, port: 5173 },
  build: { target: 'es2022', outDir: 'dist', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
