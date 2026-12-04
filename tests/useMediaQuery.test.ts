// @vitest-environment jsdom
/**
 * useMediaQuery（第 96 轮 R17 补的覆盖缺口）。
 *
 * 它是「窄屏判定必须走 JS 条件渲染」这条规矩的执行件（源码注释记着来由：
 * 用 CSS hidden 会在 DOM 里留两份同名主操作，读屏念两遍、Playwright 严格模式报
 * resolved to 2 elements）。所以它的**降级语义**就是关键：没有 matchMedia 的环境
 * 必须返回 false（按宽屏处理），否则 jsdom / 老浏览器里会渲染出另一套结构。
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { renderHook, cleanup } from '@testing-library/react'
import useMediaQuery, { useIsNarrow } from '../src/hooks/useMediaQuery'

const realMatchMedia = window.matchMedia
afterEach(() => {
  cleanup()
  if (realMatchMedia) window.matchMedia = realMatchMedia
  else delete (window as unknown as Record<string, unknown>).matchMedia
  vi.restoreAllMocks()
})

function stubMatchMedia(matches: boolean) {
  const listeners: Array<(e: { matches: boolean }) => void> = []
  const mql = {
    matches,
    media: '',
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => { listeners.push(fn) },
    removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) => {
      const i = listeners.indexOf(fn)
      if (i >= 0) listeners.splice(i, 1)
    },
  }
  window.matchMedia = (() => mql) as unknown as typeof window.matchMedia
  return { mql, listeners }
}

describe('useMediaQuery', () => {
  it('U1 无 matchMedia 的环境返回 false（按宽屏处理，不渲染两套结构）', () => {
    delete (window as unknown as Record<string, unknown>).matchMedia
    const { result } = renderHook(() => useMediaQuery('(max-width: 600px)'))
    expect(result.current, '没有 matchMedia 却返回 true ⇒ jsdom 里会多渲染一套窄屏结构').toBe(false)
  })

  it('U2 匹配时返回 true', () => {
    stubMatchMedia(true)
    const { result } = renderHook(() => useMediaQuery('(max-width: 600px)'))
    expect(result.current).toBe(true)
  })

  it('U3 不匹配时返回 false', () => {
    stubMatchMedia(false)
    const { result } = renderHook(() => useMediaQuery('(max-width: 600px)'))
    expect(result.current).toBe(false)
  })

  it('U4 卸载时解绑 change 监听（否则媒体变化会往已卸载组件 setState）', () => {
    const { listeners } = stubMatchMedia(false)
    const { unmount } = renderHook(() => useMediaQuery('(max-width: 600px)'))
    expect(listeners.length, '挂载后应注册一个 change 监听').toBe(1)
    unmount()
    expect(listeners.length, '卸载后监听没解绑 ⇒ 内存泄漏 + 对已卸载组件 setState').toBe(0)
  })

  it('U5 useIsNarrow 的断点是 lg 1023.98px —— 与 CSS 断点同源的唯一证据', () => {
    let asked = ''
    window.matchMedia = ((q: string) => {
      asked = q
      return { matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList
    }) as unknown as typeof window.matchMedia
    renderHook(() => useIsNarrow())
    expect(asked, '断点串变了 ⇒ JS 与 CSS 两侧会各判各的').toBe('(max-width: 1023.98px)')
  })
})
