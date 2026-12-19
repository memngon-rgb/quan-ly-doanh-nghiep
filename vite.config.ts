import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Chỉ chạy ở máy dev: nhận dữ liệu do trang iPOS Inventory gửi sang (skill "cap-nhat-inventory")
 * và lưu vào mau-bao-cao/ivt-sync/ (git bỏ qua). App (tab dev đã đăng nhập) đọc lại qua /mau-bao-cao/ivt-sync/*.json rồi ghi lên Supabase.
 */
function ivtSync(): Plugin {
  const dir = resolve(__dirname, 'mau-bao-cao/ivt-sync')
  return {
    name: 'ivt-sync',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__ivt-sync/', (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', 'https://ivt.ipos.vn')
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
        res.setHeader('Access-Control-Allow-Private-Network', 'true')
        if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return }
        if (req.method === 'GET' && req.url?.startsWith('/pull.js')) {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(readFileSync(resolve(__dirname, 'tools/ivt-sync/pull.js'), 'utf8'))
          return
        }
        if (req.method === 'GET' && req.url?.startsWith('/list')) {
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store')
          res.end(JSON.stringify(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : []))
          return
        }
        const name = (req.url ?? '').replace(/^\//, '').split('?')[0]
        if (req.method !== 'POST' || !/^[a-z0-9_-]+\.json$/.test(name)) { res.statusCode = 400; res.end('bad'); return }
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks).toString('utf8')
            JSON.parse(body)
            mkdirSync(dir, { recursive: true })
            writeFileSync(resolve(dir, name), body)
            res.end('ok')
          } catch (e) {
            res.statusCode = 500; res.end(String(e))
          }
        })
      })
    },
  }
}

// base './' để chạy được ở mọi nơi: Vercel, Hostinger (kể cả trong thư mục con).
export default defineConfig({
  base: './',
  plugins: [react(), ivtSync()],
  build: { chunkSizeWarningLimit: 900 },
})
