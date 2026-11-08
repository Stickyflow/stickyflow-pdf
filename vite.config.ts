import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// The viewer page and the service worker, built next to each other; the manifest comes from public.
export default defineConfig({
  base: './',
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
