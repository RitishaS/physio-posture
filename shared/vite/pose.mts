import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { Connect, Plugin } from 'vite'

export const poseSources = fileURLToPath(new URL('../pose/', import.meta.url))
export const posePublic = fileURLToPath(new URL('../public/', import.meta.url))
export const poseHeaders = { 'Content-Security-Policy': "connect-src 'self'" }

function refreshDocumentPolicy({ middlewares }: { middlewares: Connect.Server }) {
  middlewares.use((request, _response, next) => {
    // Vite can return a 304 without the document's Content-Security-Policy.
    if (request.headers.accept?.includes('text/html')) {
      delete request.headers['if-none-match']
      delete request.headers['if-modified-since']
    }
    next()
  })
}

export function poseRuntime(appConfigUrl: string): Plugin {
  const resolvePackage = createRequire(appConfigUrl).resolve
  const runtimePath = 'mediapipe/wasm/'
  const runtimeFiles = new Map([
    ['vision_wasm_internal.js', 'text/javascript'],
    ['vision_wasm_internal.wasm', 'application/wasm'],
    ['vision_wasm_module_internal.js', 'text/javascript'],
    ['vision_wasm_module_internal.wasm', 'application/wasm'],
  ].map(([name, type]) => [name, {
    type, path: resolvePackage(`@mediapipe/tasks-vision/${name}`),
  }]))

  return {
    name: 'local-pose-runtime',
    configureServer(server) {
      refreshDocumentPolicy(server)
      server.middlewares.use(`${server.config.base}${runtimePath}`, async (request, response, next) => {
        const file = runtimeFiles.get(request.url?.split('?')[0].slice(1) ?? '')
        if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) return next()
        try {
          const contents = await readFile(file.path)
          response.setHeader('Content-Type', file.type)
          response.setHeader('Content-Length', contents.byteLength)
          response.end(request.method === 'HEAD' ? undefined : contents)
        } catch (error) {
          next(error)
        }
      })
    },
    configurePreviewServer: refreshDocumentPolicy,
    async generateBundle() {
      for (const [name, file] of runtimeFiles) {
        this.emitFile({ type: 'asset', fileName: `${runtimePath}${name}`, source: await readFile(file.path) })
      }
    },
  }
}
