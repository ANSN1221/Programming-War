package main

import (
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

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
	if len(aState.MyHand) != gameDrawPerRound || len(bState.MyHand) != gameDrawPerRound {
		t.Fatalf("expected %d cards each, got %d and %d", gameDrawPerRound, len(aState.MyHand), len(bState.MyHand))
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
		if !p.Alive || p.HandCount != gameDrawPerRound || len(p.PlayArea) != 0 || p.Ready {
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
	aInserted := readGameStateUntil(t, alice, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 1 && len(s.MyHand) == gameDrawPerRound-1
	})
	uid := aInserted.Players[aliceSeat].PlayArea[0].UID
	bSeen := readGameStateUntil(t, bob, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 1 && s.Players[aliceSeat].HandCount == gameDrawPerRound-1
	})
	if len(bSeen.MyHand) != gameDrawPerRound || bSeen.MySeatID != bobSeat {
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
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 0 && len(s.MyHand) == gameDrawPerRound
	})
	readGameStateUntil(t, bob, func(s *GameStateView) bool {
		return s.Round == 1 && len(s.Players[aliceSeat].PlayArea) == 0 && s.Players[aliceSeat].HandCount == gameDrawPerRound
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
			if len(s.MyHand) != gameDrawPerRound+2 {
				t.Fatalf("expected 5 cards in round 2 (2 kept + 3 drawn), got %d", len(s.MyHand))
			}
			for _, p := range s.Players {
				if !p.Alive {
					continue
				}
				if p.HandCount != gameDrawPerRound+2 || len(p.PlayArea) != 0 || p.Ready {
					t.Fatalf("unexpected round 2 player state: %+v", p)
				}
			}
			break
		}
	}

	bState := readGameStateUntil(t, bob, isPlanRound(2))
	if len(bState.MyHand) != gameDrawPerRound+2 {
		t.Fatalf("bob expected 5 cards in round 2, got %d", len(bState.MyHand))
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
	out := applyCard(players, 0, cardReset)
	if players[0].Bits[0] != 1 || bitsToString(players[0].Bits) != "1011" {
		t.Fatalf("unexpected reset result: %+v", players[0].Bits)
	}
	if out.Flash == nil || out.Flash.Type != "heal" {
		t.Fatalf("expected heal flash, got %+v", out.Flash)
	}

	// 攻击卡：打到下一家最小的 1 位（bits[0] 是最低位，对应显示的最右一位）
	players = newPlayers()
	players[1].Bits = []int{0, 1, 1, 1}
	out = applyCard(players, 0, cardAttack)
	if out.TargetID == nil || *out.TargetID != 1 || bitsToString(players[1].Bits) != "1100" {
		t.Fatalf("unexpected attack result: target=%v bits=%+v", out.TargetID, players[1].Bits)
	}

	// 逆袭卡：打到上一家（0 号的上一家是 2 号）
	players = newPlayers()
	out = applyCard(players, 0, cardPrevAttack)
	if out.TargetID == nil || *out.TargetID != 2 || bitsToString(players[2].Bits) != "1110" {
		t.Fatalf("unexpected prevAttack result: target=%v bits=%+v", out.TargetID, players[2].Bits)
	}

	// 归零即淘汰；之后的攻击跳过阵亡座位
	players = newPlayers()
	players[1].Bits = []int{0, 0, 0, 1}
	applyCard(players, 0, cardAttack)
	if players[1].Alive {
		t.Fatal("expected seat 1 to be eliminated after last bit cleared")
	}
	out = applyCard(players, 0, cardAttack)
	if out.TargetID == nil || *out.TargetID != 2 {
		t.Fatalf("expected attack to skip dead seat and hit seat 2, got %v", out.TargetID)
	}
}
