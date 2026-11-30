import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import InstallPrompt from './components/InstallPrompt'
import { initSubmissionSync } from './db'
import './index.css'
import './redesign.css'

// PWA service worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  })
}

// 启动离线提交队列同步（网络恢复自动重试 + 首屏补刷）
initSubmissionSync()

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('root element not found')

// 首屏壳（构建期由 scripts/inline-critical-css.mjs 注入到 #root 里的纯 HTML 刊头）：
// createRoot().render() 只接管 #root 的子树，不会删掉已存在的兄弟节点 ⇒ 必须自己摘。
// 摘早了没用、摘晚了会让壳与真首屏重叠一帧 ⇒ 就在这里，挂载前一步。
document.getElementById('boot-shell')?.remove()

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <HashRouter>
      <App />
      <InstallPrompt />
    </HashRouter>
  </React.StrictMode>,
)
