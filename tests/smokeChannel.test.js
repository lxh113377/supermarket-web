// 第 98 轮 R8：冒烟浏览器通道选择的特征化测试。
// 这是「诊断体验」改动——R1–R4 判据与退出码语义必须保持原样，这里只钉通道选择逻辑。
import { describe, it, expect } from 'vitest'
import { resolveBrowserChannel } from '../scripts/smoke-dist.mjs'

const PF86 = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const PF = 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'

// 按白名单判定「路径存在」：测试里只声明哪些路径存在，其余一律 false。
const existsFor = (present) => (p) => present.includes(p)

describe('resolveBrowserChannel（通道选择优先级）', () => {
  it('显式 SMOKE_CHANNEL 最高优先：即使本机探测到别的浏览器也照用户指定', () => {
    expect(resolveBrowserChannel({ SMOKE_CHANNEL: 'msedge' }, existsFor([CHROME]))).toBe('msedge')
    expect(resolveBrowserChannel({ SMOKE_CHANNEL: 'chrome' }, existsFor([PF86]))).toBe('chrome')
    // 带空白要 trim，空串视同未设置
    expect(resolveBrowserChannel({ SMOKE_CHANNEL: '  firefox  ' }, () => true)).toBe('firefox')
  })
  it('未设置 env：chrome 与 msedge 都在时优先 chrome（保持默认语义）', () => {
    expect(resolveBrowserChannel({}, existsFor([CHROME, PF86]))).toBe('chrome')
  })
  it('只有 Edge 在（本机形态）：回退 msedge —— 修掉 UNVERIFIED 假阴性', () => {
    expect(resolveBrowserChannel({}, existsFor([PF86]))).toBe('msedge')
    expect(resolveBrowserChannel({}, existsFor([PF]))).toBe('msedge')
  })
  it('一个浏览器都没有：回退 chrome（保留旧行为，fatal 文案给出提示）', () => {
    expect(resolveBrowserChannel({}, existsFor([]))).toBe('chrome')
  })
  it('探测路径顺序：先 ProgramFiles 再 ProgramFiles(x86)，自定义 env 生效', () => {
    const env = { ProgramFiles: '/pf', 'ProgramFiles(x86)': '/pf86' }
    expect(resolveBrowserChannel(env, existsFor(['/pf86/Microsoft/Edge/Application/msedge.exe']))).toBe('msedge')
    expect(resolveBrowserChannel(env, existsFor(['/pf/Google/Chrome/Application/chrome.exe']))).toBe('chrome')
  })
})
