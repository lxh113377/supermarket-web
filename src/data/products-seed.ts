// 初始商品数据，从 小程序.txt 解析
import type { Category, SeedProduct } from '../types'

export const categories: Category[] = [
  {
    _id: 'drinks',
    name: '饮品',
    type: 'drink',
    order: 1,
    subcategories: [
      { id: 'low_sugar', name: '无/低糖', order: 1 },
      { id: 'vitamin', name: '维生素', order: 2 },
      { id: 'energy', name: '提神', order: 3 },
      { id: 'tea', name: '茶', order: 4 },
      { id: 'soda', name: '碳酸', order: 5 },
      { id: 'sweet', name: '甜口', order: 6 },
      { id: 'water', name: '矿泉水', order: 7 },
    ],
  },
  {
    _id: 'food',
    name: '食品',
    type: 'food',
    order: 2,
    subcategories: [
      { id: 'snacks', name: '零食', order: 1 },
      { id: 'filling', name: '垫腹', order: 2 },
    ],
  },
  {
    _id: 'daily',
    name: '日用',
    type: 'daily',
    order: 3,
    subcategories: [
      { id: 'daily_goods', name: '日用百货', order: 1 },
    ],
  },
]

/**
 * 白象方便面五口味（2026-11-01 老大指定：红烧 / 香辣 / 排骨 / 肥牛 / 椒香）。
 * 帮泡（46）与零售（47）共用这一份清单：两条记录是目录里的独立行（各自真实价、各自库存），
 * 但口味集合必须同源 —— 分成两份字面量就会出现「帮泡有椒香而零售没有」这种没人能解释的漂移。
 * 只写 label 不写 enabled：缺省即视为开启（utils/spec-options.ts 只过滤 enabled===false），
 * 商家要在后台关掉某个口味，由后台写入 enabled:false，不在真相源里预置。
 */
const BIXIANG_FLAVORS = [
  { label: '红烧' }, { label: '香辣' }, { label: '排骨' }, { label: '肥牛' }, { label: '椒香' },
]

export const products: SeedProduct[] = [
  // 甜口
  { name: '康师傅冰糖雪梨', spec: '1L', price: 2.66, subcategories: ['sweet'], order: 1 },
  { name: '康师傅青梅绿茶', spec: '1L', price: 2.66, subcategories: ['sweet'], order: 2 },
  { name: '康师傅金桔柠檬', spec: '1L', price: 2.66, subcategories: ['sweet'], order: 3 },
  { name: '康师傅冰糖红西柚', spec: '1L', price: 3.66, subcategories: ['sweet'], order: 4 },

  // 茶
  { name: '康师傅绿茶', spec: '1L', price: 3.66, subcategories: ['tea'], order: 5 },
  { name: '康师傅冰红茶', spec: '1L', price: 3.66, subcategories: ['tea'], order: 6 },
  { name: '和其正凉茶', spec: '1L', price: 3.66, subcategories: ['tea'], order: 7 },
  { name: '东方树叶青柑普洱', spec: '900ml', price: 5.66, subcategories: ['tea'], order: 8 },
  { name: '茶π', spec: '500ml', price: 3.66, subcategories: ['tea'], order: 9 },
  { name: '统一阿萨姆奶茶', spec: '', price: 4.66, subcategories: ['tea'], order: 10 },

  // 无/低糖
  { name: '0糖康师傅茉莉龙井', spec: '500ml', price: 1.88, subcategories: ['low_sugar', 'tea'], order: 11 },
  { name: '0糖康师傅茉莉花茶', spec: '500ml', price: 1.88, subcategories: ['low_sugar', 'tea'], order: 12 },
  { name: '低糖元气森林冰茶', spec: '900ml', price: 4.66, subcategories: ['low_sugar'], order: 13 },

  // 维生素
  { name: '水溶c100', spec: '', price: 4.66, subcategories: ['vitamin'], order: 14 },
  { name: '维他命', spec: '农夫山泉500ml', price: 3.88, subcategories: ['vitamin'], order: 15 },

  // 提神
  { name: '盒装东鹏特饮', spec: '250ml', price: 2.33, subcategories: ['energy'], order: 16 },
  { name: '瓶装东鹏特饮', spec: '250ml', price: 2.66, subcategories: ['energy'], order: 17 },
  { name: '东鹏特饮', spec: '500ml', price: 4.66, subcategories: ['energy'], order: 18 },
  { name: '罐装魔爪', spec: '330ml', price: 3.88, subcategories: ['energy'], order: 19 },
  { name: '猎兽功能饮料', spec: '500ml', price: 2.33, subcategories: ['energy'], order: 20 },
  { name: '外星人补水电解质专业版', spec: '500ml', price: 3.66, subcategories: ['energy'], order: 21 },

  // 碳酸
  { name: '有糖可乐', spec: '罐装330ml', price: 2.66, subcategories: ['soda'], order: 22 },

  // 矿泉水
  { name: '景田饮用水', spec: '1.5L', price: 2.66, subcategories: ['water'], order: 23 },
  { name: '农夫山泉矿泉水', spec: '1.5L', price: 2.88, subcategories: ['water'], order: 24 },
  { name: '怡宝矿泉水', spec: '2.08L', price: 3.66, subcategories: ['water'], order: 25 },
  { name: '冰露饮用水', spec: '550ml', price: 0.88, subcategories: ['water'], order: 26 },
  { name: '农夫山泉矿泉水', spec: '550ml', price: 1.66, subcategories: ['water'], order: 27 },
  { name: '哇哈哈矿泉水', spec: '550ml', price: 1.66, subcategories: ['water'], order: 28 },
  { name: '怡宝矿泉水', spec: '550ml', price: 1.66, subcategories: ['water'], order: 29 },
  { name: '百岁山矿泉水', spec: '570ml', price: 2.11, subcategories: ['water'], order: 30 },

  // 零食
  { name: '熊博士软糖', spec: '22g', price: 0.8, subcategories: ['snacks'], order: 31 },
  { name: '士力架', spec: '两条装', price: 4.88, subcategories: ['snacks'], order: 32 },
  // 可选口味（specOptions）见 order 33/34/40/52 四款：清单 2026-09-25 网查整理（京东/
  // 什么值得买/百度知道在售包装标注），同小包共用单价与实拍图；本店没进的口味由管理后台开关关掉即可。
  {
    name: '乐事薯片', spec: '40g', price: 2.66, subcategories: ['snacks'], order: 33,
    specOptions: [
      { label: '原味' }, { label: '黄瓜味' }, { label: '青柠味' }, { label: '番茄味' },
      { label: '墨西哥鸡汁番茄味' }, { label: '意大利香浓红烩味' }, { label: '得克萨斯烧烤味' }, { label: '烤虾味' },
    ],
  },
  {
    name: '呀土豆薯条', spec: '40g', price: 2.66, subcategories: ['snacks'], order: 34,
    specOptions: [
      { label: '里脊牛排味' }, { label: '芝士培根味' }, { label: '番茄酱味' },
      { label: '滋香烤鸡味' }, { label: '麻辣小龙虾味' },
    ],
  },
  { name: '彩虹糖', spec: '30g', price: 3.88, subcategories: ['snacks'], order: 35 },
  { name: '好多鱼', spec: '', price: 2.66, subcategories: ['snacks'], order: 36 },
  { name: '旺旺小小酥', spec: '18g', price: 0.88, subcategories: ['snacks'], order: 37 },
  { name: '卫龙大面筋辣条', spec: '', price: 0.88, subcategories: ['snacks'], order: 38 },
  { name: '仔仔棒', spec: '', price: 0.08, subcategories: ['snacks'], order: 39 },
  {
    name: '好丽友好有趣薯片', spec: '40g', price: 2.66, subcategories: ['snacks'], order: 40,
    specOptions: [
      { label: '韩国泡菜味' }, { label: '多汁牛排味' }, { label: '蜂蜜黄油味' }, { label: '加勒比烤翅味' },
      { label: '火鸡面味' }, { label: '见手青味' }, { label: '香菜塔可味' },
    ],
  },
  { name: '光头娃一根葱', spec: '', price: 0.33, subcategories: ['snacks'], order: 41 },
  { name: '纳宝帝nabati威化饼干', spec: '16g', price: 0.33, subcategories: ['snacks'], order: 42 },
  { name: '脆脆鲨', spec: '', price: 0.88, subcategories: ['snacks'], order: 43 },
  { name: '山椒猪皮', spec: '', price: 0.33, subcategories: ['snacks'], order: 44 },
  { name: '乌梅干', spec: '', price: 2.33, subcategories: ['snacks'], order: 45 },

  // 垫腹
  // 口味走 specOptions（2026-09-28）：原先只写在 spec 文案「帮泡+可选十三香/…」里，顾客点不到、
  // 后台也读不出顾客选了哪个。生产库 p046.spec 实测本来就是「帮泡」（长文案从未进过 D1），
  // 所以这里把 seed 的 spec 对齐线上是**修 seed→线上漂移**，不是一次生产变更。
  // 注：seed 的 price 与线上系统性不一致（实测 54 条里 35 条不同），本行 price 仍是 seed 旧值，
  // 未被本次改动触碰，也不得用 seed 反向覆盖 D1。
  {
    name: '白象方便面', spec: '帮泡', price: 3.66, subcategories: ['filling'], order: 46,
    specOptions: BIXIANG_FLAVORS,
  },
  {
    name: '白象方便面', spec: '零售', price: 1.88, subcategories: ['filling'], order: 47,
    specOptions: BIXIANG_FLAVORS,
  },
  { name: '乡巴佬卤蛋', spec: '', price: 1.37, subcategories: ['filling'], order: 48 },
  { name: '双汇火腿肠', spec: '', price: 0.88, subcategories: ['filling'], order: 49 },

  // 新增商品
  { name: '优酸乳', spec: '200ml', price: 1.5, subcategories: ['sweet'], order: 50 },
  { name: '补水啦', spec: '900ml', price: 4.88, subcategories: ['energy'], order: 51 },
  {
    name: '乐吧薯片', spec: '40g', price: 1.88, subcategories: ['snacks'], order: 52,
    specOptions: [
      { label: '海苔味' }, { label: '芥末味' }, { label: '鸡肉味' }, { label: '烧烤味' },
      { label: '番茄味' }, { label: '泡菜味' }, { label: '咖喱牛肉味' }, { label: '香洋葱味' },
    ],
  },

  // 新增商品（2026-09-07）
  { name: '康师傅茉莉清茶', spec: '1L', price: 3.5, subcategories: ['tea', 'sweet'], order: 53 },
  { name: '康师傅茉莉蜜茶', spec: '1L', price: 3.5, subcategories: ['tea', 'sweet'], order: 54 },

  // 新增商品（2026-10-02，用户实拍供货图；四件均为零食类，图上无净含量小字，spec 留空）
  { name: '口水娃鱿鱼须', spec: '', price: 0.5, subcategories: ['snacks'], order: 56 },
  { name: '片甲不留辣片', spec: '', price: 0.5, subcategories: ['snacks'], order: 57 },
  { name: '人小鬼大糖果', spec: '', price: 0.5, subcategories: ['snacks'], order: 58 },
  { name: '脆皮虾', spec: '', price: 0.5, subcategories: ['snacks'], order: 59 },

  // 新增商品（2026-10-07，第三个板块「日用」；用户提供供货图，图上无净含量小字，spec 留空）
  { name: '纸帕', spec: '', price: 0.1, subcategories: ['daily_goods'], order: 60 },
  { name: '纸抽', spec: '', price: 0.5, subcategories: ['daily_goods'], order: 61 },
  { name: '一次性碗盖筷', spec: '', price: 0.5, subcategories: ['daily_goods'], order: 62 },
  { name: '一次性垃圾袋', spec: '', price: 0.5, subcategories: ['daily_goods'], order: 63 },

  // 新增商品（2026-10-21，用户口头报新品；糖果类归零食，图上无净含量小字，spec 留空）
  { name: '老酸奶软糖', spec: '', price: 0.5, subcategories: ['snacks'], order: 64 },

  // 新增商品（2026-10-24，用户提供实拍供货图；「正大」牌无花果干，归类零食，图上无净含量小字，spec 留空）
  { name: '正大无花果', spec: '', price: 0.5, subcategories: ['snacks'], order: 65 },

  // 新增商品（2026-10-26，用户提供供货图；糖果类归零食，图上无净含量小字，spec 留空）
  { name: '小样软糖', spec: '', price: 0.49, subcategories: ['snacks'], order: 66 },
  { name: '话梅糖软糖', spec: '', price: 0.09, subcategories: ['snacks'], order: 67 },

  // 新增商品（2026-11-01，用户提供供货图；「新美 BEST CANDY」香芋味压片糖果，图上无净含量小字 ⇒ spec 留空，糖果类归零食）
  { name: '香芋压片糖', spec: '', price: 0.5, subcategories: ['snacks'], order: 68 },

  // 新增商品（2026-11-03，用户提供供货图；康师傅茉莉柚茶 1L 果味茶饮，图上净含量小字=1L ⇒ spec 带上；比照 53/54 茉莉清茶/蜜茶归 tea+sweet）
  { name: '康师傅茉莉柚茶', spec: '1L', price: 3.88, subcategories: ['tea', 'sweet'], order: 69 },

  // 新增商品（2026-11-07，老大口头报新品；哇哈哈营养快线 500ml 含乳饮料，净含量按老大口述=500ml ⇒ spec 带上；
  //   归类比照目录里唯一的含乳饮料 p050「优酸乳」：含乳甜饮 ⇒ subcategories ['sweet']，不归茶/维生素；
  //   image 留空 ⇒ 调用点走 productImageUrl(order) 派生 /images/70.webp，零生产代码改动）
  { name: '哇哈哈营养快线', spec: '500ml', price: 3.88, subcategories: ['sweet'], order: 70 },
  // 新增商品（2026-11-13，老大提供供货图；脉动维生素饮料 青柠口味 600ml*15瓶装，图上净含量=600ml ⇒ spec 带上；
  //   图上卖点「多种维生素」⇒ 归类比照 p014 水溶c100 / p015 维他命 的维生素面 subcategories ['vitamin']；
  //   image 留空 ⇒ 调用点走 productImageUrl(order) 派生 /images/71.webp，零生产代码改动）
  { name: '脉动', spec: '600ml', price: 3.88, subcategories: ['vitamin'], order: 71 },
  // 新增商品（2026-11-30，老大提供供货图 + 口头定价 3.5 元；尖叫运动饮料（绿/蓝双瓶 运动盖），
  //   图上瓶身净含量小字=550ml ⇒ spec 带上；卖点「运动盖更便捷 倒瓶不洒」+ 运动饮料定位 ⇒
  //   归类比照 p017/p018「瓶装东鹏特饮」「东鹏特饮」（同样 energy+vitamin 双挂）⇒ subcategories ['energy','vitamin']；
  //   image 留空 ⇒ 调用点走 productImageUrl(order) 派生 /images/72.webp，零生产代码改动）
  { name: '尖叫', spec: '550ml', price: 3.5, subcategories: ['energy', 'vitamin'], order: 72 },
]

