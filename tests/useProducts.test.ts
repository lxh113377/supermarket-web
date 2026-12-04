// @vitest-environment jsdom
/**
 * useProducts（第 96 轮 R17 补的覆盖缺口）。
 *
 * 它最值得测的不是「能取到数据」，而是源码里那条**请求序号竞态守卫**：
 *
 *   const seq = ++refreshSeq.current
 *   ...
 *   if (seq !== refreshSeq.current) return   // 丢弃过期响应
 *
 * 这段代码在正常使用下**永远不会被走到**（要有两次重叠的 refresh 才行），
 * 所以它坏了也没人会发现 —— 直到某天快速刷新两次，界面上出现的是先发出去那次的数据。
 * 这条判据就是要让「坏了」当场可见。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act, cleanup } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  getCategories: vi.fn(),
  getProducts: vi.fn(),
}))
vi.mock('../src/db', () => ({
  getCategories: mocks.getCategories,
  getProducts: mocks.getProducts,
}))

import useProducts from '../src/hooks/useProducts'

const CAT = [{ _id: 'life', name: '生活', type: 'life', subcategories: [] }]
const PROD = [{ _id: 'p_1', name: '水', price: 1, order: 1 }]

/** 造一个可控的 deferred，让两次 refresh 的响应顺序可以人为颠倒 */
function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

beforeEach(() => {
  cleanup()
  mocks.getCategories.mockReset()
  mocks.getProducts.mockReset()
})

describe('useProducts', () => {
  it('P1 初次挂载：loading 由 true 转 false，数据落位', async () => {
    mocks.getCategories.mockResolvedValue(CAT)
    mocks.getProducts.mockResolvedValue(PROD)
    const { result } = renderHook(() => useProducts())
    expect(result.current.loading, '初始应处于 loading').toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.categories).toEqual(CAT)
    expect(result.current.products).toEqual(PROD)
    expect(result.current.error).toBe('')
  })

  it('P2 取数失败：error 带原因，不静默留空', async () => {
    mocks.getCategories.mockRejectedValue(new Error('db down'))
    mocks.getProducts.mockResolvedValue(PROD)
    const { result } = renderHook(() => useProducts())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error, '失败却不报错 ⇒ 用户看到空列表不知道为什么').toContain('db down')
  })

  it('P3 竞态守卫：先发后到的旧响应必须被丢弃（本 hook 的核心逻辑）', async () => {
    const slow = deferred<typeof CAT>()
    const fast = deferred<typeof PROD>()
    // 第一次 refresh：卡住不返回
    mocks.getCategories.mockReturnValueOnce(slow.promise)
    mocks.getProducts.mockReturnValueOnce(fast.promise)
    // 第二次 refresh：立刻返回新数据
    mocks.getCategories.mockResolvedValue([{ _id: 'new', name: '新', type: 'x', subcategories: [] }])
    mocks.getProducts.mockResolvedValue([{ _id: 'p_9', name: '新水', price: 2, order: 9 }])
    const { result } = renderHook(() => useProducts())
    // 等首次挂载的那次 refresh 已经发出（它被卡住）
    await act(async () => { void result.current.refresh() })
    // 现在让**旧**请求最后才返回
    await act(async () => {
      slow.resolve(CAT)
      fast.resolve(PROD)
      await Promise.resolve()
    })
    expect(result.current.categories[0]?._id, '旧响应覆盖了新数据 ⇒ 竞态守卫失效（用户会看到先发那次的结果）').toBe('new')
  })
});
