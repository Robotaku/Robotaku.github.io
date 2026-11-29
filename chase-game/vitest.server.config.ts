import { defineConfig } from 'vitest/config';

// サーバーを実際に起動して確かめる結合テスト(npm run test:server)。通常の npx vitest run には含めない。
export default defineConfig({
  test: { include: ['server/test/**/*.test.ts'], environment: 'node', testTimeout: 20000 },
});
