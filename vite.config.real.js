// 本地「真后端 + 真浏览器」验收专用配置（第 95 轮）。
//
// 与 vite.config.stub.js 的分工：那件把 envDir 指向 tests/env-stub（内含 .env.stub 的假端点）；
// 本件不新增 env 文件，只用 **构建时注入的 process.env** —— 同一个 vite.config.js，
// VITE_CB_API_BASE=/web 就是云端模式（IS_CLOUD 由 API 地址是否配置决定，见 src/cloudbase.ts）。
//
// 为什么不复用 .env.stub：那个文件被 CC 安全网判为敏感路径（secret.pattern.env-variant），
// agent 读不到也不该绕过；而这里本来就不需要新文件 —— 环境变量就够。
import path from 'path'
import { fileURLToPath } from 'url'
import base from './vite.config.js'

const dir = path.dirname(fileURLToPath(import.meta.url))

export default {
  ...base,
  // 固定空 envDir 语义：不让根目录 .env（本机私有）泄漏进验收产物。
  // 真值全部来自 CLI 注入的那两个变量。
  envDir: path.join(dir, 'tests', 'e2e-real'),
  envPrefix: 'VITE_',
}
