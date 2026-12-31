import { defineConfig } from 'vite'
import { themePlugin } from './theme-css.mjs'
// The existing Mira bridge (port 4318) stays the backend; /api is proxied to it in dev.
export default defineConfig({
  plugins: [themePlugin()],
  server: { port: 5180, proxy: { '/api': 'http://127.0.0.1:4318' } },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers', 'onnxruntime-web'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 700, rollupOptions: { input: ['index.html', 'capture.html', 'phone.html', 'quick.html', 'wall.html'], output: { manualChunks: { three: ['three'], gsap: ['gsap'] } } } },
})
