import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import { poseHeaders, posePublic, poseRuntime, poseSources } from '../shared/vite/pose.mts'

const frontend = fileURLToPath(new URL('.', import.meta.url))
const postureCatalog = fileURLToPath(new URL('../backend/app/schemas/static_posture_catalog.json', import.meta.url))
export function clinicApiTarget(mode: string, envDirectory = frontend) {
  return loadEnv(mode, envDirectory, 'PHYSIO_DEV_API_TARGET').PHYSIO_DEV_API_TARGET || 'http://127.0.0.1:8000'
}

export default defineConfig(({ mode }) => ({
  publicDir: posePublic,
  resolve: { dedupe: ['@mediapipe/tasks-vision'] },
  optimizeDeps: {
    include: ['react', 'react-dom/client', 'react-router', 'react/jsx-dev-runtime'],
    // The camera imports MediaPipe on demand. Use its packaged ESM directly.
    exclude: ['@mediapipe/tasks-vision'],
  },
  plugins: [react(), poseRuntime(import.meta.url)],
  server: {
    headers: poseHeaders,
    fs: { allow: [frontend, poseSources, posePublic, postureCatalog] },
    proxy: { '/api/': { target: clinicApiTarget(mode), changeOrigin: false } },
  },
}))
