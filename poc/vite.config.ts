import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { poseHeaders, posePublic, poseRuntime, poseSources } from '../shared/vite/pose.mts'

const poc = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  publicDir: posePublic,
  resolve: { dedupe: ['@mediapipe/tasks-vision'] },
  plugins: [react(), poseRuntime(import.meta.url)],
  server: { headers: poseHeaders, fs: { allow: [poc, poseSources, posePublic] } },
})
