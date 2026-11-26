import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// `npm run dev:mock` (mode "mock") adds a local API with made-up data to the dev server only
// (scripts/devMockApi.ts). Builds never include it.
export default defineConfig(async ({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === 'mock' ? [(await import('./scripts/devMockApi.js')).devMockApi()] : []),
  ],
  build: {
    sourcemap: false,
  },
  test: {
    restoreMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.test.tsx'],
        },
      },
      {
        // Pure logic and server code run in plain Node: no DOM globals, real Buffer and crypto.
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'src/lib/**/*.test.ts',
            'src/styles/**/*.test.ts',
            'api/**/*.test.ts',
            'scripts/**/*.test.ts',
          ],
        },
      },
    ],
  },
}));
