/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `npm run dev` runs the front end only. To run it with the Functions, Database and Blobs locally,
// use the Netlify CLI from the repo root: `npx netlify dev` (see demo/README.md).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'server/**/*.ts'],
      exclude: ['src/main.tsx', 'src/test-setup.ts', 'src/test/**', '**/*.test.{ts,tsx}', 'server/netlify-deps.ts', 'server/testing.ts'],
      reporter: ['text', 'html'],
      thresholds: { lines: 70, functions: 70, branches: 60, statements: 70 },
    },
  },
})
