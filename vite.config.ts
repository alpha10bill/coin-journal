import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// 배포본에만 CSP를 넣는다. 토큰이 api.github.com 밖으로 나가지 못하게 막는 용도.
// (개발 서버는 인라인 스크립트와 웹소켓이 필요해 제외)
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const cspPlugin: Plugin = {
  name: 'inject-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
  ],
}

export default defineConfig({
  base: './',
  plugins: [react(), cspPlugin],
})
