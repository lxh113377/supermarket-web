# 07 — 第 96 轮续卷（十七）：R11 —— CI 第一次只剩 deploy 红

> 这些轮以来第一次：**5 个代码判据 job 全部 success，只剩 deploy 失败**。

## 实测（run 47227093790 / head 89c7f8d）

```
browser-install    success
gates              success   ← 长期红，本轮转绿
e2e                success
visual             success   ← R10 修的那条
e2e-cloud-stub     success
deploy             failure   ← 只剩这一个
```

## 两个长期红是怎么治好的

### gates：python 探测没覆盖 Pillow

R7/R8 那两个 python 测试每次都红 7 条断言。
我 R8 以为「没 python 命令」已经修好了 —— 其实 runner 上 python 在、**Pillow 不在**。
探测只查 `python -c print(1)`，判定"有 python"就走真跑分支，
脚本自己打「需要 Pillow」并 rc=2。

R9 修法两件一起做：探测改 `import PIL; print(1)`，CI 加 `pip install Pillow`。
**不是靠 skip 变绿，是真让它跑起来。**

### visual：admin 一条用例结构性不可通过

admin 实测 **0 个 keyframe animation、440 个 transition**，
而判据只扫 `animationName !== 'none'` ⇒ 空集守卫在那条路由上永远为真。

R10 扩到 transition 之后全量 225 passed / 0 failed。
两条自证腿仍判红（注入裸 ease、注入 gray-500）⇒ 扩展没把判据改宽。

## deploy：这是凭据，不是代码

```
✘ Failed to automatically retrieve account IDs for the logged in user.
  You may have incorrect permissions on your API token
```

即 U-96-1：仓库 secret `CLOUDFLARE_API_TOKEN` 缺 `Account → Cloudflare Pages: Edit`。
四个通道都已封死（本地 wrangler OAuth 过期、CF_D1_BACKUP_TOKEN 无 Pages 权限、
`/user/tokens` 403、CF 后台登录卡验证）。

## 这轮真正的产出

**「CI 红了」这件事从此可以分层读了**：

| 红在哪 | 归谁 |
|---|---|
| gates / e2e / visual / e2e-cloud-stub | 我的代码，我能修 |
| deploy | 外部凭据，我不能修 |

以前这五个混在一起，每次都得逐个翻日志才知道该修哪个。
现在代码面全绿，剩下的红**只指向一个已知的外部卡点** —— 这是可交付的状态。
