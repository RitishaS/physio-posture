import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Connect } from 'vite'
import { fileURLToPath } from 'node:url'

const frontend = fileURLToPath(new URL('.', import.meta.url))
const pocSources = fileURLToPath(new URL('../poc/src', import.meta.url))
const publicDir = fileURLToPath(new URL('../poc/public', import.meta.url))
const headers = { 'Content-Security-Policy': "connect-src 'self'" }

function refreshDocumentPolicy({ middlewares }: { middlewares: Connect.Server }) {
  middlewares.use((request, _response, next) => {
    // A fresh HTML response carries the policy even when the browser sends cache validators.
    if (request.headers.accept?.includes('text/html')) {
      delete request.headers['if-none-match']
      delete request.headers['if-modified-since']
    }
    next()
  })
}

export default defineConfig({
  publicDir,
  resolve: { dedupe: ['@mediapipe/tasks-vision'] },
  plugins: [react(), {
    name: 'refresh-document-policy',
    configureServer: refreshDocumentPolicy,
    configurePreviewServer: refreshDocumentPolicy,
  }],
  server: { headers, fs: { allow: [frontend, pocSources, publicDir] } },
  preview: { headers },
})
