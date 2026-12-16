# Programming-War · 比特牌局

前后端分离的工程结构：前端 React + Vite，后端 Go（WebSocket 房间匹配、聊天、满员开局，以及服务端权威的发牌 / 出牌 / 结算对局）。

## 目录结构

```
Programming-War/
├── index.html          # 入口页：双击后跳转到前端构建产物
├── frontend/           # React 前端工程（Vite）
│   ├── index.html      # Vite 源码入口（不要直接双击，由 vite 处理）
│   ├── src/            # React 组件、状态与样式
│   │   ├── game/       # constants.js 卡牌/常量、logic.js 纯规则
│   │   ├── drivers/    # localDriver.js 单机驱动、remoteDriver.js 联网驱动（映射服务端快照）
│   │   ├── net/        # lobbyChat.js 房间连接（聊天 + 对局状态推送）、identity.js 昵称工具
│   │   └── components/ # MainMenu / Hud / GameSeat / CenterPanel / HandArea / GameOverlay / RulesModal / ChatBox
│   ├── public/         # 静态资源（favicon）
│   ├── dist/           # 构建产物：单文件 index.html（JS/CSS 全部内联，已随仓库提交）
│   ├── package.json
│   └── vite.config.js
├── backend/            # Go 后端：房间匹配 + 聊天广播 + 对局
│   ├── main.go         # 启动入口（/ws、/healthz，并托管 frontend/dist 静态页面）
│   ├── hub.go          # 房间分配、成员管理、聊天广播、开局与离开处理
│   ├── game.go         # 服务端权威对局：发牌、倒计时、出牌、逐张结算、胜负
│   ├── client.go       # 单连接读写泵、会话令牌与断线重连接管
│   ├── protocol.go     # 消息结构与类型常量
│   ├── hub_test.go     # 房间 / 聊天 / 开局测试
│   ├── game_test.go    # 发牌、出牌、收回、就绪结算、离开判胜测试
│   └── reconnect_test.go # Origin 校验、断线宽限期重连测试
└── 参考样品/           # 原原生 HTML 参考样品
```

## 直接查看页面

- **双击根目录 `index.html`**：会跳转到 `frontend/dist/index.html`（单文件构建产物，已随仓库提交，可直接用 `file://` 打开）。此时单机模式完整可用；联网会连本机 `ws://127.0.0.1:8080/ws`，需要先在 `backend/` 里启动 Go 后端（见下）。
- **后端同源访问（推荐联网时使用）**：启动后端后打开 `http://127.0.0.1:8080/`，页面与 `/ws` 由同一个 Go 进程提供，无需额外反代。
- **GitHub Pages 离线版（在线直接玩单机）**：<https://badhope.github.io/Programming-War/> 。由 `.github/workflows/pages.yml` 在 push `main` 后自动构建并发布 `frontend/dist`（单文件页面 + 图标），纯静态、不需要服务器。页面识别到 `*.github.io` 后会跳过 WebSocket 连接并在主菜单/匹配页提示「离线版 · 仅单机模式」，经典单机、4 人身份局单机、刷机模式全部可用；真人联机仍需运行 Go 后端。
  - 上游 `ANSN1221/Programming-War` 未启用 Pages，workflow 里用 `github.repository == 'badhope/Programming-War'` 做了保护，上游只会跳过不会报错；
  - 重新发布：把最新 `main` 推到 fork（`git push fork main:main`，fork 需要开了 Settings → Pages → Source: GitHub Actions），或手动触发 `Deploy GitHub Pages（离线版）` workflow。

```bash
cd backend
go run .                      # 监听 :8080；同时自动托管 ../frontend/dist（找不到时会提示先构建）
go run . -addr 127.0.0.1:9000 -static ../frontend/dist   # 也可用 -addr / -static 或环境变量 ADDR / STATIC_DIR 指定
```

## 开发与构建

```bash
cd frontend
npm install        # 首次安装依赖
npm run dev        # 本地开发服务器
npm run build      # 生成 frontend/dist/index.html（单文件、可双击打开）
npm run preview    # 预览构建产物
npm test           # Vitest 单元测试（game/logic.js 规则）

cd ../backend
go test ./...      # Go 后端测试（含 -race 可用：go test -race ./...）
```

> 修改前端源码后记得 `npm run build` 并提交 `frontend/dist/`——仓库直接带构建产物，新克隆不用先构建就能双击运行。

## 单机驱动与联网接口

- 匹配界面点「补齐机器人」后，由 `createLocalDriver`（`frontend/src/drivers/localDriver.js`）接管对局：开局随机排座（玩家不再固定 0 号位，每局开始/重开重新分配，机器人身份与方位解耦）、发牌、规划倒计时、机器人出牌（含随机「💤 蓄牌型」）、随机先手、按座位顺时针逐张结算、淘汰与胜负判定；「立即结算」会补齐机器人尚未执行的出牌决策。
- 驱动统一接口（将来的联网驱动按同一套契约实现即可替换）：
  - 读：`subscribe(listener)`、`getSnapshot()`（快照只含自己的 `myHand`，对手只有 `handCount`）
  - 写：`start()`、`restart()`、`destroy()`、`selectCard(index)`、`insertCard()`、`recallCard(uid)`、`resolveNow()`、`sendChat(text)`
  - 快照：`roomSize / mySeatId / phase(plan|resolve|over) / round / timeLeft / timeLimit / firstSeatId / players[] / myHand / chat[] / selectedCardIndex / previewQueue / currentExec / lastEffect / result`
  - 聊天：`chat[]` 每条为 `{ id, seatId, name, avatar, text, time }`；`sendChat(text)` 在单机驱动里仅追加本地消息，联网驱动需发给服务端广播，并把其他玩家的消息写进快照 `chat`（前端聊天栏直接渲染快照，自动区分自己/他人）。
- 排座归属驱动而非界面：单机由本地驱动开局随机分配座位；联网后由服务端排座，在快照里下发 `mySeatId` 与各 `players[].seatId`，前端不参与排座。
- 视角不写死座位号：`rooms.js` 的 `getSeatPosition(total, mySeatId, seatId)` 会把 `mySeatId` 放到下方再顺时针排布；联网后直接用服务端下发的 `mySeatId` 即可。
- 联网对局（`remoteDriver.js`）：与单机驱动同接口。对局状态全部由服务端权威维护，服务端每次变化下发 `game_state`（每个玩家一份个性化快照：只有 `myHand` 是自己的明牌，其他人只给 `handCount`）。驱动把快照映射成同结构快照，`previewQueue` 由出牌区现场推导；选牌只是本地 UI 状态，插入 / 收回 / 立即结算发给服务端，等服务端广播新快照后刷新。倒计时由服务端按秒下发，逐张结算的揭示、生效、闪烁节奏与单机驱动一致，特效与音效层无需区分单机/联网。
- 联网「立即结算」：点一下只是把自己标记为就绪（按钮变为「等待其他玩家…」），所有存活玩家都就绪或 20 秒倒计时归零后服务端才开始结算。联网对局结束后不提供「再来一局」（可退出回主菜单）；对局中退出者视为阵亡，只剩一人时该玩家获胜。

## 聊天联调（Go 后端）

```bash
cd backend
go run .              # 默认监听 :8080；可用 -addr 127.0.0.1:9000 或环境变量 ADDR 指定
```

前端保持匹配页打开即可：两个浏览器窗口（或两个设备）选择**相同人数**的房间进入匹配，就能在右侧聊天栏互相看到消息。

- 主菜单、匹配阶段与联网对局期间前端都保持 `/ws` 连接：http(s) 页面走同源（`vite.config.js` 的 `server.proxy` / `preview.proxy` 已把 `/ws` 转到 `127.0.0.1:8080`）；直接双击 `index.html`（`file://`）时默认直连 `ws://127.0.0.1:8080/ws`，可用 `VITE_LOBBY_WS_URL` 覆盖。
- 后端未启动时自动退回本地模式：消息只在自己界面回显，不广播；浏览器控制台会有一条 WebSocket 连接失败提示，属正常现象。
- 昵称：主界面可修改自己的昵称；默认是 `玩家` + 随机五位数字（如 `玩家04821`），最多 12 字。加入房间时昵称随 `join` 发给服务端，聊天与对局座位显示的都是这个名字。
- 房间规则：全服固定只有 3 个房间（2/3/4 人房各一个，`room_2 / room_3 / room_4`），旧的无限新建房间逻辑已移除。主菜单会实时展示每个房间等待中的玩家（未加入房间的人也能看见）；房间满员或已开局时拒绝新玩家进入并返回「房间人数已满」，主菜单卡片自动禁用并显示该状态。主动离开会立即退出房间；意外断线在等待匹配阶段也立即退出，在对局进行中有 20 秒宽限期（见下方「断线重连」）。房间空了会重置为等待状态并清空历史；聊天保留最近 100 条，后加入的玩家能看到房间历史。
- 满员开局与对局：某个房间人数凑满后，服务端随机排座（0…N-1）并给每个成员单独下发 `game_start`（含自己的 `mySeatId` 与全部玩家的 `seatId / name / avatar`），随后由 `game.go` 的对局循环驱动整局：
  - 发牌：每回合所有存活玩家各摸 3 张（随机 `reset / flip / attack / prevAttack`），手牌跨回合保留、**上限 8 张**（攒满则本回合不再摸），出牌区每回合清空；随机一名存活玩家为先手。
  - 规划阶段（固定 20 秒）：可把手牌插入自己的出牌区（最多 5 张），也可点击出牌区的牌收回手牌；每次变化都会广播给同房间所有人。
  - 结算：倒计时归零或所有存活玩家都点了「立即结算」后，按先手起顺时针、每轮每人各出一张的顺序逐张结算（重设 / 倒置 / 攻击下一家 / 逆袭上一家），某位玩家 4 位比特全为 0 即淘汰；只剩 1 名存活玩家时对局结束，按座位下发个人结果 `outcome: win/lose`。
  - 对局中主动离开立即视为阵亡；意外断线有 20 秒宽限期，期内带会话令牌重连可恢复原座位与手牌，超时仍未重连则视为阵亡。只剩一人时该玩家直接获胜。已开局房间不再接收新玩家。
- 断线重连：连接建立后服务端的 `welcome` 会下发会话令牌 `token`；连接意外断开时前端按 0.5s → 8s 退避自动重连，并把令牌带在 `ws://…/ws?token=<token>` 上。对局进行中服务端会保留该玩家座位 20 秒，重连成功即发回 `welcome(resumed:true)` + `joined` + `game_start` + `game_state`（原 `playerId`、座位、手牌都保留）；令牌无效或已过期则按新连接处理，需重新匹配。
- 限流与防护：单连接消息限速每秒 15 条（突发 30 条），超限直接断开；在线连接上限 200，超出返回 HTTP 503；WebSocket 握手校验 `Origin`——同源或 `ALLOWED_ORIGINS=https://a.example,https://b.example` 里列出的来源放行，没有 `Origin` 头的非浏览器客户端（CLI/测试）放行，其余跨站来源拒绝（防 CSWSH）。
- 消息协议（JSON）：
  - 客户端 → 服务端：`{ type: "join", roomSize, name? }`、`{ type: "rename", name }`、`{ type: "chat", text }`、`{ type: "leave" }`、`{ type: "insert_card", handIndex }`、`{ type: "recall_card", uid }`、`{ type: "resolve_now" }`
  - 服务端 → 客户端：`welcome`（`playerId / name / avatar / token`，重连成功时另带 `resumed: true`）、`rooms`（固定房间概览：`rooms: [{ id, size, full, started, members?: [{ id, name, avatar }] }]`，广播给所有在线连接）、`joined`（`roomId / roomSize / members / full / history`）、`room`（成员变化或改名广播）、`chat`（`message: { id, playerId, name, avatar, text, time }`）、`game_start`（`roomId / roomSize / mySeatId / players: [{ playerId, seatId, name, avatar }]`）、`game_state`（`state: { roomSize, mySeatId, phase: plan|resolve|over, round, timeLeft, timeLimit, firstSeatId, players: [{ seatId, name, avatar, alive, bits, handCount, playArea: [{ uid, card }], flash, ready }], myHand, currentExec, lastEffect, result }`）、`error`
  - 服务端默认昵称为 `玩家` + 随机五位数字；单条聊天最多 80 字；昵称空白或超过 12 字会返回 `error`；非法出牌操作（非规划阶段、手牌序号越界、出牌区已满等）同样返回 `error`。
- 当前范围：单机与联网对局均已跑通（发牌、规划倒计时、出牌/收回、立即结算、逐张结算、淘汰与胜负），并支持对局中断线 20 秒内自动重连恢复。联网对局结束后暂不支持原地再来一局。
- 开发时在 `frontend/vite.config.js` 增加 `/api` 代理即可联调后续 REST 接口。
- 第三方组件与许可证见 `THIRD_PARTY_NOTICES.md`（gorilla/websocket 与 golang.org/x/time 为 BSD-3-Clause，React 为 MIT）。
- 仓库自身恢复为 MIT 许可证（`LICENSE`，Copyright (c) 2026 ANSN，自 main 分支历史提交取回）。

## 主题、图标与新手引导

- **三套主题**（自 main 分支旧版恢复，存 `localStorage['bw_theme']`）：经典牌桌（默认）、代码终端、液态玻璃。主菜单与对局底部都有「🎨 主题」按钮，点一下循环切换；样式在 `frontend/src/theme/themes.css`，挂载在 `body.theme-classic / theme-glass / theme-code` 上。
- **38 枚 SVG 图标**（`frontend/src/theme/icons.js`，自旧版 `icons.js` 恢复）：运行时由 `<IconSprite />` 注入一次，用 `<Icon name="..." />` 引用；代码终端主题下手牌、出牌区会显示为线框图标。
- **新手引导**：首次打开页面会自动弹出「30 秒上手」玩法说明（四盏灯 = 血、四张牌的大白话与使用时机、一回合怎么打、新手小抄），看完记 `localStorage['bw_guide_seen']`，之后从主菜单「📖 玩法说明（小白版）」或对局「📖 规则」回看。
- **对局内分步引导**：第一次进入对局时出现三步教练气泡——① 高亮手牌「点一张手牌」→ ② 你选牌后自动高亮自己面板前的「＋」「插进去」→ ③ 插好后提示「等结算 / 立即结算」；由玩家动作驱动推进，可随时「跳过引导」，记 `localStorage['bw_ingame_guide_seen']`。
- **选牌即时说明**：选中手牌后，对局底部的提示行会显示这张牌的大白话效果（如「已选 ⚔️ 攻击卡：灭掉下一家最右边亮着的灯（伤害 1~8）→ 点自己面板前的「＋」插入」）。
- **倒置卡规则**（与 main 分支旧版一致）：只随机翻转最右边两盏灯（1 分灯、2 分灯）中的一盏，不会翻到 4 分 / 8 分高位；前后端 `applyCard` 同步，单测覆盖「不会翻动高位」。
- 卡面文字改为白话短句；卡牌代码写法（`bits.set(zero, 1)` 一类）保留在结算面板与悬停提示里。

## 直观记忆点、本地战绩与机器人难度

- **选牌预览（这一下会发生什么）**：点选一张手牌后，底部提示行直接给出结果预览，并高亮会被作用的座位面板——
  - 攻击 / 逆袭：「将打掉 机器人 A 的 1 分（1111 → 1110）」并高亮目标座位（红色虚线框）；能清零时追加「直接淘汰！」；
  - 重设卡：「点亮自己最右边灭着的灯：+N 分（xxxx → xxxx）」并高亮自己（绿色）；满血提示「空放无效」；
  - 倒置卡：按最右边两盏小灯的亮灭提示「翻了只会回 1~2 分 / 只会掉 1~2 分 / 可能回也可能掉」。
  - 纯函数在 `frontend/src/game/logic.js` 的 `previewCardEffect`，单机与联网共用。
- **血灯分值角标**：座位面板的 4 盏灯右下角标出它值几分（8 / 4 / 2 / 1），面板底部显示当前血量总分（如「❤ 15 分」）；悬停灯可看「这盏灯值 N 分」。
- **本地战绩**（`localStorage['bw_stats']`，模块 `frontend/src/game/stats.js`）：记录总局数、胜场、当前连胜、最佳连胜与最近 5 局（含回合数、房间人数）。主菜单在玩过之后显示一行「🏆 本地战绩：已玩 X 局 · 胜 Y · 当前连胜 Z 🔥 · 最佳 N 连胜」；结算弹层显示「当前连胜 / 新纪录 / 本地胜场」，输掉时显示累计战绩。每局只记一次（按 `snapshot.result.outcome`，`round` 取 `result.round`）。
- **机器人难度**（单机，`localStorage['bw_ai_level']`，策略在 `frontend/src/game/ai.js`）：匹配界面「🤖 难度」三选一，默认普通。
  - 简单 `easy`：与旧版一致——随机出几张、随机牌、随机顺序；
  - 普通 `normal`：数量仍按 `decideAiCount`（含蓄牌型），每张牌按一步收益挑选（会算对手血量奇偶、伤害大小、是否淘汰、倒置卡期望）；
  - 困难 `hard`：在普通基础上两步贪心（会算「第一张 + 第二张」能否直接收掉残血对手）。
  - 评估口径：自己血量 × 1.15，被清零直接 −1000；每个对手 (15 − 对手血量) × 0.85；淘汰一名对手 +30；倒置卡取两种翻转结果的平均。`chooseAiPlays` 为纯函数，不修改入参。
- 单测覆盖：`logic.test.js`（含 `previewCardEffect` 6 条）、`ai.test.js`（难度策略 8 条）、`stats.test.js`（战绩 4 条），共 29 条。

## 战报与对局节奏控制（单机）

- **本局战报**（`frontend/src/game/log.js` + `components/BattleLogModal.jsx`）：对局底部「📜 战报」打开本局每一张牌的结算记录，按回合分组（最新回合在最上面），攻击 / 回血 / 自用 / 胜负条目有不同配色，自己打出的牌左侧有黄色标记；数据直接来自快照里的 `currentExec + lastEffect + result`，**单机与联网通用**，退出对局或「再来一局」后清空。纯函数 `makeExecLogEntry` / `makeResultLogEntry` 有单测（`log.test.js`）。
- **思考时间**（仅单机，`localStorage['bw_think_time']`）：匹配界面「⏱️ 思考时间」可选 15 / 20 / 30 秒（默认 20）；联网对局由服务端固定 20 秒，选择器会提示"仅单机模式生效"。
- **结算倍速**（仅单机，`localStorage['bw_speed']`）：对局底部「⏩ 1× / 2× / 3×」循环切换；`localDriver.setSpeed()` 只缩短逐张结算的等待（亮牌 1100ms、生效 1750ms、回合间隔 600ms 同比例缩放），不改变规划阶段倒计时和规则结果。
- **音效开关**（`localStorage['bw_muted']`）：对局底部「🔊 / 🔇」一键静音；`SFX.setMuted()` 只拦声音输出，不销毁 AudioContext，取消静音后无需再次点击解锁。

## 时钟周期与新卡牌（P1）

> 规则核心仍只有一条：**4 盏灯 = 二进制血量，所有牌都是位操作**；新牌全部长在比特上。

- **时钟周期**（`constants.js` 的 `CLOCK_CYCLES = 3`）：每回合只有 3 个周期，插牌时按卡面左上角 ⚡ 费用扣费（1 费：重设 / 倒置 / 攻击 / 逆袭 / 断点 / 死循环；2 费：右移 / 交换 / 复制）。周期用完或出牌区满 5 张就不能再插，收回手牌会退还周期。这样满血 15 分一轮打不死（3 张攻击最多 15→14→12→8），必须先磨血再补刀。前后端都校验（`localDriver.insertCard` / `backend/game.go insertCard`）。
- **5 张新牌**（前后端同步，`logic.js` ↔ `game.go applyCard`）：
  - ⏩ **右移卡**（2 费）：下一家血量 `>> 1`（减半取整），15→7 掉 8 分、8→4，专打高血。
  - 🔁 **交换卡**（2 费）：和下一家互换血量，残血换满血一举翻盘。
  - ⛔ **断点卡**（1 费）：结算后给自己挂护盾（面板显示「⛔ 断点」），本回合第一次被攻击 / 逆袭 / 右移伤害无效并消耗护盾；按出牌顺序结算，越早插越早生效。
  - 🔂 **死循环卡**（1 费）：给下一家贴标记（面板显示「🔂 死循环」），他下回合开始时看最低位（1 分灯）：亮着（奇数血）跳过摸牌，灭着（偶数血）自动跳出；判定一次后标记消失。回合开始顶部有提示条（`roundNotice`）。
  - 📋 **复制卡**（2 费）：重复自己出牌区里上一张非复制牌的效果（`buildPrevCardMap`），第一张空放。
- **AI 同步**：`ai.js` 会按周期预算选牌、评估护盾 / 死循环 / 右移 / 交换 / 复制；困难难度只要下一张有正收益就一路爆发到周期用光。
- **界面**：手牌左上角 ⚡ 费用角标（周期不够的牌自动置灰）、座位面板 `⚡ 已用/上限`、断点与死循环状态标签、规则弹窗更新为九张牌并加「三个新机制」说明、代码终端主题补 5 枚新图标（P4 又加了反转/跳过/反弹三张，见下文）。
- **测试**：P1 新增 8 条前端单测（右移 / 交换 / 断点拦截 / 死循环 / 复制 / 周期 / 预览 + 倒置致命警告），后端新增 `TestNewCardsRules`、`TestLoopJudgementSkipsDrawWhenOdd`、`TestInsertRespectsClockCycles`（P3 时前端全量为 58 条，P4/P5 后为 73 条）。

## 程序语言角色（P2）

开局每人随机拿到一种程序语言（`ROLES`，被动立即生效，不用按按钮）；**单机模式可在匹配界面「💻 语言」指定想玩的**（默认随机），联网对局由服务端随机分配。角色名显示在座位面板名字下方，手牌区上方也会写着你的被动。

| 语言 | 被动 | 实现位置 |
|---|---|---|
| ⚙️ 汇编 ASM | 每回合 4 个时钟周期（其余 3 个） | `cyclesMax(role)` |
| 🔧 C 语言 | 攻击 / 逆袭改为灭掉目标**最左边**亮着的灯（15→7 一刀掉 8 分，8 血直接秒杀） | `applyCard` attack 分支取 `lastIndexOf(1)` |
| 🐍 Python | 每回合多摸 1 张（摸 4 张） | `drawCount(role)` / 后端 `startRoundLocked` |
| 🟨 JavaScript | 倒置卡优先点亮最右边灭着的那盏灯，1~2 血也不会把自己翻出局 | `applyCard` flip 分支 |
| 🗄️ SQL | 重设卡、倒置卡 0 费（不耗周期） | `cardCost(cardKey, role)` |
| λ Haskell | 手牌上限 +2（最多存 10 张） | `handCap(role)` / 后端 `startRoundLocked` |

前后端规则一一对应（`logic.js` ↔ `game.go`），预览、AI 评估（`ai.js` 按角色折扣算费用）、快照字段 `role` 全部同步；测试：P2 新增 3 条前端角色被动单测，身份局 AI 队友识别 1 条（前端全量 58 条），后端新增 `TestRolePassives`。

## 身份暗牌局与刷机模式（P3）

### 4 人身份暗牌局（4 人房自动开启，单机/联网规则一致）

4 人房（含刷机模式第 5 关）开局时把 4 个身份洗牌发给 4 个座位，**只有自己能看到自己的身份**，其他人只能靠谁在打谁来猜；对局结束后全员身份公开，结算面板列出每个人的身份。2~3 人房仍是经典混战。

| 身份 | 阵营与目标 | 关键点 |
|---|---|---|
| 🧠 主进程 `root` | 和内核线程一队：活到最后并清掉病毒、木马 | 主进程是己方命门，被淘汰后阵营立刻转为被动 |
| 🧵 内核线程 `thread` | 和主进程一队，保护主进程 | 即使主进程被淘汰，若只剩木马则木马单独赢 |
| 🦠 病毒 `virus` | 击杀主进程；主进程出局后只要场上还有木马以外的人就赢 | 主进程死、木马也死 → 病毒胜 |
| 🐴 木马 `trojan` | 内奸：主进程死后只剩自己一个才赢 | 主进程死、木马是唯一存活者 → 木马胜 |

- 胜负判定：`logic.js` 的 `evaluateIdentityWinner(players)` 与后端 `game.go` 的 `evaluateIdentityWinner` 一一对应；结算 `result` 带 `winner / myIdentity / identities`，快照带 `mode: 'classic' | 'identity'`。
- 信息隐藏：后端 `stateFor` 只给本人返回 `identity`，`phase === 'over'` 时全员公开；单机驱动同理，对局中其他座位 `identity: null`。
- 单机机器人身份感知：主进程 / 内核线程的机器人会把队友座位作为 `teamIds` 传给 `ai.js chooseAiPlays`，出牌时减少误伤队友；病毒、木马照常各自为战。
- 身份标签显示在座位面板名字下方（`identity-tag`），手牌区上方提示「🕵️ 你的身份：…」，规则弹窗新增身份局说明，HUD 显示「🕵️ 身份局」。
- 人类提前出局后进入观战：单机驱动每回合约 1.4 秒自动结算（不再等完整思考时间），界面隐藏「立即结算」并提示正在观战，直到阵营分出胜负才弹结算。
- 测试：前端 `p3.test.js` 身份判定 3 条；后端 `TestIdentityMode`（7 种局面 + 4 人房身份分配 + 3 人房经典 + 快照隐藏/结束公开 + 阵营胜负）与 `TestIdentityModeFourPlayerRoom`（4 人 WebSocket 全流程：身份互不相同、对局中只暴露自己、离场后公开全员身份并校验胜负自洽）。

### 单机刷机模式（肉鸽 5 关，主菜单「🛠 刷机模式」进入）

- 连续 5 关：单核测试（2 人简单）→ 多线程竞争（3 人简单）→ 死锁迷宫（2 人普通）→ 内存风暴（3 人普通）→ 内核崩溃（4 人身份局困难）。每关自动开局，人类使用匹配界面选的语言（或随机）。
- 每过一关三选一拿一个插件（`RUN_UPGRADES`，共 9 种，带流派标签，部分有代价；见下面「流派与平衡」）。插件只作用于人类玩家，通过 `createLocalDriver({ mods, affix })` 注入；`runBonuses(mods, affix)` 是唯一的加成公式（`constants.js`），再落到 `logic.js` 的 `cyclesMax / drawCount / handCap / cardCost` 和 `applyCard` 的免死判定里。
- **环境词缀**（P5）：第 2~5 关每关随机带一个对所有人（含机器人）生效的词缀（`RUN_AFFIXES`：🔋供电不足 周期-1、🌡️全员超频 周期+1、🌊内存扩容 摸牌+1 且手牌上限+2、🕳️内存泄漏 摸牌-1、💥内存脆弱 开局 7 分血），横幅与奖励弹窗的「下一关」都会提前告知，每一轮都不一样。
- 失败即本轮结束（可重新开始），通关 5 关后结算；对局顶部有 `run-banner` 显示当前关卡、环境词缀与已拿插件，结算浮层 `RunModal` 负责奖励三选一（带流派标签）/ 通关 / 失败。
- 测试：前端 `p3.test.js` 覆盖三选一、叠层上限、加成公式、环境词缀只对全员生效、驱动注入；另有 `simulate.js` + `simulate.test.js` 做无界面规则模拟。

## UNO 风格新牌（P4）：反转 / 跳过 / 反弹

参考 UNO 的功能牌（反转、跳过、反弹/堆叠）加了三张，前后端规则一一对应（`logic.js applyCard` ↔ `game.go applyCard`）：

| 牌 | 费用 | 效果 | 定位 |
|---|---|---|---|
| 🔃 反转卡 `reverse` | 1 | `~x`：把自己四盏灯全部取反（血 = 15 − 当前血） | 残血翻盘（1→14），满血用直接 0 分出局（预览会警告） |
| ⏭️ 跳过卡 `skip` | 2 | 贴给下一家：TA 下回合跳过摸牌（判定一次消失） | 控场，和死循环卡可叠加封锁 |
| 🪞 反弹卡 `mirror` | 2 | 本回合第一次被攻击 / 逆袭 / 右移时，伤害原样弹回给对方 | 比断点护盾贵 1 费，但能反伤；攻击者有断点护盾可挡下反弹 |

- 抽牌改为按权重（`CARD_WEIGHTS` / 后端 `cardWeights`）：重设 4、攻击 4、逆袭 3，其余各 2，共 12 张牌。
- 座位面板新增「🪞 反弹」「⏭ 跳过摸牌」状态标签；`previewCardEffect` / `previewTargetID` / AI 的 `evaluateFor` 都认识这三张牌（反弹 +4.5、跳过摸牌 ±2.5）。
- 测试：前端 `uno.test.js`（反转/跳过/反弹/免死/模拟器），后端 `TestUnoStyleCards`、`TestSkipCardSkipsDrawNextRound`、`TestCardWeightsCoverAllCards`。

## 刷机模式流派与平衡（P5）

插件池从 4 个扩到 9 个，每个带流派标签，也有「强但带代价」的插件，避免固定一条最优路：

| 插件 | 流派 | 效果 | 代价 |
|---|---|---|---|
| ⚡ 超频供电（可叠 2） | 爆发 | 每回合周期 +1 | — |
| 🔩 精简指令集（限 1） | 大牌 | 2 费牌全部变 1 费 | — |
| 🔧 内联展开（限 1） | 铺场 | 基础 1 费牌变 0 费（还送手牌上限 +1） | — |
| 📡 加宽总线（可叠 2） | 手牌 | 每回合多摸 1 张 | — |
| 🧠 扩容缓存（可叠 2） | 手牌 | 手牌上限 +2 | — |
| 🔥 超频散热（限 1） | 风险 | 周期 +2、多摸 1 张 | 手牌上限 -1 |
| 🪞 镜像内存（限 1） | 防守 | 每关前 3 回合开局自带一层反弹 | — |
| 🧯 异常捕获（限 1） | 防守 | 每关 1 次免死（第一次致命伤害保留 1 分血） | 每回合少摸 1 张 |
| 💎 裸奔编译（限 1） | 风险 | 周期 +1、多摸 1 张 | 每关开局只有 11 分血 |

- **平衡模拟器**：`frontend/src/game/simulate.js`（同步无 UI 的规则模拟器，复刻 `localDriver` 的回合流程）+ `frontend/scripts/balance.mjs`。用法：`cd frontend && node scripts/balance.mjs 400`，会输出各流派（爆发 / 大牌 / 铺场 / 手牌 / 防守 / 风险 / 随机选）的通关率、各关通过率、单个插件强度对比。
- **调参记录**：初版「熔断机制（每回合自动一层断点护盾）」单关胜率 49.3% → 75.5%，是必须首选的超模插件；改成「奇数回合护盾」仍然 68.8%，最后换成带代价的「异常捕获（免死但少摸 1 张）」（54.0%）。调完后 9 个插件的单关胜率收在 52.3%~57.8%（无插件基线 49.3%），各流派整轮通关率 9.0%~12.8%，不再有「闭眼拿就赢」的一条路。
- 流派之间有组合：例如「加宽总线 + 扩容缓存」单拿分别 +6.7 / +4.2 分，一起拿是 +12.8 分（摸得多了还存得住）；「超频散热 + 低费牌」则考验手牌管理。

## 模拟玩家体验修复

- 昵称持久化：主菜单改名 / 进房 / 开刷机都会写入 `localStorage`（`bw_player_name`），刷新页面不再丢。
- 刷机插件「🧠 扩容缓存」每层实际生效 +2 张手牌（`bonusHand = mods.hand * 2`，与文案一致），横幅显示「手牌上限+N」。
- 身份局结算战报不再写死「你赢了 / 被淘汰」，而是按获胜阵营输出「对局结束：X 阵营获胜，你赢了 / 你没赢（第 N 回合）」。

## 移动端适配（≤720px 牌桌网格布局）

早期窄屏只把桌面版「绝对定位四人桌」整体缩小，手机上 4 个座位和中央倒计时会叠在一起没法看。现在新增 `.table--seats-{2,3,4}` 与窄屏样式（`styles.css` 末尾三段 `@media (max-width: 720px / 600px / 360px)`）：

- 对局牌桌（`.table:not(.table--menu)`）改为 **2 列网格**：对手两列一行（2 人房单个对手占整行），自己（`seat-bottom`）整行放在最后，出牌区放在各自面板下方（空时隐藏占位）；匹配页同样走网格。
- 中央倒计时 / 结算面板 / 轮次提示不再悬浮在牌桌正中，改为**单独一行**参与文档流，不再遮挡座位。
- 手牌卡片在 ≤600px 收窄到 92×120、≤360px（如 320px 老机型）收到 84×114，保证一行三张不被裁切；费用角标同步缩小避免压住图标。
- 验证：Playwright 在 390×844、360×780、320×640 三个手机视口下跑 2/3/4 人局与刷机模式，座位/中央面板零重叠、无横向溢出、控制台零报错；1440×900 桌面端保持原布局不变。
