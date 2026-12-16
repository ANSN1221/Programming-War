package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestOriginAllowed(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "http://game.local/ws", nil)
	if !originAllowed(req) {
		t.Fatal("requests without Origin (CLI/tests) should be allowed")
	}
	req.Header.Set("Origin", "http://game.local")
	if !originAllowed(req) {
		t.Fatal("same-host origin should be allowed")
	}
	req.Header.Set("Origin", "https://evil.example")
	if originAllowed(req) {
		t.Fatal("cross-site origin should be rejected")
	}

	old := allowedOrigins
	allowedOrigins = parseAllowedOrigins("https://play.example.com/")
	defer func() { allowedOrigins = old }()
	req.Header.Set("Origin", "https://play.example.com")
	if !originAllowed(req) {
		t.Fatal("configured origin should be allowed")
	}
}

func dialWithToken(t *testing.T, server *httptest.Server, token string) *websocket.Conn {
	t.Helper()
	u := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws?token=" + token
	conn, _, err := websocket.DefaultDialer.Dial(u, nil)
	if err != nil {
		t.Fatalf("dial with token failed: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}

func TestDisconnectDuringGameKeepsSeatForResume(t *testing.T) {
	t.Cleanup(setDisconnectGrace(2 * time.Second))

	hub := NewHub()
	server := httptest.NewServer(http.HandlerFunc(hub.serveWS))
	t.Cleanup(server.Close)

	alice := dialTestClient(t, server)
	bob := dialTestClient(t, server)
	aliceWelcome := readUntil(t, alice, OutWelcome)
	if aliceWelcome.Token == "" {
		t.Fatal("welcome should carry a session token")
	}
	readUntil(t, bob, OutWelcome)

	sendTestMsg(t, alice, Inbound{Type: InJoin, RoomSize: 2, Name: "阿甲"})
	readUntil(t, alice, OutJoined)
	sendTestMsg(t, bob, Inbound{Type: InJoin, RoomSize: 2, Name: "阿乙"})
	readUntil(t, bob, OutJoined)
	aliceStart := readUntil(t, alice, OutGameStart)
	readUntil(t, bob, OutGameStart)
	readGameStateUntil(t, alice, isPlanRound(1))
	readGameStateUntil(t, bob, isPlanRound(1))

	// 阿甲突然断线（不发送 leave）
	_ = alice.Close()

	// 宽限期内带 token 重连：拿回原身份、原座位与对局快照
	alice2 := dialWithToken(t, server, aliceWelcome.Token)
	welcome2 := readUntil(t, alice2, OutWelcome)
	if !welcome2.Resumed || welcome2.PlayerID != aliceWelcome.PlayerID {
		t.Fatalf("expected resumed welcome with same player id, got %+v", welcome2)
	}
	readUntil(t, alice2, OutJoined)
	start2 := readUntil(t, alice2, OutGameStart)
	if start2.MySeatID == nil || *start2.MySeatID != *aliceStart.MySeatID {
		t.Fatalf("expected same seat after resume: got %v want %d", start2.MySeatID, *aliceStart.MySeatID)
	}
	state2 := readGameStateUntil(t, alice2, isPlanRound(1))
	if want := drawsForRole(state2.Players[state2.MySeatID].Role); len(state2.MyHand) != want {
		t.Fatalf("expected %d cards preserved after resume (role %s), got %+v", want, state2.Players[state2.MySeatID].Role, state2.MyHand)
	}

	// 重连后仍可正常操作：插一张牌，对方能看到
	sendTestMsg(t, alice2, Inbound{Type: InInsertCard, HandIndex: 0})
	aliceSeat := *aliceStart.MySeatID
	readGameStateUntil(t, bob, func(s *GameStateView) bool {
		return s.Phase == phasePlan && len(s.Players[aliceSeat].PlayArea) == 1
	})
}

func TestDisconnectGraceExpiresThenPlayerLeaves(t *testing.T) {
	t.Cleanup(setDisconnectGrace(150 * time.Millisecond))

	alice, bob, _, bobStart := startTwoPlayerGame(t)
	readGameStateUntil(t, alice, isPlanRound(1))
	readGameStateUntil(t, bob, isPlanRound(1))

	_ = alice.Close()
	over := readGameStateUntil(t, bob, func(s *GameStateView) bool { return s.Phase == phaseOver })
	if over.Result == nil || over.Result.Outcome != "win" {
		t.Fatalf("expected bob to win after grace expiry, got %+v", over.Result)
	}
	if !over.Players[*bobStart.MySeatID].Alive {
		t.Fatalf("expected bob to be the remaining alive player, got %+v", over.Players)
	}
}
