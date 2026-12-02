import { defineConfig } from 'electron-vite'
import solid from '@solidjs/vite-plugin'
import type { Plugin } from 'vite'

// The renderer never talks to the network itself; everything goes through IPC.
// The policy is only injected into production builds because the dev server
// needs inline scripts and a websocket for hot reload.
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'"

function productionCsp(): Plugin {
  return {
    name: 'inhouse:production-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend'
        }
      ]
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [solid(), productionCsp()]
  }
})
