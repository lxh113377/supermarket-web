# 07 — 第 96 轮续卷（十一）：R5 的 CI 回归与「python 缺席」的正确处置

> 承接 `part251`。这一卷记的是本地全绿、**CI 却红**的那一处 —— 而且是我自己造成的。

## 症状

三个绕过点 `103acfe` / `074b401` / `7e674cf` 的 CI 不是「只有 deploy 红」：

```
103acfe CI 47176327210  bad=1 :: deploy=failure
074b401 CI 47182157646  bad=2 :: visual=failure, deploy=skipped
7e674cf CI 47187109852  bad=3 :: gates=failure, visual=failure, deploy=skipped
```

`gates` 里真正的失败：

```
tests/shrinkExhibitImages.test.js (5 tests | 4 failed)
  通过的是「脚本在盘且 sm/ 目录有 webp」——它不 spawn
  失败的是其余四条（都 spawn python）
```

唯一通过的是**不 spawn 的那条**。根因：runner 上没有可用的 `python` 命令。

**这就是「本地绿、CI 红」的教科书形态**：我本地用 `python` 跑得好好的，
Linux runner 上那个名字不一定存在。

## 处置：不是静默变绿

新增 `tests/helpers/python.js`：`findPython()` 依次试 python3 / python / py -3，
`noPythonReason()` 给出具名理由。

测试里 `const pyIt = hasPy ? it : it.skip`，并**保留一条自述测试**，
明确断言「有 python 就真跑、没有就具名 skip」——两者都要说出来。

为什么不用「永远 skip」：那样本地也不再真跑，判据就退化成装饰。
现在的形态是 **本地真跑、CI 上具名 skip**，而且哪天 runner 装了 python 会自动转真跑，不用改代码。

## 另一个真回归：C10 待处置 3 条

读数刷新后 C10 报「RED 待处置 3」，那三条正是我这几轮的 push 绕过。
逐条查 `gh run view --json jobs` 拿到真因后才写 disposition（不是「已知问题」敷衍）：

| head | run | 红在哪 |
|---|---|---|
| 103acfe | 47176327210 | 仅 deploy（CF token 缺 Pages:Edit） |
| 074b401 | 47182157646 | visual + deploy |
| 7e674cf | 47187109852 | gates（即上面那个 python 缺失）+ visual + deploy |

## 这轮的教训

**「本地 verify 绿」不等于「CI 会绿」** —— 差别就在执行环境的边界上：
解释器名、PATH、有没有 Chromium。凡是新写的测试**要 spawn 外部解释器**，
就得先问「runner 上那个名字在吗」。
