import { defineConfig } from 'vite';

// オンライン対戦のサーバー(Node)を server-dist/ にビルドする(npm run serve)。
// 公開用の play/ には決して書き込まない(outDir を分け、public の複写もしない)。
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'server/main.ts',
    outDir: 'server-dist',
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'node20',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'main.js' } },
  },
});
