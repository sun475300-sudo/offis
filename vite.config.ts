import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import { createOffisMiddleware } from './server/llm-gateway.mjs';

export default defineConfig(({ mode }) => {
  // Server-only values: never expose this object through Vite's `define`.
  const serverEnv = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const gateway = createOffisMiddleware({ env: serverEnv });
  return {
    // Old VITE_* credential names must not be bundled via import.meta.env.
    envPrefix: 'VITE_PUBLIC_',
    plugins: [{
      name: 'offis-local-llm-gateway',
      configureServer(server) { server.middlewares.use(gateway); },
      configurePreviewServer(server) { server.middlewares.use(gateway); },
    }],
    // Electron의 file:// 프로토콜에서 상대경로 사용
    base: './',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 3000,
      strictPort: true,
      open: false, // Electron이 직접 열기 때문에 브라우저 자동열기 비활성화
    },
    build: {
      outDir: 'dist',
      rollupOptions: {
        input: { main: 'index.html', worker: 'auto.html' },
        output: {
          // Vite 8 / rolldown only accepts manualChunks as a function.
          // The object form { pixi: ['pixi.js'] } worked under rollup but
          // throws "manualChunks is not a function" now.
          manualChunks(id: string) {
            if (id.includes('node_modules/pixi.js') || id.includes('node_modules/@pixi/')) {
              return 'pixi';
            }
          },
        },
      },
    },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  };
});
