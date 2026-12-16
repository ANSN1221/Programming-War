package main

import (
	"errors"
	"fmt"
	"math/rand"
	"strconv"
	"strings"
	"time"
)

/* 卡牌 key，与前端 constants.js 的 CARD_TYPES 保持一致 */
const (
	cardReset      = "reset"
	cardFlip       = "flip"
	cardAttack     = "attack"
	cardPrevAttack = "prevAttack"
	cardShr        = "shr"
	cardSwap       = "swap"
	cardBreak      = "break"
	cardLoop       = "loop"
	cardCopy       = "copy"
	cardReverse    = "reverse"
	cardSkip       = "skip"
	cardMirror     = "mirror"
)

var cardKeys = []string{cardReset, cardFlip, cardAttack, cardPrevAttack, cardShr, cardSwap, cardBreak, cardLoop, cardCopy, cardReverse, cardSkip, cardMirror}

// cardWeights 是抽牌权重，与前端 constants.js 的 CARD_WEIGHTS 保持一致。
var cardWeights = map[string]int{
	cardReset:      4,
	cardFlip:       2,
	cardAttack:     4,
	cardPrevAttack: 3,
	cardShr:        2,
	cardSwap:       2,
	cardBreak:      2,
	cardLoop:       2,
	cardCopy:       2,
	cardReverse:    2,
	cardSkip:       2,
	cardMirror:     2,
}

// cardCost 是每张牌占用的「时钟周期」费用，与前端 constants.js 的 CARD_TYPES[].cost 一致。
var cardCosts = map[string]int{
	cardReset:      1,
	cardFlip:       1,
	cardAttack:     1,
	cardPrevAttack: 1,
	cardShr:        2,
	cardSwap:       2,
	cardBreak:      1,
	cardLoop:       1,
	cardCopy:       2,
	cardReverse:    1,
	cardSkip:       2,
	cardMirror:     2,
}

/* 程序语言角色 key，与前端 constants.js 的 ROLES 一致 */
const (
	roleASM        = "asm"
	roleC          = "c"
	rolePython     = "python"
	roleJavaScript = "javascript"
	roleSQL        = "sql"
	roleHaskell    = "haskell"
)

var roleKeys = []string{roleASM, roleC, rolePython, roleJavaScript, roleSQL, roleHaskell}

// 4 人身份暗牌局：主进程/内核线程一队，病毒一队，木马（内奸）单独一队。
const (
	identityRoot   = "root"
	identityThread = "thread"
	identityVirus  = "virus"
	identityTrojan = "trojan"
	modeClassic    = "classic"
	modeIdentity   = "identity"
)

var identityKeys = []string{identityRoot, identityThread, identityVirus, identityTrojan}

// identityCamp 把身份归到阵营：主进程与内核线程同属 root 阵营；病毒、木马各自一队。
func identityCamp(identity string) string {
	switch identity {
	case identityRoot, identityThread:
		return identityRoot
	case identityVirus:
		return identityVirus
	case identityTrojan:
		return identityTrojan
	}
	return ""
}

// evaluateIdentityWinner 返回身份局胜方阵营 key；尚未分出胜负时返回空串。
// 规则：主进程活着且病毒、木马都出局 → 主进程阵营胜；
// 主进程出局后，场上只剩木马一人 → 木马单独胜，否则病毒阵营胜。
func evaluateIdentityWinner(players []*gamePlayer) string {
	alive := func(p *gamePlayer) bool { return p != nil && p.Alive && !p.Left }
	hasRoot, hasVirus, hasTrojan := false, false, false
	rootAlive, virusAlive, trojanAlive, aliveTotal := false, false, false, 0
	for _, p := range players {
		if p == nil {
			continue
		}
		if alive(p) {
			aliveTotal++
		}
		switch p.Identity {
		case identityRoot:
			hasRoot = true
			rootAlive = alive(p)
		case identityThread:
			// 内核线程与主进程同阵营，不单独计入胜方条件
		case identityVirus:
			hasVirus = true
			virusAlive = virusAlive || alive(p)
		case identityTrojan:
			hasTrojan = true
			trojanAlive = trojanAlive || alive(p)
		}
	}
	if !hasRoot || !hasVirus || !hasTrojan {
		return ""
	}
	if rootAlive {
		if !virusAlive && !trojanAlive {
			return identityRoot
		}
		return ""
	}
	// 主进程已出局：场上只剩木马一人（其他三人全出局）则木马胜，否则病毒阵营胜（立即结算，与前端一致）
	if trojanAlive && aliveTotal == 1 {
		return identityTrojan
	}
	return identityVirus
}

// cardCost 按角色算费用：SQL 的重设卡、倒置卡 0 费。
func cardCost(card string, role string) int {
	if role == roleSQL && (card == cardReset || card == cardFlip) {
		return 0
	}
	if cost, ok := cardCosts[card]; ok {
		return cost
	}
	return 1
}

/* 规则常量，与前端 constants.js 保持一致；思考时间固定 20 秒不可配置 */
const (
	gameThinkSeconds = 20
	gameClockCycles  = 3 // 每回合时钟周期预算，与前端 constants.js 的 CLOCK_CYCLES 一致
	gameMaxPlay      = 5
	gameMaxHand      = 8 // 手牌上限：攒满后本回合不再摸牌（与前端 constants.js 的 MAX_HAND 一致）
	gameDrawPerRound = 3
	initialBitCount  = 4
)

/* 结算节奏，与单机驱动 localDriver.js 的动画时长保持一致 */
const (
	resolveLeadDelay = 450 * time.Millisecond
	revealDelay      = 1100 * time.Millisecond
	effectDelay      = 1750 * time.Millisecond
	roundGapDelay    = 600 * time.Millisecond
	flashDelay       = 620 * time.Millisecond
)

const (
	phasePlan    = "plan"
	phaseResolve = "resolve"
	phaseOver    = "over"
)

// PlayedCard 是出牌区里的一张牌，UID 由服务端单调递增分配，用于收回时定位。
type PlayedCard struct {
	UID  int64
	Card string
}

type queueItem struct {
	OwnerID int
	Card    string
	UID     int64
}

type gamePlayer struct {
	Client   *Client
	SeatID   int
	Bits     []int
	Hand     []string
	PlayArea []PlayedCard
	Alive    bool
	Ready    bool // 本回合是否已点「立即结算」
	Left     bool // 对局中离开 / 断开，保留座位用于展示阵亡状态
	Flash    string
	Shield   bool   // ⛔ 断点护盾：本回合第一次受到伤害时抵消
	Mirror   bool   // 🪞 反弹：本回合第一次受到的攻击/逆袭/右移伤害原样弹回给对方
	Loop     bool   // 🔂 死循环标记：下回合开始按最低位（奇数血）判定是否跳过摸牌
	SkipOnce bool   // ⏭️ 跳过卡标记：下回合开始跳过摸牌
	Role     string // 程序语言角色（被动技能）
	Identity string // 身份暗牌局身份（仅 4 人身份局有值）
}

// Game 是一个房间的服务端权威对局状态：发牌、出牌、倒计时、逐张结算都在服务端完成，
// 每次状态变化都向房间内每个在线玩家下发一份个性化快照（只有自己的手牌是明牌）。
type Game struct {
	Players     []*gamePlayer // 下标即 seatId
	Phase       string
	Round       int
	TimeLeft    int
	FirstSeatID int
	Queue       []queueItem
	CurrentExec *ExecView
	LastEffect  string
	RoundNotice string
	Mode        string // classic | identity
	uidCounter  int64
	wake        chan struct{}
	Closed      bool
}

func newGame(room *Room) *Game {
	g := &Game{
		Players: make([]*gamePlayer, len(room.Seats)),
		Phase:   phasePlan,
		wake:    make(chan struct{}, 1),
		Mode:    modeClassic,
	}
	seatCount := 0
	for _, member := range room.Seats {
		if member != nil {
			seatCount++
		}
	}
	var identityBag []string
	if seatCount == 4 {
		g.Mode = modeIdentity
		identityBag = append([]string(nil), identityKeys...)
		rand.Shuffle(len(identityBag), func(i, j int) { identityBag[i], identityBag[j] = identityBag[j], identityBag[i] })
	}
	identityIdx := 0
	for seatID, member := range room.Seats {
		if member == nil {
			continue
		}
		bits := make([]int, initialBitCount)
		for i := range bits {
			bits[i] = 1
		}
		g.Players[seatID] = &gamePlayer{
			Client: member,
			SeatID: seatID,
			Bits:   bits,
			Hand:   []string{},
			Alive:  true,
			Role:   roleKeys[rand.Intn(len(roleKeys))],
		}
		if identityBag != nil {
			g.Players[seatID].Identity = identityBag[identityIdx]
			identityIdx++
		}
	}
	return g
}

// endedLocked 判断对局是否已经分出胜负（经典混战看存活人数，身份局看身份胜方）。
func (g *Game) endedLocked() bool {
	if g.Mode == modeIdentity {
		return evaluateIdentityWinner(g.Players) != ""
	}
	return g.aliveCount() <= 1
}

/* ===== 基础查询 ===== */

// signal 非阻塞地唤醒对局循环（有人准备、离开等状态变化）。
func (g *Game) signal() {
	select {
	case g.wake <- struct{}{}:
	default:
	}
}

func (g *Game) playerFor(c *Client) *gamePlayer {
	for _, p := range g.Players {
		if p != nil && p.Client == c {
			return p
		}
	}
	return nil
}

func (g *Game) aliveCount() int {
	count := 0
	for _, p := range g.Players {
		if p != nil && p.Alive && !p.Left {
			count++
		}
	}
	return count
}

func (g *Game) allAliveReady() bool {
	for _, p := range g.Players {
		if p == nil || !p.Alive || p.Left {
			continue
		}
		if !p.Ready {
			return false
		}
	}
	return true
}

func randomCard() string {
	total := 0
	for _, key := range cardKeys {
		total += cardWeights[key]
	}
	roll := rand.Intn(total)
	for _, key := range cardKeys {
		roll -= cardWeights[key]
		if roll < 0 {
			return key
		}
	}
	return cardKeys[len(cardKeys)-1]
}

/* ===== 发牌与回合 ===== */

// startRoundLocked 开始新回合：存活玩家各摸 3 张、随机先手、清空出牌区与准备状态，然后广播快照。
// 调用方需持有 Hub.mu。
func (h *Hub) startRoundLocked(room *Room, g *Game) {
	g.Round++
	g.Phase = phasePlan
	g.TimeLeft = gameThinkSeconds
	g.CurrentExec = nil
	g.LastEffect = ""

	aliveSeats := make([]int, 0, len(g.Players))
	for _, p := range g.Players {
		if p == nil {
			continue
		}
		p.PlayArea = nil
		p.Flash = ""
		p.Ready = false
		p.Shield = false
		p.Mirror = false
		if p.Alive && !p.Left {
			aliveSeats = append(aliveSeats, p.SeatID)
		}
	}
	// 死循环判定（先于摸牌）：最低位为 1（奇数血）→ 本回合跳过摸牌；偶数血 → 自动跳出。判定一次后标记消失
	notices := make([]string, 0)
	skipDraw := make(map[int]bool)
	for _, p := range g.Players {
		if p == nil || !p.Alive || p.Left || !p.Loop {
			continue
		}
		p.Loop = false
		if p.Bits[0] == 1 {
			skipDraw[p.SeatID] = true
			notices = append(notices, fmt.Sprintf("🔂 %s 陷入死循环（%d 分是奇数血），本回合跳过摸牌", p.name(), bitValue(p.Bits)))
		} else {
			notices = append(notices, fmt.Sprintf("🔂 %s 血量是偶数，跳出了死循环", p.name()))
		}
	}
	// 跳过卡判定：被贴的人本回合跳过摸牌（判定一次后标记消失）
	for _, p := range g.Players {
		if p == nil || !p.Alive || p.Left || !p.SkipOnce {
			continue
		}
		p.SkipOnce = false
		skipDraw[p.SeatID] = true
		notices = append(notices, fmt.Sprintf("⏭️ %s 被跳过卡命中，本回合跳过摸牌", p.name()))
	}
	g.RoundNotice = strings.Join(notices, "；")
	g.FirstSeatID = 0
	if len(aliveSeats) > 0 {
		g.FirstSeatID = aliveSeats[rand.Intn(len(aliveSeats))]
	}
	for _, p := range g.Players {
		if p == nil || !p.Alive || p.Left || skipDraw[p.SeatID] {
			continue
		}
		drawCount := gameDrawPerRound
		if p.Role == rolePython {
			drawCount++ // Python：每回合多摸 1 张
		}
		handCap := gameMaxHand
		if p.Role == roleHaskell {
			handCap += 2 // Haskell：手牌上限 +2
		}
		for k := 0; k < drawCount && len(p.Hand) < handCap; k++ {
			p.Hand = append(p.Hand, randomCard())
		}
	}
	h.broadcastGameLocked(room, g)
}

// runGame 是对局唯一的推进者：循环执行「规划阶段 → 逐张结算」，直到分出胜负或房间关闭。
func (h *Hub) runGame(room *Room, g *Game) {
	h.mu.Lock()
	h.startRoundLocked(room, g)
	h.mu.Unlock()

	for {
		if !h.runPlan(room, g) {
			return
		}
		if !h.runResolve(room, g) {
			return
		}
	}
}

// runPlan 等待规划阶段结束：倒计时归零或所有存活玩家都点了「立即结算」。
// 返回 true 表示进入结算，false 表示对局结束/房间关闭。
func (h *Hub) runPlan(room *Room, g *Game) bool {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			h.mu.Lock()
			if g.Closed {
				h.mu.Unlock()
				return false
			}
			if g.Phase != phasePlan {
				h.mu.Unlock()
				return false
			}
			if g.TimeLeft > 0 {
				g.TimeLeft--
			}
			if g.TimeLeft <= 0 {
				h.mu.Unlock()
				return true
			}
			h.broadcastGameLocked(room, g)
			h.mu.Unlock()

		case <-g.wake:
			h.mu.Lock()
			if g.Closed {
				h.mu.Unlock()
				return false
			}
			if g.Phase != phasePlan {
				h.mu.Unlock()
				continue
			}
			if g.endedLocked() {
				h.finishGameLocked(room, g)
				h.mu.Unlock()
				return false
			}
			if g.allAliveReady() {
				h.mu.Unlock()
				return true
			}
			h.broadcastGameLocked(room, g)
			h.mu.Unlock()
		}
	}
}

// runResolve 按「先手起顺时针、每轮每人各出一张」的顺序逐张结算，并按下发快照的节奏留出动画时间。
// 结算完成后开始下一回合并返回 true；对局结束/房间关闭返回 false。
func (h *Hub) runResolve(room *Room, g *Game) bool {
	h.mu.Lock()
	if g.Closed {
		h.mu.Unlock()
		return false
	}
	if g.endedLocked() {
		h.finishGameLocked(room, g)
		h.mu.Unlock()
		return false
	}
	g.Phase = phaseResolve
	g.CurrentExec = nil
	g.LastEffect = ""
	g.RoundNotice = ""
	g.Queue = buildResolveQueue(g.Players, g.FirstSeatID)
	prevCardMap := buildPrevCardMap(g.Players)
	h.broadcastGameLocked(room, g)
	h.mu.Unlock()

	time.Sleep(resolveLeadDelay)

	// Queue 只在进入结算时写入一次，之后仅本协程读取
	for i, item := range g.Queue {
		h.mu.Lock()
		if g.Closed {
			h.mu.Unlock()
			return false
		}
		owner := g.Players[item.OwnerID]
		if owner == nil || owner.Left {
			h.mu.Unlock()
			continue
		}
		prevCard := prevCardMap[item.UID]
		g.CurrentExec = &ExecView{
			QIndex:   i,
			UID:      item.UID,
			OwnerID:  item.OwnerID,
			Card:     item.Card,
			TargetID: previewTargetID(g.Players, item.OwnerID, item.Card, prevCard),
		}
		g.LastEffect = ""
		h.broadcastGameLocked(room, g)
		h.mu.Unlock()

		time.Sleep(revealDelay)

		h.mu.Lock()
		if g.Closed {
			h.mu.Unlock()
			return false
		}
		owner = g.Players[item.OwnerID]
		if owner == nil || owner.Left {
			h.mu.Unlock()
			continue
		}
		outcome := applyCard(g.Players, item.OwnerID, item.Card, prevCard)
		g.CurrentExec = &ExecView{
			QIndex:   i,
			UID:      item.UID,
			OwnerID:  item.OwnerID,
			Card:     item.Card,
			TargetID: outcome.TargetID,
		}
		g.LastEffect = outcome.Effect
		if outcome.Flash != nil {
			if target := g.Players[outcome.Flash.SeatID]; target != nil {
				target.Flash = outcome.Flash.Type
				h.scheduleFlashClear(room, g, target.SeatID, outcome.Flash.Type)
			}
		}
		h.broadcastGameLocked(room, g)
		h.mu.Unlock()

		time.Sleep(effectDelay)

		h.mu.Lock()
		if g.Closed {
			h.mu.Unlock()
			return false
		}
		if g.endedLocked() {
			h.finishGameLocked(room, g)
			h.mu.Unlock()
			return false
		}
		h.mu.Unlock()
	}

	h.mu.Lock()
	if g.Closed {
		h.mu.Unlock()
		return false
	}
	g.CurrentExec = nil
	g.LastEffect = ""
	for _, p := range g.Players {
		p.PlayArea = nil
		p.Shield = false
		p.Mirror = false
	}
	h.broadcastGameLocked(room, g)
	h.mu.Unlock()

	time.Sleep(roundGapDelay)

	h.mu.Lock()
	if g.Closed {
		h.mu.Unlock()
		return false
	}
	h.startRoundLocked(room, g)
	h.mu.Unlock()
	return true
}

// scheduleFlashClear 在闪烁动画时长后清掉玩家的 flash 并广播。
func (h *Hub) scheduleFlashClear(room *Room, g *Game, seatID int, flashType string) {
	time.AfterFunc(flashDelay, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if g.Closed || room.Game != g {
			return
		}
		p := g.Players[seatID]
		if p != nil && p.Flash == flashType {
			p.Flash = ""
			h.broadcastGameLocked(room, g)
		}
	})
}

func (h *Hub) finishGameLocked(room *Room, g *Game) {
	g.Phase = phaseOver
	h.broadcastGameLocked(room, g)
}

/* ===== 玩家操作（入站消息处理） ===== */

// activeGameLocked 取出连接当前所在的对局与自己的座位，校验对局存在、未结束、自己仍存活。
// 调用方需持有 Hub.mu。
func activeGameLocked(c *Client) (*Room, *Game, *gamePlayer, error) {
	room := c.room
	if room == nil || room.Game == nil {
		return nil, nil, nil, errors.New("当前不在对局中")
	}
	g := room.Game
	if g.Phase == phaseOver {
		return nil, nil, nil, errors.New("对局已结束")
	}
	p := g.playerFor(c)
	if p == nil || !p.Alive || p.Left {
		return nil, nil, nil, errors.New("你已被淘汰")
	}
	return room, g, p, nil
}

func (h *Hub) insertCard(c *Client, handIndex int) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	room, g, p, err := activeGameLocked(c)
	if err != nil {
		return err
	}
	if g.Phase != phasePlan {
		return errors.New("当前不是出牌阶段")
	}
	if len(p.PlayArea) >= gameMaxPlay {
		return errors.New("出牌区已满")
	}
	if handIndex < 0 || handIndex >= len(p.Hand) {
		return errors.New("手牌序号无效")
	}
	card := p.Hand[handIndex]
	if cyclesLeft(p) < cardCost(card, p.Role) {
		return fmt.Errorf("时钟周期不够（本回合只剩 %d 个）", cyclesLeft(p))
	}
	p.Hand = append(p.Hand[:handIndex], p.Hand[handIndex+1:]...)
	g.uidCounter++
	p.PlayArea = append(p.PlayArea, PlayedCard{UID: g.uidCounter, Card: card})
	h.broadcastGameLocked(room, g)
	return nil
}

func (h *Hub) recallCard(c *Client, uid int64) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	room, g, p, err := activeGameLocked(c)
	if err != nil {
		return err
	}
	if g.Phase != phasePlan {
		return errors.New("当前不是出牌阶段")
	}
	for i, item := range p.PlayArea {
		if item.UID != uid {
			continue
		}
		p.PlayArea = append(p.PlayArea[:i], p.PlayArea[i+1:]...)
		p.Hand = append(p.Hand, item.Card)
		h.broadcastGameLocked(room, g)
		return nil
	}
	return errors.New("出牌区没有这张牌")
}

// resolveNow 标记自己本回合已就绪；所有存活玩家都就绪后对局循环立即进入结算。
func (h *Hub) resolveNow(c *Client) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	room, g, p, err := activeGameLocked(c)
	if err != nil {
		return err
	}
	if g.Phase != phasePlan {
		return errors.New("当前不是出牌阶段")
	}
	if !p.Ready {
		p.Ready = true
		h.broadcastGameLocked(room, g)
		g.signal()
	}
	return nil
}

/* ===== 快照 ===== */

// stateFor 生成某个座位的个性化快照：只有该座位自己的手牌是明牌，其他人只给手牌数。
func (g *Game) stateFor(seatID int) *GameStateView {
	state := &GameStateView{
		RoomSize:    len(g.Players),
		Mode:        g.modeOrDefault(),
		MySeatID:    seatID,
		Phase:       g.Phase,
		Round:       g.Round,
		TimeLeft:    g.TimeLeft,
		TimeLimit:   gameThinkSeconds,
		FirstSeatID: g.FirstSeatID,
		Players:     make([]GamePlayerView, 0, len(g.Players)),
		MyHand:      []string{},
		CurrentExec: g.CurrentExec,
		LastEffect:  g.LastEffect,
		RoundNotice: g.RoundNotice,
	}
	for _, p := range g.Players {
		if p == nil {
			continue
		}
		area := make([]PlayedCardView, 0, len(p.PlayArea))
		for _, item := range p.PlayArea {
			area = append(area, PlayedCardView{UID: item.UID, Card: item.Card})
		}
		name, avatar := "", ""
		if p.Client != nil {
			name, avatar = p.Client.name, p.Client.avatar
		}
		state.Players = append(state.Players, GamePlayerView{
			SeatID:    p.SeatID,
			Name:      name,
			Avatar:    avatar,
			Alive:     p.Alive && !p.Left,
			Bits:      append([]int(nil), p.Bits...),
			HandCount: len(p.Hand),
			PlayArea:  area,
			Flash:     p.Flash,
			Ready:     p.Ready,
			Shield:    p.Shield,
			Mirror:    p.Mirror,
			Loop:      p.Loop,
			SkipOnce:  p.SkipOnce,
			Role:      p.Role,
			Identity:  identityForView(p, seatID, g.Phase),
		})
		if p.SeatID == seatID {
			state.MyHand = append(state.MyHand, p.Hand...)
		}
	}
	if g.Phase == phaseOver {
		state.Result = g.resultFor(seatID)
	}
	return state
}

func (g *Game) modeOrDefault() string {
	if g.Mode == modeIdentity {
		return modeIdentity
	}
	return modeClassic
}

// identityForView：身份只给本人看；对局结束后全员公开。
func identityForView(p *gamePlayer, viewerSeatID int, phase string) string {
	if p.Identity == "" {
		return ""
	}
	if p.SeatID == viewerSeatID || phase == phaseOver {
		return p.Identity
	}
	return ""
}

func (g *Game) resultFor(seatID int) *GameResultView {
	me := g.Players[seatID]
	res := &GameResultView{Outcome: "lose", Round: g.Round, Mode: g.modeOrDefault()}
	if g.Mode == modeIdentity {
		winner := evaluateIdentityWinner(g.Players)
		res.Winner = winner
		if me != nil {
			res.MyIdentity = me.Identity
			if winner != "" && identityCamp(me.Identity) == winner {
				res.Outcome = "win"
			}
		}
		ids := make(map[string]string, len(g.Players))
		for _, p := range g.Players {
			if p != nil && p.Identity != "" {
				ids[strconv.Itoa(p.SeatID)] = p.Identity
			}
		}
		res.Identities = ids
		return res
	}
	if me != nil && me.Alive && !me.Left && g.aliveCount() == 1 {
		res.Outcome = "win"
	}
	return res
}

// broadcastGameLocked 给每个在线玩家各发一份自己的快照。调用方需持有 Hub.mu。
func (h *Hub) broadcastGameLocked(room *Room, g *Game) {
	for _, p := range g.Players {
		if p == nil || p.Client == nil || p.Left {
			continue
		}
		payload := encodeOutbound(Outbound{
			Type:  OutGameState,
			State: g.stateFor(p.SeatID),
		})
		p.Client.trySend(payload)
	}
}

/* ===== 纯规则（与前端 game/logic.js 一一对应） ===== */

func bitsToString(bits []int) string {
	var b strings.Builder
	for i := len(bits) - 1; i >= 0; i-- {
		if bits[i] != 0 {
			b.WriteByte('1')
		} else {
			b.WriteByte('0')
		}
	}
	return b.String()
}

func nextAliveSeat(players []*gamePlayer, seatID int, delta int) *int {
	total := len(players)
	for k := 1; k < total; k++ {
		idx := ((seatID+delta*k)%total + total) % total
		p := players[idx]
		if p != nil && p.Alive {
			id := idx
			return &id
		}
	}
	return nil
}

func previewTargetID(players []*gamePlayer, ownerID int, card string, prevCard string) *int {
	eff := card
	if card == cardCopy {
		eff = prevCard
	}
	var target *int
	switch eff {
	case cardAttack, cardShr, cardSwap, cardLoop, cardSkip:
		target = nextAliveSeat(players, ownerID, 1)
	case cardPrevAttack:
		target = nextAliveSeat(players, ownerID, -1)
	default:
		id := ownerID
		target = &id
	}
	return target
}

// buildPrevCardMap 给每张牌算出「它前面那张非复制牌」的牌 key，用于复制卡和结算前的目标预览。
func buildPrevCardMap(players []*gamePlayer) map[int64]string {
	prev := make(map[int64]string)
	for _, p := range players {
		if p == nil {
			continue
		}
		eff := ""
		for _, item := range p.PlayArea {
			prev[item.UID] = eff
			if item.Card != cardCopy {
				eff = item.Card
			}
		}
	}
	return prev
}

// cyclesMax：汇编 ASM 每回合 4 个周期，其余 3 个
func cyclesMax(role string) int {
	if role == roleASM {
		return gameClockCycles + 1
	}
	return gameClockCycles
}

// cyclesUsed / cyclesLeft：本回合已占用的时钟周期与剩余周期（按角色折扣算）
func cyclesUsed(p *gamePlayer) int {
	used := 0
	for _, item := range p.PlayArea {
		used += cardCost(item.Card, p.Role)
	}
	return used
}

func cyclesLeft(p *gamePlayer) int {
	left := cyclesMax(p.Role) - cyclesUsed(p)
	if left < 0 {
		return 0
	}
	return left
}

func (p *gamePlayer) name() string {
	if p.Client != nil {
		return p.Client.name
	}
	return "玩家"
}

// bitValue / bitsFromValue：4 盏灯与 0~15 分互转
func bitValue(bits []int) int {
	value := 0
	for i, bit := range bits {
		if bit != 0 {
			value += 1 << i
		}
	}
	return value
}

func bitsFromValue(value int) []int {
	bits := make([]int, 4)
	for i := range bits {
		bits[i] = (value >> i) & 1
	}
	return bits
}

func buildResolveQueue(players []*gamePlayer, firstSeatID int) []queueItem {
	total := len(players)
	maxLen := 0
	for _, p := range players {
		if p != nil && len(p.PlayArea) > maxLen {
			maxLen = len(p.PlayArea)
		}
	}
	queue := make([]queueItem, 0)
	for round := 0; round < maxLen; round++ {
		for k := 0; k < total; k++ {
			seatID := (firstSeatID + k) % total
			p := players[seatID]
			if p == nil || round >= len(p.PlayArea) {
				continue
			}
			item := p.PlayArea[round]
			queue = append(queue, queueItem{OwnerID: seatID, Card: item.Card, UID: item.UID})
		}
	}
	return queue
}

type cardFlash struct {
	SeatID int
	Type   string
}

type cardOutcome struct {
	Effect   string
	TargetID *int
	Flash    *cardFlash
}

// applyCard 直接在服务端状态上应用一张牌并返回播报信息，规则与前端 applyCard 完全一致。
// prevCard 仅复制卡使用：它要复制的那张牌（由 buildPrevCardMap 算出），空串表示没有上一张牌。
func applyCard(players []*gamePlayer, ownerID int, card string, prevCard string) cardOutcome {
	owner := players[ownerID]
	if owner == nil || !owner.Alive {
		return cardOutcome{Effect: "已被淘汰，卡牌无效"}
	}

	selfID := ownerID
	outcome := cardOutcome{TargetID: &selfID}

	// 复制卡：直接按上一张牌的效果再执行一次（以自己为出牌人）
	if card == cardCopy {
		if prevCard == "" || prevCard == cardCopy {
			outcome.Effect = fmt.Sprintf("%s 复制空放：出牌区里还没有可复制的牌", owner.name())
			return outcome
		}
		copied := applyCard(players, ownerID, prevCard, "")
		copied.Effect = "📋 复制 → " + copied.Effect
		return copied
	}

	switch {
	case card == cardReset:
		before := bitsToString(owner.Bits)
		idx := indexOfBit(owner.Bits, 0)
		if idx >= 0 {
			owner.Bits[idx] = 1
			outcome.Effect = fmt.Sprintf("%s：%s → %s", owner.name(), before, bitsToString(owner.Bits))
			outcome.Flash = &cardFlash{SeatID: ownerID, Type: "heal"}
		} else {
			outcome.Effect = fmt.Sprintf("%s 没有 0 位，无变化（%s）", owner.name(), before)
		}

	case card == cardFlip:
		before := bitsToString(owner.Bits)
		// 只翻低两位（1 分灯和 2 分灯），与前端逻辑及旧版 main 分支保持一致
		idx := rand.Intn(2)
		if owner.Role == roleJavaScript {
			// JavaScript 被动：最右两盏有灭着的就必定点亮它
			if owner.Bits[0] == 0 {
				idx = 0
			} else if owner.Bits[1] == 0 {
				idx = 1
			}
		}
		if owner.Bits[idx] == 1 {
			owner.Bits[idx] = 0
		} else {
			owner.Bits[idx] = 1
		}
		outcome.Effect = fmt.Sprintf("%s 翻转低位：%s → %s", owner.name(), before, bitsToString(owner.Bits))
		flashType := "hurt"
		if owner.Bits[idx] == 1 {
			flashType = "heal"
		}
		outcome.Flash = &cardFlash{SeatID: ownerID, Type: flashType}

	case card == cardBreak:
		if owner.Shield {
			outcome.Effect = fmt.Sprintf("%s 的断点已在生效中，这张重复了", owner.name())
		} else {
			owner.Shield = true
			outcome.Effect = fmt.Sprintf("%s ⛔ 架起断点：本回合第一次受到伤害将被抵消", owner.name())
		}

	case card == cardLoop:
		tid := nextAliveSeat(players, ownerID, 1)
		if tid == nil {
			outcome.TargetID = nil
			outcome.Effect = "没有可贴死循环的目标"
			break
		}
		outcome.TargetID = tid
		target := players[*tid]
		if target.Loop {
			outcome.Effect = fmt.Sprintf("%s 身上已经有死循环了，这张重复了", target.name())
			break
		}
		target.Loop = true
		outcome.Effect = fmt.Sprintf("%s 🔂 给 %s 贴上死循环（下回合开始若为奇数血将跳过摸牌）", owner.name(), target.name())

	case card == cardSkip:
		tid := nextAliveSeat(players, ownerID, 1)
		if tid == nil {
			outcome.TargetID = nil
			outcome.Effect = "没有可贴跳过卡的目标"
			break
		}
		outcome.TargetID = tid
		target := players[*tid]
		if target.SkipOnce {
			outcome.Effect = fmt.Sprintf("%s 已经被贴过跳过卡了，这张重复了", target.name())
			break
		}
		target.SkipOnce = true
		outcome.Effect = fmt.Sprintf("%s ⏭️ 给 %s 贴上跳过卡（下回合跳过摸牌）", owner.name(), target.name())

	case card == cardReverse:
		before := bitsToString(owner.Bits)
		oldHP := bitValue(owner.Bits)
		for i := range owner.Bits {
			if owner.Bits[i] == 1 {
				owner.Bits[i] = 0
			} else {
				owner.Bits[i] = 1
			}
		}
		newHP := bitValue(owner.Bits)
		outcome.Effect = fmt.Sprintf("%s 🔃 反转：%s → %s（15 − %d = %d 分）", owner.name(), before, bitsToString(owner.Bits), oldHP, newHP)
		flashType := "hurt"
		if newHP > oldHP {
			flashType = "heal"
		}
		outcome.Flash = &cardFlash{SeatID: ownerID, Type: flashType}

	case card == cardMirror:
		if owner.Mirror {
			outcome.Effect = fmt.Sprintf("%s 的反弹已在生效中，这张重复了", owner.name())
		} else {
			owner.Mirror = true
			outcome.Effect = fmt.Sprintf("%s 🪞 架起反弹：本回合第一次受到攻击/逆袭/右移时伤害原样弹回", owner.name())
		}

	case card == cardSwap:
		tid := nextAliveSeat(players, ownerID, 1)
		if tid == nil {
			outcome.TargetID = nil
			outcome.Effect = "没有可交换的目标"
			break
		}
		outcome.TargetID = tid
		target := players[*tid]
		aBefore := bitValue(owner.Bits)
		tBefore := bitValue(target.Bits)
		owner.Bits, target.Bits = target.Bits, owner.Bits
		outcome.Effect = fmt.Sprintf("%s 🔁 %s：交换血量 %d ↔ %d（%s 变成 %d 分，%s 变成 %d 分）",
			owner.name(), target.name(), aBefore, tBefore, owner.name(), bitValue(owner.Bits), target.name(), bitValue(target.Bits))
		flashType := "hurt"
		if bitValue(owner.Bits) >= aBefore {
			flashType = "heal"
		}
		outcome.Flash = &cardFlash{SeatID: ownerID, Type: flashType}

	case card == cardShr:
		tid := nextAliveSeat(players, ownerID, 1)
		if tid == nil {
			outcome.TargetID = nil
			outcome.Effect = "没有可减半的目标"
			break
		}
		outcome.TargetID = tid
		target := players[*tid]
		before := bitsToString(target.Bits)
		if target.Shield {
			target.Shield = false
			outcome.Effect = fmt.Sprintf("%s ⏩ 对 %s 执行右移，但被 ⛔ 断点拦截，伤害无效（%s）", owner.name(), target.name(), before)
			outcome.Flash = &cardFlash{SeatID: *tid, Type: "heal"}
			break
		}
		if target.Mirror {
			target.Mirror = false
			if owner.Shield {
				owner.Shield = false
				outcome.Effect = fmt.Sprintf("%s ⏩ 对 %s 执行右移，被 🪞 反弹，但 %s 自己的 ⛔ 断点把反弹挡掉了（%s）", owner.name(), target.name(), owner.name(), before)
				outcome.Flash = &cardFlash{SeatID: *tid, Type: "heal"}
				break
			}
			aBefore := bitsToString(owner.Bits)
			aHP := bitValue(owner.Bits)
			newA := aHP / 2
			owner.Bits = bitsFromValue(newA)
			outcome.Effect = fmt.Sprintf("%s ⏩ %s：被 🪞 反弹，右移落回 %s 自己头上（%s → %s，掉 %d 分）", owner.name(), target.name(), owner.name(), aBefore, bitsToString(owner.Bits), aHP-newA)
			outcome.Flash = &cardFlash{SeatID: ownerID, Type: "hurt"}
			break
		}
		oldHP := bitValue(target.Bits)
		newHP := oldHP / 2
		target.Bits = bitsFromValue(newHP)
		outcome.Effect = fmt.Sprintf("%s ⏩ %s：%s → %s（血量减半，掉 %d 分）", owner.name(), target.name(), before, bitsToString(target.Bits), oldHP-newHP)
		outcome.Flash = &cardFlash{SeatID: *tid, Type: "hurt"}

	case card == cardAttack || card == cardPrevAttack:
		delta := 1
		if card == cardPrevAttack {
			delta = -1
		}
		tid := nextAliveSeat(players, ownerID, delta)
		if tid == nil {
			outcome.TargetID = nil
			outcome.Effect = "没有可攻击的目标"
			break
		}
		outcome.TargetID = tid
		target := players[*tid]
		before := bitsToString(target.Bits)
		arrow := "⚔️"
		if card == cardPrevAttack {
			arrow = "🗡️"
		}
		if target.Shield {
			target.Shield = false
			outcome.Effect = fmt.Sprintf("%s %s %s：被 ⛔ 断点拦截，伤害无效（%s）", owner.name(), arrow, target.name(), before)
			outcome.Flash = &cardFlash{SeatID: *tid, Type: "heal"}
			break
		}
		if target.Mirror {
			target.Mirror = false
			ridx := indexOfBit(target.Bits, 1)
			if owner.Role == roleC {
				ridx = lastIndexOfBit(target.Bits, 1)
			}
			if ridx < 0 {
				outcome.Effect = fmt.Sprintf("%s 没有亮着的灯，反弹落空", target.name())
				break
			}
			if owner.Shield {
				owner.Shield = false
				outcome.Effect = fmt.Sprintf("%s %s %s：被 🪞 反弹，但 %s 自己的 ⛔ 断点把反弹挡掉了（%s）", owner.name(), arrow, target.name(), owner.name(), before)
				outcome.Flash = &cardFlash{SeatID: *tid, Type: "heal"}
				break
			}
			aBefore := bitsToString(owner.Bits)
			owner.Bits[ridx] = 0
			outcome.Effect = fmt.Sprintf("%s %s %s：被 🪞 反弹，伤害弹回给 %s（%s → %s）", owner.name(), arrow, target.name(), owner.name(), aBefore, bitsToString(owner.Bits))
			outcome.Flash = &cardFlash{SeatID: ownerID, Type: "hurt"}
			break
		}
		idx := indexOfBit(target.Bits, 1)
		if owner.Role == roleC {
			idx = lastIndexOfBit(target.Bits, 1) // C 语言被动：打最左边亮着的灯，单次伤害最大
		}
		if idx >= 0 {
			target.Bits[idx] = 0
			outcome.Effect = fmt.Sprintf("%s %s %s：%s → %s", owner.name(), arrow, target.name(), before, bitsToString(target.Bits))
			outcome.Flash = &cardFlash{SeatID: *tid, Type: "hurt"}
		} else {
			outcome.Effect = fmt.Sprintf("%s 没有 1 位，攻击无效", target.name())
		}
	}

	for _, p := range players {
		if p == nil || !p.Alive {
			continue
		}
		allZero := true
		for _, bit := range p.Bits {
			if bit != 0 {
				allZero = false
				break
			}
		}
		if allZero {
			p.Alive = false
		}
	}
	return outcome
}

func indexOfBit(bits []int, want int) int {
	for i, bit := range bits {
		if bit == want {
			return i
		}
	}
	return -1
}

func lastIndexOfBit(bits []int, want int) int {
	for i := len(bits) - 1; i >= 0; i-- {
		if bits[i] == want {
			return i
		}
	}
	return -1
}
