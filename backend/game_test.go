package main

import (
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// drawsForRole 返回某角色每回合的摸牌数：Python 摸 4 张，其余 3 张（与 game.go startRoundLocked 一致）。
func drawsForRole(role string) int {
	if role == rolePython {
		return gameDrawPerRound + 1
	}
	return gameDrawPerRound
}

// startTwoPlayerGame 让两个客户端进入同一个 2 人房并等到双方都收到 game_start。
func startTwoPlayerGame(t *testing.T) (alice, bob *websocket.Conn, aliceStart, bobStart Outbound) {
	t.Helper()
	server := newTestServer(t)
	alice = dialTestClient(t, server)
	bob = dialTestClient(t, server)
	readUntil(t, alice, OutWelcome)
	readUntil(t, bob, OutWelcome)

	sendTestMsg(t, alice, Inbound{Type: InJoin, RoomSize: 2, Name: "阿甲"})
	readUntil(t, alice, OutJoined)
	sendTestMsg(t, bob, Inbound{Type: InJoin, RoomSize: 2, Name: "阿乙"})
	readUntil(t, bob, OutJoined)

	aliceStart = readUntil(t, alice, OutGameStart)
	bobStart = readUntil(t, bob, OutGameStart)
	return alice, bob, aliceStart, bobStart
}

func readGameStateUntil(t *testing.T, conn *websocket.Conn, pred func(*GameStateView) bool) *GameStateView {
	t.Helper()
	for {
		msg := readTestMsg(t, conn)
		if msg.Type == OutGameState && msg.State != nil && pred(msg.State) {
			return msg.State
		}
	}
}

func isPlanRound(round int) func(*GameStateView) bool {
	return func(s *GameStateView) bool {
		return s.Phase == phasePlan && s.Round == round
	}
}

func TestFullRoomDealsCardsPrivately(t *testing.T) {
	alice, bob, aliceStart, bobStart := startTwoPlayerGame(t)

	aState := readGameStateUntil(t, alice, isPlanRound(1))
	bState := readGameStateUntil(t, bob, isPlanRound(1))

	if aState.MySeatID != *aliceStart.MySeatID || bState.MySeatID != *bobStart.MySeatID {
		t.Fatalf("mySeatId mismatch: %d/%d and %d/%d", aState.MySeatID, *aliceStart.MySeatID, bState.MySeatID, *bobStart.MySeatID)
	}
	if aState.RoomSize != 2 || bState.RoomSize != 2 || len(aState.Players) != 2 {
		t.Fatalf("unexpected room/players: %+v", aState)
	}
	if aState.TimeLimit != gameThinkSeconds || aState.TimeLeft <= 0 || aState.TimeLeft > gameThinkSeconds {
		t.Fatalf("unexpected countdown: limit=%d left=%d", aState.TimeLimit, aState.TimeLeft)
	}
	// 默认摸 3 张；随机到 Python 的角色每回合多摸 1 张（4 张）
	for tag, st := range map[string]*GameStateView{"alice": aState, "bob": bState} {
		want := drawsForRole(st.Players[st.MySeatID].Role)
		if len(st.MyHand) != want {
			t.Fatalf("%s expected %d cards for role %s, got %d", tag, want, st.Players[st.MySeatID].Role, len(st.MyHand))
		}
	}
	valid := map[string]bool{}
	for _, key := range cardKeys {
		valid[key] = true
	}
	for _, card := range append(append([]string{}, aState.MyHand...), bState.MyHand...) {
		if !valid[card] {
			t.Fatalf("unexpected card key %q", card)
		}
	}
	for _, p := range aState.Players {
		if !p.Alive || p.HandCount != drawsForRole(p.Role) || len(p.PlayArea) != 0 || p.Ready {
			t.Fatalf("unexpected initial player state: %+v", p)
		}
		if len(p.Bits) != initialBitCount {
			t.Fatalf("expected %d bits, got %+v", initialBitCount, p.Bits)
		}
		for _, bit := range p.Bits {
			if bit != 1 {
				t.Fatalf("expected all bits 1, got %+v", p.Bits)
			}
		}
	}
	if aState.FirstSeatID != 0 && aState.FirstSeatID != 1 {
		t.Fatalf("unexpected first seat %d", aState.FirstSeatID)
	}
}

func TestInsertRecallAndReadyResolvesRound(t *testing.T) {
	alice, bob, aliceStart, bobStart := startTwoPlayerGame(t)
	aliceSeat := *aliceStart.MySeatID
	bobSeat := *bobStart.MySeatID

	readGameStateUntil(t, alice, isPlanRound(1))
	readGameStateUntil(t, bob, isPlanRound(1))

	// 阿甲插入第 0 张手牌：自己手牌少一张，对手只看到手牌数变化与出牌区
	sendTestMsg(t, alice, Inbound{Type: InInsertCard, HandIndex: 0})
	aliceRole := ""

	// 插一张后的正确手牌数 = 角色摸牌数 - 1（Python 是 3，其余是 2）
	afterInsert := func(seatID, n int, role string) bool { return n == drawsForRole(role)-1 }
	aInserted := readGameStateUntil(t, alice, func(s *GameStateView) bool {
		role := s.Players[aliceSeat].Role
		if s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 1 && afterInsert(aliceSeat, len(s.MyHand), role) {
			return true
		}
		return false
	})
	aliceRole = aInserted.Players[aliceSeat].Role
	uid := aInserted.Players[aliceSeat].PlayArea[0].UID
	bSeen := readGameStateUntil(t, bob, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 1 && afterInsert(aliceSeat, s.Players[aliceSeat].HandCount, aliceRole)
	})
	if len(bSeen.MyHand) != drawsForRole(bSeen.Players[bobSeat].Role) || bSeen.MySeatID != bobSeat {
		t.Fatalf("bob should still hold his own cards, got %+v", bSeen.MyHand)
	}

	// 非法手牌序号返回错误
	sendTestMsg(t, alice, Inbound{Type: InInsertCard, HandIndex: 99})
	if msg := readUntil(t, alice, OutError); msg.Error == "" {
		t.Fatal("expected error for invalid hand index")
	}

	// 收回出牌区里的牌，手牌恢复原数量
	sendTestMsg(t, alice, Inbound{Type: InRecallCard, UID: uid})
	readGameStateUntil(t, alice, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 0 && len(s.MyHand) == drawsForRole(aliceRole)
	})
	readGameStateUntil(t, bob, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 0 && s.Players[aliceSeat].HandCount == drawsForRole(aliceRole)
	})

	// 收回不存在的牌返回错误
	sendTestMsg(t, alice, Inbound{Type: InRecallCard, UID: 123456})
	if msg := readUntil(t, alice, OutError); msg.Error == "" {
		t.Fatal("expected error for unknown card uid")
	}

	// 双方各插一张牌
	sendTestMsg(t, alice, Inbound{Type: InInsertCard, HandIndex: 0})
	readGameStateUntil(t, alice, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 1
	})
	sendTestMsg(t, bob, Inbound{Type: InInsertCard, HandIndex: 0})
	readGameStateUntil(t, bob, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[bobSeat].PlayArea) == 1
	})

	// 阿甲先点就绪：只标记 ready，不立即结算
	sendTestMsg(t, alice, Inbound{Type: InResolveNow})
	readGameStateUntil(t, alice, func(s *GameStateView) bool {
		return s.Phase == phasePlan && s.Round == 1 && s.Players[aliceSeat].Ready
	})
	// 阿乙也点就绪 → 立即进入结算
	sendTestMsg(t, bob, Inbound{Type: InResolveNow})

	sawCurrentExec := false
	deadline := time.Now().Add(20 * time.Second)
	for {
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for round 2")
		}
		msg := readTestMsg(t, alice)
		if msg.Type != OutGameState || msg.State == nil {
			continue
		}
		s := msg.State
		if s.Phase == phaseResolve && s.CurrentExec != nil {
			sawCurrentExec = true
		}
		if s.Round == 2 && s.Phase == phasePlan {
			if !sawCurrentExec {
				t.Fatal("expected to see resolve steps before round 2")
			}
			// 回合 2 手牌数：剩牌(2/3 张，Python 多 1 张) + 摸牌(3/4 张) → 5~7 张；若被贴死循环且奇数血则跳过摸牌只剩 2~3 张
			okHand := func(n int) bool { return n >= 2 && n <= gameDrawPerRound+4 }
			if n := len(s.MyHand); !okHand(n) {
				t.Fatalf("expected 2~7 (or loop-skipped) cards in round 2, got %d", n)
			}
			for _, p := range s.Players {
				if !p.Alive {
					continue
				}
				okCount := okHand(p.HandCount)
				if !okCount || len(p.PlayArea) != 0 || p.Ready {
					t.Fatalf("unexpected round 2 player state: %+v", p)
				}
			}
			break
		}
	}

	bState := readGameStateUntil(t, bob, isPlanRound(2))
	if n := len(bState.MyHand); n < 2 || n > gameDrawPerRound+4 {
		t.Fatalf("bob expected 2~7 (or loop-skipped) cards in round 2, got %d", n)
	}
}

func TestLeaveDuringPlanGivesWinToRemainingPlayer(t *testing.T) {
	alice, bob, aliceStart, bobStart := startTwoPlayerGame(t)
	aliceSeat := *aliceStart.MySeatID
	bobSeat := *bobStart.MySeatID

	readGameStateUntil(t, alice, isPlanRound(1))
	readGameStateUntil(t, bob, isPlanRound(1))

	sendTestMsg(t, bob, Inbound{Type: InLeave})

	over := readGameStateUntil(t, alice, func(s *GameStateView) bool {
		return s.Phase == phaseOver
	})
	if over.Result == nil || over.Result.Outcome != "win" || over.Result.Round != 1 {
		t.Fatalf("expected alice to win when bob leaves in round 1, got %+v", over.Result)
	}
	if !over.Players[aliceSeat].Alive || over.Players[bobSeat].Alive {
		t.Fatalf("expected only alice alive, got %+v", over.Players)
	}
}

func TestApplyCardRules(t *testing.T) {
	newPlayers := func() []*gamePlayer {
		players := make([]*gamePlayer, 3)
		for i := range players {
			client := &Client{name: string(rune('A' + i))}
			players[i] = &gamePlayer{
				Client: client,
				SeatID: i,
				Bits:   []int{1, 1, 1, 1},
				Alive:  true,
			}
		}
		return players
	}

	// 重设卡：把第一个 0 位变 1
	players := newPlayers()
	players[0].Bits = []int{0, 1, 0, 1}
	out := applyCard(players, 0, cardReset, "")
	if players[0].Bits[0] != 1 || bitsToString(players[0].Bits) != "1011" {
		t.Fatalf("unexpected reset result: %+v", players[0].Bits)
	}
	if out.Flash == nil || out.Flash.Type != "heal" {
		t.Fatalf("expected heal flash, got %+v", out.Flash)
	}

	// 攻击卡：打到下一家最小的 1 位（bits[0] 是最低位，对应显示的最右一位）
	players = newPlayers()
	players[1].Bits = []int{0, 1, 1, 1}
	out = applyCard(players, 0, cardAttack, "")
	if out.TargetID == nil || *out.TargetID != 1 || bitsToString(players[1].Bits) != "1100" {
		t.Fatalf("unexpected attack result: target=%v bits=%+v", out.TargetID, players[1].Bits)
	}

	// 逆袭卡：打到上一家（0 号的上一家是 2 号）
	players = newPlayers()
	out = applyCard(players, 0, cardPrevAttack, "")
	if out.TargetID == nil || *out.TargetID != 2 || bitsToString(players[2].Bits) != "1110" {
		t.Fatalf("unexpected prevAttack result: target=%v bits=%+v", out.TargetID, players[2].Bits)
	}

	// 归零即淘汰；之后的攻击跳过阵亡座位
	players = newPlayers()
	players[1].Bits = []int{0, 0, 0, 1}
	applyCard(players, 0, cardAttack, "")
	if players[1].Alive {
		t.Fatal("expected seat 1 to be eliminated after last bit cleared")
	}
	out = applyCard(players, 0, cardAttack, "")
	if out.TargetID == nil || *out.TargetID != 2 {
		t.Fatalf("expected attack to skip dead seat and hit seat 2, got %v", out.TargetID)
	}
}

func TestNewCardsRules(t *testing.T) {
	newPlayers := func() []*gamePlayer {
		players := make([]*gamePlayer, 2)
		for i := range players {
			players[i] = &gamePlayer{
				Client: &Client{name: string(rune('A' + i))},
				SeatID: i,
				Bits:   []int{1, 1, 1, 1},
				Alive:  true,
			}
		}
		return players
	}

	// 右移卡：15 → 7（掉 8 分）
	players := newPlayers()
	out := applyCard(players, 0, cardShr, "")
	if bitValue(players[1].Bits) != 7 || out.Flash == nil || out.Flash.Type != "hurt" {
		t.Fatalf("unexpected shr result: bits=%v out=%+v", players[1].Bits, out)
	}

	// 交换卡：互换血量
	players = newPlayers()
	players[0].Bits = bitsFromValue(3)
	players[1].Bits = bitsFromValue(14)
	applyCard(players, 0, cardSwap, "")
	if bitValue(players[0].Bits) != 14 || bitValue(players[1].Bits) != 3 {
		t.Fatalf("unexpected swap result: %d / %d", bitValue(players[0].Bits), bitValue(players[1].Bits))
	}

	// 断点卡：挂上护盾，挡掉下一次攻击（伤害无效、护盾消耗）
	players = newPlayers()
	applyCard(players, 0, cardBreak, "")
	if !players[0].Shield {
		t.Fatal("expected shield after break")
	}
	out = applyCard(players, 1, cardAttack, "")
	if bitValue(players[0].Bits) != 15 || players[0].Shield {
		t.Fatalf("expected attack intercepted by shield, bits=%v shield=%v effect=%s", players[0].Bits, players[0].Shield, out.Effect)
	}

	// 死循环卡：贴在下一家身上
	players = newPlayers()
	applyCard(players, 0, cardLoop, "")
	if !players[1].Loop {
		t.Fatal("expected loop marker on next player")
	}

	// 复制卡：重复自己上一张牌；没有上一张则空放
	players = newPlayers()
	players[1].Bits = bitsFromValue(12) // 1100：攻击掉 4 → 8
	applyCard(players, 0, cardCopy, cardAttack)
	if bitValue(players[1].Bits) != 8 {
		t.Fatalf("expected copy of attack to deal 4, got %d", bitValue(players[1].Bits))
	}
	players = newPlayers()
	out = applyCard(players, 0, cardCopy, "")
	if bitValue(players[1].Bits) != 15 {
		t.Fatalf("expected copy without prev to be no-op, got %d", bitValue(players[1].Bits))
	}
}

func TestLoopJudgementSkipsDrawWhenOdd(t *testing.T) {
	mk := func(seat, hp int, loop bool) *gamePlayer {
		return &gamePlayer{
			SeatID: seat,
			Bits:   bitsFromValue(hp),
			Alive:  true,
			Loop:   loop,
		}
	}
	h := &Hub{}
	room := &Room{}
	g := &Game{Players: []*gamePlayer{mk(0, 15, true), mk(1, 8, true)}}
	h.startRoundLocked(room, g)
	if len(g.Players[0].Hand) != 0 {
		t.Fatalf("odd-hp player should skip draw, got %d cards", len(g.Players[0].Hand))
	}
	if len(g.Players[1].Hand) != gameDrawPerRound {
		t.Fatalf("even-hp player should draw %d cards, got %d", gameDrawPerRound, len(g.Players[1].Hand))
	}
	if g.Players[0].Loop || g.Players[1].Loop {
		t.Fatal("loop markers should be consumed after judgement")
	}
	if !strings.Contains(g.RoundNotice, "跳过摸牌") {
		t.Fatalf("expected round notice, got %q", g.RoundNotice)
	}
}

func TestInsertRespectsClockCycles(t *testing.T) {
	c := &Client{name: "A", done: make(chan struct{}), send: make(chan []byte, 16)}
	room := &Room{}
	p := &gamePlayer{
		Client: c, SeatID: 0, Bits: []int{1, 1, 1, 1}, Alive: true,
		Hand:     []string{"attack"},
		PlayArea: []PlayedCard{{UID: 1, Card: cardShr}, {UID: 2, Card: cardAttack}},
	}
	g := &Game{Players: []*gamePlayer{p}, Phase: phasePlan}
	room.Game = g
	c.room = room
	h := &Hub{}
	c.hub = h
	// 已用 3 个周期（右移 2 + 攻击 1），再插 1 费的攻击卡必须被拒绝
	if err := h.insertCard(c, 0); err == nil {
		t.Fatal("expected clock cycle limit error")
	}
	// 收回一张后周期恢复，可以再插
	p.PlayArea = p.PlayArea[:1]
	if err := h.insertCard(c, 0); err != nil {
		t.Fatalf("expected insert to succeed after freeing cycles, got %v", err)
	}
}

func TestRolePassives(t *testing.T) {
	// 周期：汇编 4，其余 3；SQL 的重设/倒置 0 费
	if cyclesMax(roleASM) != 4 || cyclesMax(rolePython) != 3 {
		t.Fatalf("unexpected cyclesMax: %d/%d", cyclesMax(roleASM), cyclesMax(rolePython))
	}
	if cardCost(cardReset, roleSQL) != 0 || cardCost(cardFlip, roleSQL) != 0 || cardCost(cardShr, roleSQL) != 2 {
		t.Fatal("unexpected sql cost discount")
	}
	// 摸牌：Python 摸 4 张；Haskell 手牌上限 10
	h := &Hub{}
	room := &Room{}
	mk := func(seat int, role string) *gamePlayer {
		return &gamePlayer{SeatID: seat, Bits: []int{1, 1, 1, 1}, Alive: true, Role: role, Hand: []string{}}
	}
	g := &Game{Players: []*gamePlayer{mk(0, rolePython), mk(1, roleHaskell), mk(2, roleASM)}}
	h.startRoundLocked(room, g)
	if len(g.Players[0].Hand) != gameDrawPerRound+1 {
		t.Fatalf("python should draw %d, got %d", gameDrawPerRound+1, len(g.Players[0].Hand))
	}
	hs := mk(1, roleHaskell)
	hs.Hand = make([]string, 9) // 已有 9 张：还能摸 1 张到 10 张上限
	g2 := &Game{Players: []*gamePlayer{hs}}
	h.startRoundLocked(room, g2)
	if len(hs.Hand) != 10 {
		t.Fatalf("haskell hand cap should be 10, got %d", len(hs.Hand))
	}

	// C 语言：攻击灭最高位（15 → 7，掉 8 分）
	players := []*gamePlayer{
		{Client: &Client{name: "C子"}, SeatID: 0, Bits: []int{1, 1, 1, 1}, Alive: true, Role: roleC},
		{Client: &Client{name: "乙"}, SeatID: 1, Bits: []int{1, 1, 1, 1}, Alive: true, Role: rolePython},
	}
	applyCard(players, 0, cardAttack, "")
	if bitValue(players[1].Bits) != 7 {
		t.Fatalf("C attack should clear highest bit (15→7), got %d", bitValue(players[1].Bits))
	}

	// JavaScript：倒置卡有灭着的小灯必定点亮（不会掉血/出局）
	players = []*gamePlayer{
		{Client: &Client{name: "JS"}, SeatID: 0, Bits: bitsFromValue(1), Alive: true, Role: roleJavaScript},
		{Client: &Client{name: "乙"}, SeatID: 1, Bits: []int{1, 1, 1, 1}, Alive: true},
	}
	for i := 0; i < 20; i++ {
		applyCard(players, 0, cardFlip, "")
		if bitValue(players[0].Bits) == 0 {
			t.Fatal("JS flip should never kill the owner")
		}
	}
}

func TestIdentityMode(t *testing.T) {
	// evaluateIdentityWinner 各种局面
	mk := func(identity string, alive bool) *gamePlayer {
		return &gamePlayer{Identity: identity, Alive: alive, Bits: bitsFromValue(15)}
	}
	cases := []struct {
		name    string
		players []*gamePlayer
		want    string
	}{
		{"root alive & threats dead", []*gamePlayer{mk(identityRoot, true), mk(identityThread, false), mk(identityVirus, false), mk(identityTrojan, false)}, identityRoot},
		{"root alive & virus alive", []*gamePlayer{mk(identityRoot, true), mk(identityThread, true), mk(identityVirus, true), mk(identityTrojan, false)}, ""},
		{"root dead, virus alive, trojan alive", []*gamePlayer{mk(identityRoot, false), mk(identityThread, false), mk(identityVirus, true), mk(identityTrojan, true)}, identityVirus},
		{"root dead, only trojan left", []*gamePlayer{mk(identityRoot, false), mk(identityThread, false), mk(identityVirus, false), mk(identityTrojan, true)}, identityTrojan},
		{"root dead, trojan & thread alive", []*gamePlayer{mk(identityRoot, false), mk(identityThread, true), mk(identityVirus, false), mk(identityTrojan, true)}, identityVirus},
		{"root dead, only thread left", []*gamePlayer{mk(identityRoot, false), mk(identityThread, true), mk(identityVirus, false), mk(identityTrojan, false)}, identityVirus},
		{"root dead, trojan dead, virus dead", []*gamePlayer{mk(identityRoot, false), mk(identityThread, true), mk(identityVirus, false), mk(identityTrojan, false)}, identityVirus},
	}
	for _, c := range cases {
		if got := evaluateIdentityWinner(c.players); got != c.want {
			t.Fatalf("%s: got %q want %q", c.name, got, c.want)
		}
	}

	// 4 人房 newGame 分配身份：恰好是四个不同身份，mode=identity；3 人房是 classic
	room4 := &Room{Seats: make([]*Client, 4)}
	for i := range room4.Seats {
		room4.Seats[i] = &Client{name: "P" + strconv.Itoa(i)}
	}
	g := newGame(room4)
	if g.Mode != modeIdentity {
		t.Fatalf("4 人房应为 identity 模式，got %s", g.Mode)
	}
	seen := map[string]bool{}
	for _, p := range g.Players {
		if p == nil || p.Identity == "" {
			t.Fatal("4 人房每个座位都应有身份")
		}
		seen[p.Identity] = true
	}
	if len(seen) != 4 {
		t.Fatalf("4 个身份应各不相同，got %v", seen)
	}
	room3 := &Room{Seats: []*Client{{name: "A"}, {name: "B"}, {name: "C"}}}
	if g3 := newGame(room3); g3.Mode != modeClassic {
		t.Fatalf("3 人房应为 classic 模式，got %s", g3.Mode)
	}

	// stateFor：对局中只暴露自己的身份；结束后全员公开并给出胜方与个人结果
	g.Phase = phaseResolve
	meSeat := 0
	for i, p := range g.Players {
		if p.Identity == identityRoot {
			meSeat = i
		}
	}
	snap := g.stateFor(meSeat)
	if snap.Mode != modeIdentity {
		t.Fatalf("state mode = %s", snap.Mode)
	}
	for _, pv := range snap.Players {
		if pv.SeatID == meSeat {
			if pv.Identity != identityRoot {
				t.Fatalf("本人应看到自己的身份，got %q", pv.Identity)
			}
		} else if pv.Identity != "" {
			t.Fatalf("对局中不应暴露他人身份，seat %d got %q", pv.SeatID, pv.Identity)
		}
	}
	// 让主进程存活、其他三人出局 → 主进程阵营胜
	for i, p := range g.Players {
		if i != meSeat {
			p.Alive = false
			p.Bits = bitsFromValue(0)
		}
	}
	g.Phase = phaseOver
	over := g.stateFor(meSeat)
	for _, pv := range over.Players {
		if pv.Identity == "" {
			t.Fatalf("结束后应公开全部身份，seat %d 为空", pv.SeatID)
		}
	}
	if over.Result == nil || over.Result.Winner != identityRoot || over.Result.Outcome != "win" || len(over.Result.Identities) != 4 {
		t.Fatalf("unexpected result for root: %+v", over.Result)
	}
	// 内核线程与主进程同阵营，同样判 win
	threadSeat := 0
	for i, p := range g.Players {
		if p.Identity == identityThread {
			threadSeat = i
		}
	}
	if r := g.stateFor(threadSeat).Result; r == nil || r.Outcome != "win" {
		t.Fatalf("thread should share root camp win, got %+v", r)
	}
}

// TestIdentityModeFourPlayerRoom 走完整 WebSocket 流程：4 人进 4 人房自动开局 → 身份局；
// 每份快照只暴露自己的身份、4 个座位身份互不相同；3 人离开后剩下的玩家收到结束快照并公开全员身份。
func TestIdentityModeFourPlayerRoom(t *testing.T) {
	server := newTestServer(t)
	const n = 4
	conns := make([]*websocket.Conn, n)
	for i := 0; i < n; i++ {
		conns[i] = dialTestClient(t, server)
		readUntil(t, conns[i], OutWelcome)
	}
	for i := 0; i < n; i++ {
		sendTestMsg(t, conns[i], Inbound{Type: InJoin, RoomSize: n, Name: "身份玩家" + strconv.Itoa(i)})
		readUntil(t, conns[i], OutJoined)
	}
	for i := 0; i < n; i++ {
		readUntil(t, conns[i], OutGameStart)
	}

	ownByIdentity := map[string]bool{}
	for i := 0; i < n; i++ {
		st := readGameStateUntil(t, conns[i], isPlanRound(1))
		if st.Mode != modeIdentity {
			t.Fatalf("client %d expected identity mode, got %q", i, st.Mode)
		}
		if len(st.Players) != n {
			t.Fatalf("client %d expected %d players, got %d", i, n, len(st.Players))
		}
		myIdentity := ""
		for _, p := range st.Players {
			if p.SeatID == st.MySeatID {
				if p.Identity == "" {
					t.Fatalf("client %d should see own identity", i)
				}
				myIdentity = p.Identity
			} else if p.Identity != "" {
				t.Fatalf("client %d should NOT see seat %d identity during game, got %q", i, p.SeatID, p.Identity)
			}
		}
		if !strings.Contains(strings.Join(identityKeys, ","), myIdentity) {
			t.Fatalf("client %d got unknown identity %q", i, myIdentity)
		}
		ownByIdentity[myIdentity] = true
	}
	if len(ownByIdentity) != n {
		t.Fatalf("4 seats should carry 4 distinct identities, got %v", ownByIdentity)
	}

	// 3 人离开，只剩 conns[0]
	for i := 1; i < n; i++ {
		sendTestMsg(t, conns[i], Inbound{Type: InLeave})
		_ = conns[i].Close()
	}
	over := readGameStateUntil(t, conns[0], func(s *GameStateView) bool {
		return s.Phase == phaseOver && s.Result != nil
	})
	if over.Result.Winner == "" || over.Result.MyIdentity == "" || len(over.Result.Identities) != n {
		t.Fatalf("unexpected identity result: %+v", over.Result)
	}
	// 主进程一死就立即结算，所以胜方取决于离开顺序：校验结果自洽（胜方合法、个人胜负与阵营一致）
	if over.Result.Winner != identityRoot && over.Result.Winner != identityVirus && over.Result.Winner != identityTrojan {
		t.Fatalf("unexpected winner %q in %+v", over.Result.Winner, over.Result)
	}
	wantOutcome := "lose"
	if identityCamp(over.Result.MyIdentity) == over.Result.Winner {
		wantOutcome = "win"
	}
	if over.Result.Outcome != wantOutcome {
		t.Fatalf("outcome for %s should be %s (winner %s), got %+v", over.Result.MyIdentity, wantOutcome, over.Result.Winner, over.Result)
	}
	for seat, id := range over.Result.Identities {
		var pv *GamePlayerView
		for i := range over.Players {
			if strconv.Itoa(over.Players[i].SeatID) == seat {
				pv = &over.Players[i]
			}
		}
		if pv == nil || pv.Identity != id {
			t.Fatalf("identities map disagrees with revealed players: seat %s map=%s player=%+v", seat, id, pv)
		}
	}
	for _, p := range over.Players {
		if p.Identity == "" {
			t.Fatalf("identity should be revealed after game over, seat %d empty", p.SeatID)
		}
	}
}

func TestUnoStyleCards(t *testing.T) {
	newPlayers := func() []*gamePlayer {
		players := make([]*gamePlayer, 2)
		for i := range players {
			players[i] = &gamePlayer{
				Client: &Client{name: string(rune('A' + i))},
				SeatID: i,
				Bits:   []int{1, 1, 1, 1},
				Alive:  true,
			}
		}
		return players
	}

	// 反转卡：按位取反，1 分血变 14 分，满血变 0 出局
	players := newPlayers()
	players[0].Bits = bitsFromValue(1)
	out := applyCard(players, 0, cardReverse, "")
	if bitValue(players[0].Bits) != 14 || !players[0].Alive || out.Flash == nil || out.Flash.Type != "heal" {
		t.Fatalf("unexpected reverse result: bits=%v out=%+v", players[0].Bits, out)
	}
	players = newPlayers()
	applyCard(players, 0, cardReverse, "")
	if players[0].Alive || bitValue(players[0].Bits) != 0 {
		t.Fatalf("full-hp reverse should kill the caster, alive=%v bits=%v", players[0].Alive, players[0].Bits)
	}

	// 跳过卡：贴在下一家身上，重复贴无效
	players = newPlayers()
	out = applyCard(players, 0, cardSkip, "")
	if out.TargetID == nil || *out.TargetID != 1 || !players[1].SkipOnce {
		t.Fatalf("expected skip marker on next player, out=%+v", out)
	}
	out = applyCard(players, 0, cardSkip, "")
	if !strings.Contains(out.Effect, "重复") {
		t.Fatalf("expected duplicate notice, got %s", out.Effect)
	}
	// 快照里能看到 skipOnce，目标预览指向下一家
	if got := previewTargetID(players, 0, cardSkip, ""); got == nil || *got != 1 {
		t.Fatalf("expected skip preview target 1, got %v", got)
	}
	g := &Game{Players: []*gamePlayer{{SeatID: 0, Bits: bitsFromValue(15), Alive: true}, {SeatID: 1, Bits: bitsFromValue(15), Alive: true, SkipOnce: true}}}
	view := g.stateFor(0)
	if !view.Players[1].SkipOnce {
		t.Fatal("expected snapshot to expose skipOnce")
	}

	// 反弹卡：攻击被弹回给攻击者，被攻击者不掉血；反弹只触发一次
	players = newPlayers()
	players[1].Bits = bitsFromValue(3)
	applyCard(players, 1, cardMirror, "")
	if !players[1].Mirror {
		t.Fatal("expected mirror flag after mirror card")
	}
	applyCard(players, 0, cardAttack, "")
	if bitValue(players[1].Bits) != 3 {
		t.Fatalf("mirrored attack should not hurt target, got %d", bitValue(players[1].Bits))
	}
	if bitValue(players[0].Bits) != 14 || players[1].Mirror {
		t.Fatalf("expected attack bounced to caster (14 hp, mirror consumed), got %d / mirror=%v", bitValue(players[0].Bits), players[1].Mirror)
	}
	applyCard(players, 0, cardAttack, "")
	if bitValue(players[1].Bits) == 3 {
		t.Fatal("mirror should only bounce once")
	}

	// 右移被反弹：右移落回攻击者自己头上
	players = newPlayers()
	players[1].Mirror = true
	applyCard(players, 0, cardShr, "")
	if bitValue(players[0].Bits) != 7 || bitValue(players[1].Bits) != 15 {
		t.Fatalf("expected shr to bounce back (7 / 15), got %d / %d", bitValue(players[0].Bits), bitValue(players[1].Bits))
	}

	// 攻击者自己有盾：反弹被盾挡掉
	players = newPlayers()
	players[0].Shield = true
	players[1].Mirror = true
	applyCard(players, 0, cardAttack, "")
	if bitValue(players[0].Bits) != 15 || players[0].Shield || bitValue(players[1].Bits) != 15 {
		t.Fatalf("expected shield to block reflected damage, got %d shield=%v target=%d", bitValue(players[0].Bits), players[0].Shield, bitValue(players[1].Bits))
	}
}

func TestSkipCardSkipsDrawNextRound(t *testing.T) {
	mk := func(seat int, skip bool) *gamePlayer {
		return &gamePlayer{SeatID: seat, Bits: bitsFromValue(15), Alive: true, SkipOnce: skip}
	}
	h := &Hub{}
	room := &Room{}
	g := &Game{Players: []*gamePlayer{mk(0, true), mk(1, false)}}
	h.startRoundLocked(room, g)
	if len(g.Players[0].Hand) != 0 {
		t.Fatalf("skipped player should draw no cards, got %d", len(g.Players[0].Hand))
	}
	if len(g.Players[1].Hand) != gameDrawPerRound {
		t.Fatalf("other player should still draw %d cards, got %d", gameDrawPerRound, len(g.Players[1].Hand))
	}
	if g.Players[0].SkipOnce {
		t.Fatal("skip marker should be consumed after judgement")
	}
	if !strings.Contains(g.RoundNotice, "跳过") {
		t.Fatalf("expected round notice, got %q", g.RoundNotice)
	}
}

func TestCardWeightsCoverAllCards(t *testing.T) {
	total := 0
	for _, key := range cardKeys {
		w, ok := cardWeights[key]
		if !ok || w <= 0 {
			t.Fatalf("card %q missing positive weight", key)
		}
		if _, ok := cardCosts[key]; !ok {
			t.Fatalf("card %q missing cost", key)
		}
		total += w
	}
	if len(cardKeys) != 12 || total == 0 {
		t.Fatalf("expected 12 cards, got %d (total weight %d)", len(cardKeys), total)
	}
	// 抽 2000 次，所有牌都应该出现（权重大于 0）
	seen := map[string]int{}
	for i := 0; i < 2000; i++ {
		seen[randomCard()]++
	}
	for _, key := range cardKeys {
		if seen[key] == 0 {
			t.Fatalf("card %q never drawn in 2000 samples", key)
		}
	}
}
