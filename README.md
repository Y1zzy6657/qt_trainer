# Quant Interview Trainer · 量化面试训练器

**Three dice have an expected total of 10.5. One trader knows the actual sum. What bid and ask would you quote?**

[**Play three rounds · 试玩做市**](https://y1zzy6657.github.io/qt_trainer/#mm)　·　[120-second mental math · 心算](https://y1zzy6657.github.io/qt_trainer/#arith)　·　[66 probability questions · 概率题](https://y1zzy6657.github.io/qt_trainer/#quiz)

Practice in your browser without an account. The interface is in Chinese. For the dice game, press **开始** to start, enter your **买价** (bid) and **卖价** (ask), then press **报价** to submit. Keep the spread at four or less with the default settings.

[![Round two of the dice game. A two is showing, fair value is nine, and the quote is seven bid, eleven ask. Click to play.](docs/demo/round-2.png)](https://y1zzy6657.github.io/qt_trainer/#mm)

第一颗骰子开出 **2**，剩下两颗平均合计 **7**。此时公允价从 10.5 降到 9。你会跟着把报价从 8.5 / 12.5 下调到 7 / 11 吗？

<details>
<summary><strong>See the opening quote and settlement · 查看首轮报价与最终结算</strong></summary>

In this sample game the dice came up **2, 1, 1**. Trades with noise traders made **+8**. Trades with the informed trader cost **−8**. The game ended flat.

**首轮**　这局开启了公允价提示，三颗骰子都还没揭开。

![Opening quote of 8.5 bid and 12.5 ask before any dice are revealed](docs/demo/round-1.png)

**结算**　最终点数和为 4。两笔噪声交易赚了 8，三笔知情交易亏了 8，合计为 0。

![Settlement showing the three dice, plus eight from noise traders and minus eight from informed trades](docs/demo/settlement.png)

</details>

## Daily practice · 每天怎么练

Try a two-minute arithmetic round, then work through five probability problems. Missed questions return for spaced review. [Stats](https://y1zzy6657.github.io/qt_trainer/#stats) shows your history and lets you export it as JSON.

每天可以先做一轮心算，再练五道概率题。点 Star 方便下次找到这里。成绩只保存在当前浏览器，换设备前请先到「统计」导出 JSON。

**How the game works**　[Game logic](js/mmgame.js) · [Tests](tests/mmgame.test.js) · [Inventory-aware quoting](https://github.com/Y1zzy6657/market-making-sim) · [Order flow and adverse selection](https://github.com/Y1zzy6657/orderflow_ml)

## 四个模块

### 心算

- **模式 A（Zetamac 默认设置）**：120 秒。加法两个数都在 2–100；乘法 2–12 × 2–100；减法、除法是加法、乘法倒过来（结果一定是正整数、一定整除）。答对自动跳题，不用按回车。
- **模式 B（Optiver 风格）**：80 题 8 分钟，整数、小数、分数、百分数四类。可选「四选一」（点选或按数字键 1–4）或「填空」（`0.75`、`3/4` 都算对，打对自动跳题，空着按 Enter 跳过）。分数用精确的有理数计算，不会有 `0.1 + 0.2` 那种浮点误差。
- 每局结束显示按运算类型分开的平均用时（标出最慢的一类）、错题和最慢的几道；首页画每日平均分和 7 日均线。

### 概率题

- 题库在 [`data/questions.json`](data/questions.json)，66 道，标签：概率 / 期望 / 组合 / 条件概率 / 博弈 / 估算，难度 1–3。
- 数值题按容差判对错：默认 $|x-x^*|\le 0.01$ 或相对误差 $\le 1\%$，估算题各自给更宽的容差；可以输入 `0.25`、`1/4`、`25%`。
- **间隔重复**：答错 → 1 天后再出；连续第二次答错 → 当天再出；答对 → 间隔翻倍（1, 2, 4, 8 天……）。每天先出到期的复习题，不够 5 道再按权重抽新题。
- **弱项加权**：标签 $t$ 答对 $c$ 次、共答 $n$ 次，权重 $1 + 3\left(1-\frac{c+1}{n+2}\right)$（没做过的标签按 50% 算），一道题的权重取它各标签权重的最大值。
- 题目是按常见面试题型重新出的（数字、情境和表述都改过，没有照抄任何一本书的原题）。每道题的答案都有独立验算：[`tests/questions.answers.test.js`](tests/questions.answers.test.js) 用精确计算或固定种子的蒙特卡洛逐题核对，新增题目不写验算会让测试失败。

### 做市游戏

见下一节。

### 统计

连续打卡天数（今天还没练时从昨天往前数）、本周练习时长（按模块拆开）、最近 16 周的练习日历、各模块的成绩曲线（每日平均 + 7 日均线），以及导出 / 导入 JSON。导入会和现有记录合并，重复的记录不会加两次。

## 做市游戏：规则和理论值

### 规则

- 隐藏变量 $V$，两种玩法：
  - **骰子**：$V = D_1 + D_2 + D_3$，$D_j$ 独立、均匀分布在 $\{1,\dots,6\}$
  - **扑克牌**：一副 52 张牌不放回抽 3 张，$V$ 是点数和（A = 1，J、Q、K = 11、12、13）
- 共 3 轮。第 1 轮一个都不揭开就报价；之后每轮先揭开一个再报价；最后一个到结算才揭开。
- 每轮你报一组价 $[b, a]$，要求 $a - b \le w$（骰子默认 $w=4$，扑克牌默认 $w=8$）。
- 每轮的对手方：
  - **知情交易者**知道 $V$：$V > a$ 就按 $a$ 从你这买 1 手，$V < b$ 就按 $b$ 卖给你 1 手
  - **噪声交易者**不看 $V$：以概率 $\pi$（默认 0.6）出现，买或卖各一半
- 结束时按 $V$ 结算持仓。

### 公允价和剩余标准差

记第 $k$ 轮时已揭开 $r = k-1$ 个，已揭开的点数和为 $s$，一共 $n = 3$ 个。

骰子（每颗均值 $3.5$、方差 $35/12$）：

$$F = \mathbb{E}[V \mid \text{已揭开}] = s + (n-r)\cdot 3.5,\qquad \sigma = \sqrt{(n-r)\cdot \tfrac{35}{12}}$$

三轮分别是 $\sigma \approx 2.96,\ 2.42,\ 1.71$。

扑克牌（整副点数和 $4\times(1+\dots+13)=364$；剩下 $52-r$ 张，每张的期望点数是 $\frac{364-s}{52-r}$）：

$$F = s + (n-r)\cdot\frac{364-s}{52-r}$$

不放回抽样的方差不是简单相加，页面里的 $\sigma$ 是把剩余牌的所有组合枚举出来、按条件分布精确算的（开局 $\sigma\approx 6.35$）。

### PnL 拆成两部分

每笔成交记方向 $\text{side}$（你买入 $+1$，卖出 $-1$）、价格 $p$，这一笔的 PnL 是 $\text{side}\cdot(V-p)$。

**按对手方拆**（页面上的两张卡片）：

$$\text{PnL} = \underbrace{\sum_{\text{噪声}} \text{side}\cdot(V-p)}_{\text{从噪声交易者赚的价差}} + \underbrace{\sum_{\text{知情}} \text{side}\cdot(V-p)}_{\text{被知情交易者亏的逆向选择}}$$

知情交易者只在对你不利时成交，所以第二项每一笔都 $\le 0$。

**按时间拆**（$F$ 是成交那一轮的公允价）：

$$\text{side}\cdot(V-p) = \underbrace{\text{side}\cdot(F-p)}_{\text{成交时相对公允价的价差}} + \underbrace{\text{side}\cdot(V-F)}_{\text{成交后的价值变动（markout）}}$$

噪声成交的 markout 期望为 0；知情成交的 markout 永远对你不利。

### 一组报价的期望 PnL

在当轮的条件分布下：

$$\mathbb{E}[\text{PnL}] = \underbrace{\pi\cdot\frac{a-b}{2}}_{\text{噪声：和报价中心无关}} \;-\; \underbrace{\Big(\mathbb{E}\big[(V-a)^+\big] + \mathbb{E}\big[(b-V)^+\big]\Big)}_{\text{知情：价宽越窄、中心越偏，亏得越多}}$$

每轮复盘会给出你这组报价的期望，以及在 $0.5$ 步长网格上搜出来的最优报价。价宽相对 $\sigma$ 太窄时，知情交易者吃掉的比噪声交易者给的多，怎么报都亏：扑克牌开局如果只给 $w=4$，最优期望是 $-2.19$；给 $w=8$ 才是 $+0.32$。所以两种玩法的默认价宽不同（测试里检查了默认参数下每一轮都存在正期望的报价）。

这和 [market-making-sim](https://github.com/Y1zzy6657/market-making-sim) 的结论是同一件事：真实数据里成交后的 markout 平均是负的，价差收入要先盖住逆向选择才有得赚。

## 本地运行和测试

ES 模块不能直接双击 `index.html` 打开（浏览器会拦），要起一个本地服务器：

```bash
python3 -m http.server 8123
```

然后打开 <http://localhost:8123/>。

纯逻辑的单元测试（需要 Node 20 以上，不用装任何依赖）：

```bash
npm test
```

## 代码结构

纯逻辑和页面代码分开：`js/*.js` 不碰页面，全部有单元测试；`js/ui/*.js` 只负责显示和交互。随机数、当前时间、存储都从参数传进去，测试里可以换成固定的。

```
index.html            四个模块的页面结构
css/style.css
js/
  arith.js            模式 A：出题、判分、计时
  optiver.js          模式 B：四类题、选项生成、判分
  rational.js         精确分数运算
  quiz.js             判分、容差、间隔重复、标签权重、抽题
  mmgame.js           做市：分布、成交、PnL 拆分、理论期望、最优报价
  stats.js            按运算统计、每日平均、7 日均线、打卡、本周时长
  storage.js          localStorage 读写、导出 / 导入、合并去重
  chart.js            曲线的坐标计算（SVG）
  app.js              按地址里的 #arith / #quiz / #mm / #stats 切换模块
  ui/                 各模块的页面代码
data/questions.json   题库
tests/                node --test 跑的单元测试
docs/SPEC.md          最初的需求文档
```

## 数据

成绩存在浏览器的 localStorage（键 `qt_trainer`），只在当前这个浏览器、这个网址下有效。换电脑、换浏览器或清缓存之前，到「统计」页导出一份 JSON。

<details>
<summary>个人心算目标表 · Optional practice log</summary>

| 模式 | 现在 | 目标 | 期限 |
|---|---|---|---|
| A · Zetamac（120 秒） | | | |
| B · Optiver（80 题 8 分钟） | | | |

</details>
