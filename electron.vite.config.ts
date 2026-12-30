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
        entry: resolve('server/main.ts')
      },
      rollupOptions: {
        external: ['node-pty', 'duck-duck-scrape']
      }
    }
  },
  preload: {
    build: {
      lib: {
        entry: resolve('server/preload.ts')
      }
    }
  },
  renderer: {
    root: resolve('client'),
    publicDir: resolve('public'),
    build: {
      rollupOptions: {
        input: resolve('client/index.html')
      },
      rolldownOptions: {
        input: resolve('client/index.html')
      }
    },
    server: {
      allowedHosts: true,
      fs: {
        allow: [resolve('.'), resolve('client'), resolve('server')]
      }
    },
    resolve: {
      alias: {
        '@renderer': resolve('client/src')
      }
    },
    plugins: [react(), ortWasmShims]
  }
})
