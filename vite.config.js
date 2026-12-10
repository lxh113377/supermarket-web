import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { readFileSync, writeFileSync } from 'fs'

// 自动注入 SW 缓存版本号（build 时替换 sm-v* 为时间戳）
function swVersionPlugin() {
  return {
    name: 'sw-version-inject',
    closeBundle() {
      const swPath = path.resolve(import.meta.dirname, 'dist/sw.js')
      try {
        let content = readFileSync(swPath, 'utf-8')
        const version = `sm-v${Date.now()}`
        content = content.replace(/const CACHE_VERSION = '[^']*'/, `const CACHE_VERSION = '${version}'`)
        writeFileSync(swPath, content, 'utf-8')
        console.log(`[sw-version] CACHE_VERSION → ${version}`)
      } catch {
        // sw.js 可能不在 dist（首次 build 前），忽略
      }
    },
  }
}

// 校园打印（CampusPrint-V1）后端的本机默认入口。打印页（/print）已是该应用的静态面，
// 它的 /api 由本站同源反代：dev/preview 走这里，线上走 functions/api/[[path]].js（同一开关名）。
const CAMPUS_PRINT_ORIGIN = process.env.CAMPUS_PRINT_ORIGIN || 'http://127.0.0.1:4328'

/**
 * /api → 校园打印后端的同源反代。
 *
 * 一定要去掉 origin 与 sec-fetch-site 两个头：它的服务端有两道同源守卫
 * （Origin 必须等于自己的 PUBLIC_ORIGIN、Sec-Fetch-Site 不得是 cross-site），
 * 浏览器侧我们这里是同源请求、转发出去却带着本站的值 ⇒ 不改就必被 403
 * （2026-10-21 实测：直跳它自己的域名拿到 FORBIDDEN_ORIGIN；去掉这两头后 200）。
 * changeOrigin 让它看到 Host=自己，正好满足第一道守卫的"Host 等于 PUBLIC_ORIGIN"。
 */
function campusPrintProxy() {
  return {
    '/api': {
      target: CAMPUS_PRINT_ORIGIN,
      changeOrigin: true,
      configure(proxy) {
        proxy.on('proxyReq', (proxyReq) => {
          proxyReq.removeHeader('origin')
          proxyReq.removeHeader('sec-fetch-site')
        })
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), swVersionPlugin()],
  server: { proxy: campusPrintProxy() },
  preview: { proxy: campusPrintProxy() },
  base: './',
  test: {
    // vitest 4 读取本字段；setup 统一注册 RTL cleanup（非 globals 模式不自动清理）
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    /**
     * 钉死「有后端」这一判定环境（2026-10-24，一手 CI 红的根因修复）。
     *
     * 一手：61c7f05 的 gates step 20 判红 —— tests/DashboardAiCard.test.tsx 三条失败
     * （source=rule 徽章 / source=dify 徽章 / 接口失败降级文案）。本地跑完整 verify 链
     * 44 步全绿，CI 却红 ⇒ 典型的"本地绿 CI 红"，而这次根因不在判据也不在代码，在**环境**：
     *   vite 默认 envDir=项目根，会读根目录 .env（内有 VITE_CB_API_BASE=…pages.dev/web）
     *   ⇒ 本地 vitest 里 src/cloudbase.ts 的 IS_CLOUD = Boolean(API_BASE) 恒为 **true**；
     *   而 CI 的检出没有 .env（它是本机私有文件、不入库）⇒ 同一份代码在 CI 里 IS_CLOUD=false。
     * DashboardTab 的 AI 建议卡与聚合拉取都按 IS_CLOUD 分支（demo 模式不发请求），于是在 CI 上
     * 三条用例等不到任何 adminCall 就被早退挡掉 ⇒ 红。
     *
     * 为什么钉成非空而不是钉成空串（两边都 demo）：全仓 42 处 IS_CLOUD 里，管理端组件测试有
     * 8 个文件（ordersTab / productsTab / DashboardAiCard / inflightIntake / native-dialogs /
     * piiExportAllowlist / smallUtils / stats）只 mock 了 adminCall、没 mock cloudbase ——
     * 钉成空串会让这 8 个文件的管理组件集体走进 demo 分支（正是 CI 现在红的放大版）。
     * 钉成非空则与本地现状一致、且与 CI 首次对齐；demo 分支本身由
     * tests/dashboardTab.test.tsx 用可变 ref 显式 mock IS_CLOUD 测到（3 条，含变异验真）。
     *
     * ⚠️ 这个 env 必须存在且非空，由 tests/ciWorkflow.test.ts 的「钉死判定环境」腿守着 ——
     *   删掉它会让 IS_CLOUD 重新变成"取决于本机有没有 .env"，那批红就会复发。
     */
    env: { VITE_CB_API_BASE: '/test-api', VITE_CB_PUBLIC_API_BASE: '/test-pub' },
    // e2e（Playwright）用例由 `npm run test:e2e` / `npm run test:visual` 单独跑：它们需要真实
    // 浏览器与 server，若被 vitest 收集会因缺少 browser fixture 而失败。
    // e2e-visual 是跑生产构建的那一套（CSP 会拦 dev 注入的 <style>，几何判据只能在 prod 下成立），
    // 新增 e2e* 目录时记得一并加进来。
    // vendor/**：打印页一致性判据的权威源（上游 CampusPrint-V1，本机 --fetch / CI checkout 落这里）。
    // 不收进来就会被 vitest 当本仓测试采集（2026-10-22 一手：137→190 文件、54 个红全是上游的
    // node --test 用例，它们依赖上游自己的 fixtures 与隔离存储，在本仓环境里必红）。
    exclude: ['node_modules/**', 'dist/**', 'vendor/**', 'tests/e2e/**', 'tests/e2e-visual/**', 'tests/e2e-stub/**', 'tests/e2e-real/**'],
    // 天花板必须两两对齐（第四十六轮一手：一次 `Test timed out in 5000ms` 抓出来的系统性缺陷）：
    // tests/ 里 17 个文件在用子进程真跑入口，**每一条**的 spawnSync 预算是 30s/60s/120s，
    // 却没有一条给测试本身设超时 ⇒ 全部跑在 vitest 默认 5s 上。判据慢于 5s 时红的是夹具，
    // 不是代码；而"忽绿忽红"在共享工作树里还会被误判成并发问题（本轮单跑该文件实测 1.37s、
    // 判据自身 0.36s ⇒ 争用抖动，不是缺陷）。取"最大被调方预算 120s + 10s 余量"，
    // 并由 `tests/testCeilings.test.js` 钉住这个不等式：改小这里或改大那里的预算，都会红。
    testTimeout: 130_000,
    hookTimeout: 130_000,
    // 覆盖率棘轮（2026-09-24 对标第二轮 B1，补上一轮"暂不设阈值"的欠账）。
    // 分母钉死为 src/**：上一轮记的 43.72% 是"仅被测试加载到的文件"口径，新增未测文件不会
    // 让数字下降，可被绕过；钉死后的真实口径是 **19.68%**（页面层基本没测）。
    // 阈值取当前实测下取整（Vendure 的 reset-coverage-thresholds 做法）：只允许上升，
    // 让覆盖率下滑的改动必须显式改这里，逼出一次评审。functions/ 由 verify:backend 的
    // 101 条契约断言负责，不计入本口径。
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      reportsDirectory: './coverage',
      include: ['src/**'],
      // 打印页豁免面（2026-10-07 立，2026-10-21 随本页整体替换而收窄）。
      // 本页现在只剩"读地址 + 跳转"两件 DOM 装配事；真正有分支的逻辑（地址合法性判定）
      // 已拆到 printApp.ts 并进入分母，由 tests/printApp.test.ts 直接钉边界。
      // 老豁免面（scene/hooks/PrintForm/PrintHero/PrintSplash）随这些文件一并删除，
      // 这里保留的唯一一条就是本页组件本身 —— 它依赖真实 window.location，
      // jsdom 里只能测 mock 形状而不是行为，给它补测试要用 Playwright 跑真浏览器。
      exclude: [
        'src/**/*.d.ts',
        'src/**/index*',
        'src/pages/print/PrintPage.tsx',
      ],
      thresholds: {
        // 棘轮历史（statements）19.5 → 23 → 35 → 47 → 57 → 74 → 76 → 78 → 79（第九轮：
        // apiClient/localStore 门面专项后再加 CI 与门禁自测两文件，实测 81.11%）。
        // 第九轮按「连跑 5 次全量 --coverage」定档（台账 N4 要求的测量法，也是本轮的收工证据）：
        //   Statements 81.11 ×5 逐位一致 / Functions 76.74 ×5 一致 / Lines 82.79 ×5 一致，
        //   Branches 在 74.44 ↔ 74.48 抖 0.04pt（同一 5s 轮询时序分支，非新引入）。
        // 阈值 = 实测 −2pp 下取整，且 **branches 用最小观测值**（74.44−2→72）：
        // CI 跑 node22/ubuntu、本机 node24，历史上 branches 曾因 1 条轮询分支双跑差 0.05pt。
        // 只允许上升：让覆盖率下滑的改动必须显式改这里，逼出一次评审。
        // 第四十九轮复测（@2026-09-28，`npx vitest run --coverage` 单次，107 文件全绿）：
        //   Statements 80.50% (2329/2893)｜Branches 73.52% (1697/2308)｜Functions 76.19% (653/857)｜Lines 82.26% (2009/2442)
        //   ⇒ headroom = 1.50 / 1.52 / 2.19 / 2.26pp，比第九轮的 ~2.1pp 收窄，原因不是覆盖率掉了，
        //   而是**分母涨了**（新增门禁脚本把语句数推到 2,893）。本轮**不动地板**：并行会话在同一棵树上提交，
        //   抬地板会把别人的合法改动拦成红；把读数写在这里而不是改判据，是"棘轮要有余量"的既有口径。
        statements: 79,
        branches: 72,
        functions: 74,
        lines: 80,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    // 已移除 CloudBase JS SDK（后端迁至 Pages Functions），不再有 cloudbase-sdk 大块。
    // 阈值只作告警（真正阻断在 scripts/check-bundle-size.mjs）。
    // 2026-10-07 由 800 抬到 1000（当时 three-vendor raw 953KB 会恒告警）。
    // 2026-10-21 打印页整体替换成外站应用后本站已无 three 块，阈值维持不变：
    // 它只是告警上限，不参与任何判据（阻断在 scripts/check-bundle-size.mjs）。
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          // 路由：与 React 运行时分离，router 升级不会让 react 块的长缓存失效
          // 注意：此判断必须在 react 之前，否则会被 includes('react') 误吞
          if (id.includes('react-router')) return 'router'
          // React 运行时：最稳定的一层，适合长缓存
          if (id.includes('react') || id.includes('scheduler')) return 'react-vendor'
        },
      },
    },
  },
})
