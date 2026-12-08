import { defineConfig } from 'vite'

export default defineConfig({
  base: '/app/',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        index: 'index.html',
        landing: 'landing.html',
      },
    },
  },
})
