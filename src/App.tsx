import { Suspense, lazy, useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary'
import SkipLink from './components/SkipLink'
import AdminGuard from './components/AdminGuard'
import { routeLoaders } from './routeLoaders'
import { prefetchHotRoutes } from './prefetchBus'

// 与 routeLoaders 共用同一份 import 工厂：预取过的 chunk，点击时无需再下载。
const HomePage = lazy(routeLoaders.home)
const CategoryPage = lazy(routeLoaders.category)
const ServiceFormPage = lazy(routeLoaders.service)
const PrintPage = lazy(routeLoaders.print)
const CustomerPage = lazy(routeLoaders.shop)
const ProductDetailPage = lazy(routeLoaders.product)
const CartPage = lazy(routeLoaders.cart)
const OrderConfirmPage = lazy(routeLoaders.orderConfirm)
const OrderSuccessPage = lazy(routeLoaders.orderSuccess)
const OrderQueryPage = lazy(routeLoaders.orderQuery)
const PaymentPage = lazy(routeLoaders.payment)
const AdminPage = lazy(routeLoaders.admin)
const NotFoundPage = lazy(routeLoaders.notFound)
const AssistantPage = lazy(routeLoaders.assistant)

/**
 * 路由切换的兜底 UI。
 * 相较此前版本的两处改动：
 *   ① 内联 <style> 移到 index.css（原实现每次渲染都往 DOM 注入一段 style，
 *      也是 CSP 不得不放开 style-src 'unsafe-inline' 的原因之一）
 *   ② 背景由不透明 bg-surface 改为半透明 + 轻微模糊，配合预取后基本不再出现，
 *      万一出现也不会「闪白一整屏」
 */
function RouteLoader() {
  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-surface/60 backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
    >
      <div className="w-8 h-8 border-[3px] border-brand-100 border-t-brand-500 rounded-full animate-spin" />
      <div className="fixed top-0 left-0 right-0 h-0.5 overflow-hidden">
        <div className="h-full brand-bar rounded-full route-progress" />
      </div>
      <span className="sr-only">页面加载中</span>
    </div>
  )
}


export default function App() {
  // 空闲时段预取高频路由（分类 / 商城 / 详情 / 购物车）。
  // 2026-11-30 修正：原来只等 requestIdleCallback（本地实测落在 3.0s）——那一刻正是首屏
  // 展台图（LCP 候选，800w 系列）排队下载的窗口，预取把带宽抢走，用户看到的是「图一块块冒出来」。
  // 现在等 window load（首屏资源都到位）再进空闲预取：预取晚 ~1s，首屏不被抢。
  useEffect(() => {
    prefetchHotRoutes()
  }, [])

  return (
    <ErrorBoundary>
      {/* 挂在 Suspense 之外：路由 chunk 还在加载时也要能跳（fallback 态本身
          就是一屏内容，键盘用户不该被卡在加载层） */}
      <SkipLink />
      <Suspense fallback={<RouteLoader />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/category/:categoryId" element={<CategoryPage />} />
          <Route path="/service/:serviceId" element={<ServiceFormPage />} />
          {/* 打印：独立沉浸式页面（3D 实景导航 + 分段滚动），视觉刻意区别于站内其他页面 */}
          <Route path="/print" element={<PrintPage />} />
          {/* 分类/子分类进路径，搜索与排序进 query：这样「食品›零食」是一个可分享、
              可刷新、可后退的地址，而不再只是组件内一份随时会丢的 useState。 */}
          <Route path="/shop/:categoryId?/:subId?" element={<CustomerPage />} />
          <Route path="/product/:id" element={<ProductDetailPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/order-confirm" element={<OrderConfirmPage />} />
          <Route path="/order-success" element={<OrderSuccessPage />} />
          <Route path="/order-query" element={<OrderQueryPage />} />
          <Route path="/payment" element={<PaymentPage />} />
          <Route path="/admin" element={<AdminGuard><AdminPage /></AdminGuard>} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}
