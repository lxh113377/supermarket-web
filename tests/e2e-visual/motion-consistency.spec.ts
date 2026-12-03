import { test, expect, type Page } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { watchErrors, type ErrorWatch } from '../e2e/helpers/watchErrors'
import { stripComments } from '../../scripts/lib/a11y-rules.mjs'

/**
 * 动效一致性闸（2026-10-23 新增，量的是「动效」维度里此前没人管的部分）。
 *
 * 为什么必须有：动效的「高级感」几乎不来自曲线本身多讲究，而来自**全站用同一套**。
 * 一个页面里混进两种 easing，人会读出「这是几个人分别写的」—— 这正是 award 站与
 * 模板站的分水岭。2026-10-23 实测（渲染后 computed style，不是 grep 源码）：
 *   - 五个入场动画里四个用 cubic-bezier(0.16,1,0.3,1)，唯独 animate-fade-in 用裸 ease
 *     （3 处元素受影响）⇒ 本笔已统一；
 *   - 时长全部落在 50ms 网格上（0.15/0.2/0.25/0.3/0.35/0.4/0.5/0.8/1.5/26s）⇒ 本件守住它。
 *
 * 钉两件事：
 *   ① animation-timing-function 只能是「在册曲线」之一。在册 = 代码里已确立的三条贝塞尔
 *      （标准 ease-out / 快出缓收的展示曲线 / 强调曲线）+ linear（跑马灯与骨架屏这类
 *      **匀速循环**必须线性，用缓动会一顿一顿）。裸 ease、ease-in、steps() 一律拒。
 *   ② animation-duration 每个值必须是 50ms 的整数倍。网格本身不是审美要求，是
 *      「不许再随手新增一档」的锁：本轮实测时长之所以干净，正因为只有 4 个动画定义；
 *      一旦有人写 0.22s，网格就破了。
 *
 * ③ transition-property 不得是 all（2026-10-24 接闸，见文件末尾那条源码棘轮）。
 *   上一轮（2026-10-23）这里写的是「刻意不钉」，理由是要先量清「改成显式属性后视觉无
 *   差异」再立，别拿判据逼出一堆无验证的改动。本轮把那两个前提量完了才接：
 *     · 真实鼠标 hover/focus 实测（不是 dispatchEvent —— 那种写法改不了 :hover 伪类，
 *       我第一版就是这么拿到"零触发"的假读数）：全站实际过渡到的属性只有
 *       background-color / color / box-shadow / transform 四类，**没有一个布局属性**；
 *     · 而 transition-all 的代价是实测出来的：造元素改 width/height/padding-left，
 *       改前 transitionrun 确实报出这三个布局属性在补间（⇒ 每次尺寸变化都走重排动画），
 *       换成 Tailwind 的 transition 默认档后归零，而上面那四类 hover 反馈一条没丢。
 *   ⇒ 所以替换是"去掉没人用的补间"，不是"改审美"，视觉无差异由这两组实测背书。
 *   顺带记一处数字对账：上一轮注释写「全站 163 处」，本轮按 src 下 tsx/ts/css 全量实测
 *   是 **49 处 / 20 文件**（含 index.css 的 7 个共享类）。163 在任何口径下都复现不出来，
 *   留在此处以免下一个人拿它当分母。
 */

const VIEWPORT = { width: 1280, height: 900 }

const ROUTES: Array<[string, string]> = [
  ['home', '/#/'],
  ['shop', '/#/shop'],
  ['detail', '/#/product/p_46'],
  ['cart', '/#/cart'],
  ['assistant', '/#/assistant'],
  ['category-life', '/#/category/life'],
  ['service-form', '/#/service/delivery'],
  ['admin', '/#/admin'],
]

/** 在册曲线：四条贝塞尔 + linear（匀速循环用） */
const ALLOWED_EASING = new Set([
  'cubic-bezier(0.4, 0, 0.2, 1)',    // Tailwind 默认 ease（material standard）：过渡用
  'cubic-bezier(0.16, 1, 0.3, 1)',   // 入场动画专用：快出缓收，有「落位」感
  'cubic-bezier(0, 0, 0.2, 1)',      // ease-out 强调曲线：路由进度条
  'linear',                           // 跑马灯 / 骨架屏：循环位移必须匀速
  /**
   * ease-in-out（= CSS 关键字 ease-in-out，也是 Tailwind 内置 animate-pulse / animate-ping
   * 的 timing function）。2026-10-23 补，触发原因是一次「判据看不见的真缺口」：
   *   HomePage 的营业状态点用 animate-pulse（呼吸灯 = 正在营业，语义正确），而 Tailwind
   *   内置 pulse 的曲线就是 cubic-bezier(0.4, 0, 0.6, 1)。该状态点**只在营业中渲染**
   *   ⇒ 判据此前从未扫到它；直到本轮修好「营业状态冻结」bug，状态真的会翻成营业中，
   *   这个元素才第一次出现在取样面上并被判为离群。
   * 为什么补白名单而不是改代码：① 呼吸灯用 pulse 是正确的语义选择，为迁就判据换曲线是
   *   本末倒置；② 白名单原缺的是**基础曲线族** —— config 里 shimmer 用 ease-in-out 关键字、
   *   浏览器 computed 值同样归一成这条 cubic-bezier，证明缺的不是某个特例；③ 判据口径是
   *   「离群」而非「少」：standard / decelerate / ease-in-out 这三条本来就是 Tailwind 设计
   *   系统的一部分，排除它们会让判据对内置动效系统性误报。
   * 边界：只放行 ease-in-out 本身，**不放行任意自造 cubic-bezier** —— 新曲线仍须进白名单
   *   并写明可证伪理由（本文件既有口径不变）。
   */
  'cubic-bezier(0.4, 0, 0.6, 1)',
])

const DUR_STEP_MS = 50

let errs: ErrorWatch
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page)
})
test.afterEach(() => errs.assertClean())

interface Violation { kind: string; value: string; cls: string; txt: string }

async function scan(page: Page): Promise<{ animated: number; violations: Violation[] }> {
  return page.evaluate(([allowed, step]) => {
    const ALLOWED = new Set(allowed as string[])
    /**
     * CSS 多值列表按逗号切分 —— 但**函数内的逗号不是分隔符**。
     * 首版直接 .split(',')，于是 cubic-bezier(0.16, 1, 0.3, 1) 被切成四段（报出
     * 「1」「0.3」「1)」这类碎片，20 处假阳性）—— 那是判据自己的解析缺陷。
     * 按括号深度切。必须内联在 evaluate 里：这段代码序列化后在浏览器执行，
     * 拿不到本文件 Node 侧的外层函数（本仓踩过同形坑）。
     */
    const splitCssList = (value: string): string[] => {
      const out: string[] = []
      let depth = 0
      let cur = ''
      for (const ch of value) {
        if (ch === '(') depth++
        else if (ch === ')') depth = Math.max(0, depth - 1)
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue }
        cur += ch
      }
      if (cur.trim()) out.push(cur.trim())
      return out
    }
    const out: Array<{ kind: string; value: string; cls: string; txt: string }> = []
    let animated = 0
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const cs = getComputedStyle(el)
      const cls = String(el.className).slice(0, 44)
      const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16)

      // ① keyframe 动画（动画名非 none）
      const name = cs.animationName
      if (name && name !== 'none') {
        animated++
        for (const f of splitCssList(cs.animationTimingFunction)) {
          if (!ALLOWED.has(f)) out.push({ kind: '缓动不在册', value: f, cls, txt })
        }
        for (const raw of splitCssList(cs.animationDuration)) {
          const ms = raw.endsWith('ms') ? parseFloat(raw) : parseFloat(raw) * 1000
          if (!isFinite(ms) || Math.abs(ms % step) > 0.001) out.push({ kind: '时长不在网格', value: raw, cls, txt })
        }
      }

      // ② CSS 过渡（transition）——**第 96 轮 R10 补的覆盖面**。
      // 一手动因：admin 路由一个 keyframe 动画都没有（实测 0 个 animation、440 个 transition），
      // 于是「一个动画元素都没扫到 ⇒ 页面没渲染」这条守卫在 admin 上**永远为真**，
      // 那条用例结构性不可通过（CI run 47209358609 + 本机均可复现）。
      // 更本质的是：这条判据的名字叫「动效一致性」，而"一个页面混进两种 easing"这件事
      // 在 transition 上和 animation 上是同一个病 —— 只测一半等于漏一半。
      // 实测 admin 的 transition 缓动分布：449 条 cubic-bezier(0.4,0,0.2,1) + 1 条入场曲线，
      // 时长 361×0.15s / 71×0.2s / 17×0.25s / 1×0.35s —— 全部在册、全部落在 50ms 网格。
      const tdList = splitCssList(cs.transitionDuration)
      const tpList = splitCssList(cs.transitionProperty)
      const hasTransition = tdList.some((d) => d !== '0s') && tpList.some((p) => p !== 'none')
      if (hasTransition) {
        animated++
        // 只检查**真的会跑**的那些（property 为 none 或 duration 为 0s 的跳过）
        for (let i = 0; i < Math.max(tdList.length, tpList.length); i++) {
          const dur = tdList[i % tdList.length]
          const prop = tpList[i % tpList.length]
          if (prop === 'none' || dur === '0s') continue
          const tf = splitCssList(cs.transitionTimingFunction)[i % splitCssList(cs.transitionTimingFunction).length]
          if (tf && !ALLOWED.has(tf)) out.push({ kind: '过渡缓动不在册', value: tf, cls, txt })
          const ms = dur.endsWith('ms') ? parseFloat(dur) : parseFloat(dur) * 1000
          if (!isFinite(ms) || Math.abs(ms % step) > 0.001) out.push({ kind: '过渡时长不在网格', value: dur, cls, txt })
        }
      }
    }
    return { animated, violations: out }
  }, [[...ALLOWED_EASING], DUR_STEP_MS] as [string[], number])
}

async function login(page: Page) {
  const keyInput = page.getByLabel('管理密钥')
  if (await keyInput.isVisible().catch(() => false)) {
    await keyInput.fill('stub-any-key')
    await page.getByRole('button', { name: '进入后台' }).click()
    await expect(keyInput).toBeHidden()
  }
}

for (const [name, route] of ROUTES) {
  test(name + '：动效曲线在册、时长在 50ms 网格上', async ({ page }) => {
    await page.setViewportSize(VIEWPORT)
    await page.goto(route, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1400)
    await login(page)
    const r = await scan(page)
    // 空集守卫：一个动画都没扫到说明页面没渲染，不能读成「动效都合规」
    expect(r.animated, name + ' 一个动画元素都没扫到 ⇒ 页面没渲染（别把空集读成通过）').toBeGreaterThan(0)
    expect(
      r.violations,
      name + ' 有 ' + r.violations.length + ' 处动效离群（扫到 ' + r.animated + ' 个动画元素）：\n' +
        r.violations.slice(0, 10).map((v) => '  ' + v.kind + ' ' + v.value + '  [' + v.cls + '] «' + v.txt + '»').join('\n'),
    ).toEqual([])
  })
}

/**
 * 自证：注入一个「裸 ease + 非网格时长」的动画，两条腿都必须被点名。
 * 没有这条，本判据可能只是「读不到就算合规」的装饰 —— 而本轮实测前，
 * animate-fade-in 用的正是裸 ease，它全站跑了 3 处都没人发现。
 */
test('判据自证：注入裸 ease 与 0.22s 时长，两条腿都必须点名', async ({ page }) => {
  await page.setViewportSize(VIEWPORT)
  await page.goto('/#/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const base = await scan(page)
  expect(base.violations.length, '对照组：当前面本应零违例，若非零则下面的断言没有意义').toBe(0)
  await page.evaluate(() => {
    // adoptedStyleSheets 而不是 style 属性：本页 CSP 是 style-src self，inline style 会被拦
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(
      '@keyframes probe-off{from{opacity:.5}to{opacity:1}}' +
        '#mo-probe{position:fixed;left:8px;top:8px;z-index:99999;width:60px;height:20px;' +
        'background:#1c1917;animation:probe-off 0.22s ease both}',
    )
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
    const d = document.createElement('div')
    d.id = 'mo-probe'
    document.body.appendChild(d)
  })
  await page.waitForTimeout(250)
  const r = await scan(page)
  const hitEase = r.violations.find((v) => v.kind === '缓动不在册' && v.value === 'ease')
  expect(hitEase, '注入裸 ease 没被点名 ⇒ 本判据已失效（曲线面）').toBeTruthy()
  // 同一次注入顺带验网格腿：0.22s = 220ms 不是 50 的倍数
  const hitDur = r.violations.find((v) => v.kind === '时长不在网格' && v.value === '0.22s')
  expect(hitDur, '注入 0.22s（非 50ms 网格）没被点名 ⇒ 本判据已失效（时长面）').toBeTruthy()
})

/**
 * 源码棘轮：src 里不得出现 transition-all（2026-10-24 接闸，前提实测见文件头第 ③ 条）。
 *
 * 为什么用源码面而不是渲染面：渲染面量的是 computed transition-property，但一个类
 * 只要写了 transition-all，它在**没被 hover 时**也是 all（computed 值一样），于是渲染
 * 判据与源码判据在这里等价，而源码面更便宜、且能覆盖 ErrorBoundary 这类「正常路由
 * 永不渲染」的取样盲区（第十七轮 warm-foreground 那条棘轮立的同一课）。
 *
 * 必须剥注释再扫：这是第十七轮 a11y 判据「不剥注释 ⇒ 把注释里的标签字面量报成违规」
 * 的同一课。本文件头部与 index.css 的注释里都含 transition-all 这个字面量（正是在解释
 * 为什么不用它），不剥就会自己判红自己，而人们接着会去改写注释而不是改代码。
 * stripComments 是逐字符等长替换，行号不位移 ⇒ 报出来的行号仍然对得上原文。
 */
test('源码棘轮：src 里不得有 transition-all（过渡属性必须收窄）', () => {
  const srcRoot = join(process.cwd(), 'src')
  const files: string[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      const p2 = join(d, e.name)
      if (e.isDirectory()) { walk(p2); continue }
      if (!/\.(tsx|ts|css)$/.test(e.name)) continue
      files.push(p2)
    }
  }
  walk(srcRoot)
  expect(files.length, '一个源码文件都没读到 ⇒ 取数面坏了（别把空集读成通过）').toBeGreaterThan(40)
  const hits: string[] = []
  for (const p of files) {
    const rel = p.slice(srcRoot.length + 1).replace(/\\/g, '/')
    const raw = readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
    const code = stripComments(raw)
    code.split('\n').forEach((l, i) => {
      if (/\btransition-all\b/.test(l)) hits.push(rel + ':' + (i + 1) + '  ' + l.trim().slice(0, 90))
    })
  }
  const msg = [
    'src 出现 transition-all。Tailwind 的 transition 默认档已覆盖全站实测真正过渡到的四类属性',
    '（background-color / color / box-shadow / transform），而 all 会把 width / height /',
    'padding 这类布局属性也纳入补间 —— 实测：改尺寸时 transitionrun 确实报出它们在补间，',
    '即每次尺寸变化都走一遍重排动画。改用 transition：',
  ].join(' ')
  expect(hits, msg + '\n  ' + hits.join('\n  ')).toEqual([])
})
