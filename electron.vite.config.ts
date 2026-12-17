import { resolve } from 'path'
import { createReadStream, existsSync } from 'fs'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

/** Serve public/openwakeword/ort/*.mjs before vite's publicDir module-import guard
 *  rejects them — onnxruntime-web dynamic-imports its wasm shim at runtime. */
const ortWasmShims: Plugin = {
  name: 'serve-ort-wasm-shims',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const match = /^\/openwakeword\/ort\/([\w.-]+\.mjs)$/.exec(req.url?.split('?')[0] ?? '')
      if (!match) return next()
      const file = resolve('public/openwakeword/ort', match[1])
      if (!existsSync(file)) return next()
      res.setHeader('content-type', 'text/javascript')
      createReadStream(file).pipe(res)
    })
  }
}

export default defineConfig({
  main: {
    build: {
      lib: {
        entry: resolve('electron/main.ts')
      },
      rollupOptions: {
        external: ['node-pty']
      }
    }
  },
  preload: {
    build: {
      lib: {
        entry: resolve('electron/preload.ts')
      }
    }
  },
  renderer: {
    publicDir: resolve('public'),
    server: {
      allowedHosts: true,
      fs: {
        allow: [resolve('.'), resolve('src/renderer'), resolve('electron')]
      }
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), ortWasmShims]
  }
})
