-- 新增商品：尖叫运动饮料 550ml ¥3.5（2026-11-30，order 72）
-- 背景：老大当轮给供货图 + 口述「尖叫3.5元」；供货图 = 尖叫饮料（绿色/蓝色双瓶，运动盖），
--   图上瓶身净含量小字 = 550ml ⇒ spec 带上；卖点「运动盖更便捷 倒瓶不洒」+ 运动饮料定位 ⇒
--   归类比照目录里的 p017「瓶装东鹏特饮」与 p018「东鹏特饮」（同样 energy+vitamin 双挂）：
--   subcategories ['energy','vitamin']。
-- 只 INSERT 新行，不触碰既有分类/商品的任何列（线上与 seed 存在系统性价格漂移，禁 seed 覆盖）。
-- 幂等口径对标 migrate-add-product-dongmai.sql：以本仓唯一业务键 `"order"` 做存在性守卫 ——
--   本机 CF 凭据只有 D1 读权限，写面只能走 Pages Functions 的 /web createProduct，而那条通道会生成
--   `p_<ts><rand>` 形态的 _id。若按 _id='p072' 幂等，日后有人用足权限跑本件会**再插一行同 order 的**
--   商品（order 72 出现两条）。故无论那行是先由 API 建的还是由本件插的，重放都是 no-op。
-- 图片走派生 URL：商品 image 为空 ⇒ 前端按 src/utils/images.ts 的 productImageUrl(order) 取 /images/72.webp，
--   零代码改动；配套资产 public/images/72.webp（800w q80）与 public/images/sm/72.webp（400w q75）同笔入库。
-- 执行方式（chaoshi-web-deploy skill §4，一律走账目表）：
--   node scripts/migrate.mjs status --remote
--   node scripts/migrate.mjs apply --remote --yes
-- 前置：先全量备份并载回断言（备份只有被载回并断言过才算备份）。
-- 回滚见 rollback-add-product-jianjiao.sql（按 "order" + name 双条件删本行）。
INSERT OR IGNORE INTO products (_id, name, spec, price, subcategories, enabled, "order", specOptions)
SELECT 'p072', '尖叫', '550ml', 3.5, '["energy","vitamin"]', 1, 72, '[]'
WHERE NOT EXISTS (SELECT 1 FROM products WHERE "order" = 72);
