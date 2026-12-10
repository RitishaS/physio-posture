import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Connect } from 'vite'

const headers = { 'Content-Security-Policy': "connect-src 'self'" }

function refreshDocumentPolicy({ middlewares }: { middlewares: Connect.Server }) {
  middlewares.use((request, _response, next) => {
    // Vite can return a 304 without custom headers. Send a fresh document
    // so a page cached before the CSP cannot be reused without the policy.
    if (request.headers.accept?.includes('text/html')) {
      delete request.headers['if-none-match']
      delete request.headers['if-modified-since']
    }
    next()
  })
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'refresh-document-policy',
    configureServer: refreshDocumentPolicy,
    configurePreviewServer: refreshDocumentPolicy,
  }],
  server: { headers },
  preview: { headers },
})
