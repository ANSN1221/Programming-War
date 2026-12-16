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
│   ├── dist/           # 构建产物：单文件 index.html（JS/CSS 全部内联）
│   ├── package.json
│   └── vite.config.js
├── backend/            # Go 后端：房间匹配 + 聊天广播 + 对局
│   ├── main.go         # 启动入口（/ws、/healthz）
│   ├── hub.go          # 房间分配、成员管理、聊天广播、开局与离开处理
│   ├── game.go         # 服务端权威对局：发牌、倒计时、出牌、逐张结算、胜负
│   ├── client.go       # 单连接读写泵
│   ├── protocol.go     # 消息结构与类型常量
│   ├── hub_test.go     # 房间 / 聊天 / 开局测试
│   └── game_test.go    # 发牌、出牌、收回、就绪结算、离开判胜测试
└── 参考样品/           # 原原生 HTML 参考样品
```

## 直接查看页面

双击根目录 `index.html`，会自动跳转到 `frontend/dist/index.html`（单文件构建产物，可直接用 `file://` 打开）。

## 开发与构建

```bash
cd frontend
npm install        # 首次安装依赖
npm run dev        # 本地开发服务器
npm run build      # 生成 frontend/dist/index.html（单文件、可双击打开）
npm run preview    # 预览构建产物
```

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
- 房间规则：全服固定只有 3 个房间（2/3/4 人房各一个，`room_2 / room_3 / room_4`），旧的无限新建房间逻辑已在 `hub.go` 中注释停用。主菜单会实时展示每个房间等待中的玩家（未加入房间的人也能看见）；房间满员或已开局时拒绝新玩家进入并返回「房间人数已满」，主菜单卡片自动禁用并显示该状态。离开/断开即退出房间，房间空了会重置为等待状态并清空历史；聊天保留最近 100 条，后加入的玩家能看到房间历史。
- 满员开局与对局：某个房间人数凑满后，服务端随机排座（0…N-1）并给每个成员单独下发 `game_start`（含自己的 `mySeatId` 与全部玩家的 `seatId / name / avatar`），随后由 `game.go` 的对局循环驱动整局：
  - 发牌：每回合所有存活玩家各摸 3 张（随机 `reset / flip / attack / prevAttack`），手牌跨回合保留，出牌区每回合清空；随机一名存活玩家为先手。
  - 规划阶段（固定 20 秒）：可把手牌插入自己的出牌区（最多 5 张），也可点击出牌区的牌收回手牌；每次变化都会广播给同房间所有人。
  - 结算：倒计时归零或所有存活玩家都点了「立即结算」后，按先手起顺时针、每轮每人各出一张的顺序逐张结算（重设 / 倒置 / 攻击下一家 / 逆袭上一家），某位玩家 4 位比特全为 0 即淘汰；只剩 1 名存活玩家时对局结束，按座位下发个人结果 `outcome: win/lose`。
  - 对局中离开 / 断线视为阵亡；只剩一人时该玩家直接获胜。已开局房间不再接收新玩家。
- 消息协议（JSON）：
  - 客户端 → 服务端：`{ type: "join", roomSize, name? }`、`{ type: "rename", name }`、`{ type: "chat", text }`、`{ type: "leave" }`、`{ type: "insert_card", handIndex }`、`{ type: "recall_card", uid }`、`{ type: "resolve_now" }`
  - 服务端 → 客户端：`welcome`（`playerId / name / avatar`）、`rooms`（固定房间概览：`rooms: [{ id, size, full, started, members?: [{ id, name, avatar }] }]`，广播给所有在线连接）、`joined`（`roomId / roomSize / members / full / history`）、`room`（成员变化或改名广播）、`chat`（`message: { id, playerId, name, avatar, text, time }`）、`game_start`（`roomId / roomSize / mySeatId / players: [{ playerId, seatId, name, avatar }]`）、`game_state`（`state: { roomSize, mySeatId, phase: plan|resolve|over, round, timeLeft, timeLimit, firstSeatId, players: [{ seatId, name, avatar, alive, bits, handCount, playArea: [{ uid, card }], flash, hoarder, ready }], myHand, currentExec, lastEffect, result }`）、`error`
  - 服务端默认昵称为 `玩家` + 随机五位数字；单条聊天最多 80 字；昵称空白或超过 12 字会返回 `error`；非法出牌操作（非规划阶段、手牌序号越界、出牌区已满等）同样返回 `error`。
- 当前范围：单机与联网对局均已跑通（发牌、规划倒计时、出牌/收回、立即结算、逐张结算、淘汰与胜负）。联网对局暂不支持结束后原地再来一局，也不支持断线重连回对局。
- 开发时在 `frontend/vite.config.js` 增加 `/api` 代理即可联调后续 REST 接口；`frontend/dist` 可交给 Go 托管或用 `//go:embed` 嵌入。
