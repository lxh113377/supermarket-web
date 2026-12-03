# 07 — 第 96 轮续主卷（体量治理 + 部署证据）

> 迁出原因：主卷距阈值只剩 240B < 可写下限 256B。整段原样搬入。

## 2026-12-03 — 第九十六轮（续）：体量治理 + 部署证据钉死
- 根目录 **267 文件 14.7MB → 64 文件 4.76MB**（208 件走回收站，逐条可还原）。逐字 `part243`。
- **一次自伤**：`npx vite build` 绕过 `postbuild` ⇒ `verify:inline-css` 六项 FAIL；改回 `npm run build` 恢复。判据对、建法错。逐字 `part244`。
- **部署卡点钉到字节**：线上 `/web login` 实测 `hasToken=false` ⇒ 短时令牌确实未生效；`deploy` 红在第一次 API 调用即 `code 10000`，补 `Pages: Edit` 即可绿，无第二层卡点。逐字 `part245`。
- 终态：`npm run verify` rc=0（165 文件 / 2278 用例）。
