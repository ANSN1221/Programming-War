package main

import (
	"errors"
	"fmt"
	"math/rand"
	"strings"
	"time"
)

/* 卡牌 key，与前端 constants.js 的 CARD_TYPES 保持一致 */
const (
	cardReset      = "reset"
	cardFlip       = "flip"
	cardAttack     = "attack"
	cardPrevAttack = "prevAttack"
)

var cardKeys = []string{cardReset, cardFlip, cardAttack, cardPrevAttack}

/* 规则常量，与前端 constants.js 保持一致；思考时间固定 20 秒不可配置 */
const (
	gameThinkSeconds = 20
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
	uidCounter  int64
	wake        chan struct{}
	Closed      bool
}

func newGame(room *Room) *Game {
	g := &Game{
		Players: make([]*gamePlayer, len(room.Seats)),
		Phase:   phasePlan,
		wake:    make(chan struct{}, 1),
	}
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
		}
	}
	return g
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
	return cardKeys[rand.Intn(len(cardKeys))]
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
		if p.Alive && !p.Left {
			aliveSeats = append(aliveSeats, p.SeatID)
		}
	}
	g.FirstSeatID = 0
	if len(aliveSeats) > 0 {
		g.FirstSeatID = aliveSeats[rand.Intn(len(aliveSeats))]
	}
	for _, p := range g.Players {
		if p == nil || !p.Alive || p.Left {
			continue
		}
		for k := 0; k < gameDrawPerRound && len(p.Hand) < gameMaxHand; k++ {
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
			if g.aliveCount() <= 1 {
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
	if g.aliveCount() <= 1 {
		h.finishGameLocked(room, g)
		h.mu.Unlock()
		return false
	}
	g.Phase = phaseResolve
	g.CurrentExec = nil
	g.LastEffect = ""
	g.Queue = buildResolveQueue(g.Players, g.FirstSeatID)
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
		g.CurrentExec = &ExecView{
			QIndex:   i,
			UID:      item.UID,
			OwnerID:  item.OwnerID,
			Card:     item.Card,
			TargetID: previewTargetID(g.Players, item.OwnerID, item.Card),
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
		outcome := applyCard(g.Players, item.OwnerID, item.Card)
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
		if g.aliveCount() <= 1 {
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
		})
		if p.SeatID == seatID {
			state.MyHand = append(state.MyHand, p.Hand...)
		}
	}
	if g.Phase == phaseOver {
		outcome := "lose"
		me := g.Players[seatID]
		if me != nil && me.Alive && !me.Left && g.aliveCount() == 1 {
			outcome = "win"
		}
		state.Result = &GameResultView{Outcome: outcome, Round: g.Round}
	}
	return state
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

func previewTargetID(players []*gamePlayer, ownerID int, card string) *int {
	var target *int
	if card == cardAttack {
		target = nextAliveSeat(players, ownerID, 1)
	} else if card == cardPrevAttack {
		target = nextAliveSeat(players, ownerID, -1)
	} else {
		id := ownerID
		target = &id
	}
	return target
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
func applyCard(players []*gamePlayer, ownerID int, card string) cardOutcome {
	owner := players[ownerID]
	if owner == nil || !owner.Alive {
		return cardOutcome{Effect: "已被淘汰，卡牌无效"}
	}

	selfID := ownerID
	outcome := cardOutcome{TargetID: &selfID}

	switch {
	case card == cardReset:
		before := bitsToString(owner.Bits)
		idx := indexOfBit(owner.Bits, 0)
		if idx >= 0 {
			owner.Bits[idx] = 1
			outcome.Effect = fmt.Sprintf("%s：%s → %s", owner.Client.name, before, bitsToString(owner.Bits))
			outcome.Flash = &cardFlash{SeatID: ownerID, Type: "heal"}
		} else {
			outcome.Effect = fmt.Sprintf("%s 没有 0 位，无变化（%s）", owner.Client.name, before)
		}

	case card == cardFlip:
		before := bitsToString(owner.Bits)
		// 只翻低两位（1 分灯和 2 分灯），与前端逻辑及旧版 main 分支保持一致
		idx := rand.Intn(2)
		if owner.Bits[idx] == 1 {
			owner.Bits[idx] = 0
		} else {
			owner.Bits[idx] = 1
		}
		outcome.Effect = fmt.Sprintf("%s 翻转低位：%s → %s", owner.Client.name, before, bitsToString(owner.Bits))
		flashType := "hurt"
		if owner.Bits[idx] == 1 {
			flashType = "heal"
		}
		outcome.Flash = &cardFlash{SeatID: ownerID, Type: flashType}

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
		idx := indexOfBit(target.Bits, 1)
		if idx >= 0 {
			target.Bits[idx] = 0
			arrow := "⚔️"
			if card == cardPrevAttack {
				arrow = "🗡️"
			}
			outcome.Effect = fmt.Sprintf("%s %s %s：%s → %s", owner.Client.name, arrow, target.Client.name, before, bitsToString(target.Bits))
			outcome.Flash = &cardFlash{SeatID: target.SeatID, Type: "hurt"}
		} else {
			outcome.Effect = fmt.Sprintf("%s 没有 1 位，攻击无效", target.Client.name)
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
