import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const base = '/F1Logviewer/'

/**
 * ライブ用の中継。OpenF1 のリアルタイムデータは有料アカウントの認証が必要なので、
 * 認証情報をブラウザに渡さず、手元の開発サーバーがトークンを付けて取り次ぐ。
 */
function openf1Proxy(username: string, password: string): Plugin {
  let token = ''
  let expires = 0
  const getToken = async () => {
    if (Date.now() < expires) return token
    const res = await fetch('https://api.openf1.org/token', {
      method: 'POST',
      body: new URLSearchParams({ username, password }),
    })
    if (!res.ok) throw new Error(`OpenF1の認証に失敗しました (${res.status})`)
    const data = (await res.json()) as { access_token: string; expires_in: number | string }
    token = data.access_token
    expires = Date.now() + (Number(data.expires_in) - 60) * 1000
    return token
  }
  return {
    name: 'openf1-proxy',
    configureServer(server) {
      server.middlewares.use(`${base}openf1`, async (req, res) => {
        try {
          const upstream = await fetch(`https://api.openf1.org${req.url}`, {
            headers: { Authorization: `Bearer ${await getToken()}` },
          })
          res.statusCode = upstream.status
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json')
          res.end(Buffer.from(await upstream.arrayBuffer()))
        } catch (e) {
          server.config.logger.error(String(e))
          res.statusCode = 502
          res.end()
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // VITE_ を付けない変数なので、ビルド成果物に含まれることはない
  const env = loadEnv(mode, process.cwd(), 'OPENF1_')
  const live = command === 'serve' && !!env.OPENF1_USERNAME && !!env.OPENF1_PASSWORD
  return {
    base,
    define: { __LIVE_PROXY__: JSON.stringify(live) },
    plugins: [react(), ...(live ? [openf1Proxy(env.OPENF1_USERNAME, env.OPENF1_PASSWORD)] : [])],
  }
})
