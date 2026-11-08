import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// With STICKYFLOW_LOCAL set, the library comes from its sources next to this project instead of from npm, to try what is not released yet.
const local = resolve(__dirname, '../stickyflow.js/src')
const alias = process.env.STICKYFLOW_LOCAL
  ? [
      { find: /^stickyflow$/, replacement: resolve(local, 'index.ts') },
      { find: /^stickyflow\/binding$/, replacement: resolve(local, 'binding/index.ts') },
      { find: /^stickyflow\/(viewer|interaction)$/, replacement: `${local}/runtime/$1/index.ts` },
    ]
  : []

// The viewer page and the service worker, built next to each other; the manifest comes from public.
export default defineConfig({
  base: './',
  resolve: { alias },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        viewer: resolve(__dirname, 'viewer.html'),
        background: resolve(__dirname, 'src/background.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
})
