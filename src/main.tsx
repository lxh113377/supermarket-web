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

/**
 * 把异步样式表从 media="print" 切回 all（第 96 轮 R7 引入拆分、R8 修 CSP 违规）。
 *
 * 为什么在这里做而不是在 <link onload> 里：CSP 是 script-src self，
 * 内联事件处理器会被直接拦掉。R7 上线后实测控制台报
 * 「Executing inline event handler violates ... script-src self」，
 * 而样式就永远停在 media=print => 那 88.7KB 异步 CSS 从未生效过
 * （首屏之外的页面会掉样式，R8 查展台空渲染时才暴露）。
 *
 * 现在由这段已在执行的入口 JS 负责切换：零内联脚本、CSP 安全。
 * 时机选在挂载前（同步执行）：此时 <link> 已解析过 DOM，
 * 切 media 只让浏览器重新匹配样式，不会多一次网络请求。
 */
const lazyCss = document.getElementById('lazy-css')
if (lazyCss) lazyCss.setAttribute('media', 'all')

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
