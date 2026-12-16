package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	hub := NewHub()
	server := httptest.NewServer(http.HandlerFunc(hub.serveWS))
	t.Cleanup(server.Close)
	return server
}

func dialTestClient(t *testing.T, server *httptest.Server) *websocket.Conn {
	t.Helper()
	url := "ws" + strings.TrimPrefix(server.URL, "http")
	conn, _, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatalf("dial failed: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}

func sendTestMsg(t *testing.T, conn *websocket.Conn, msg Inbound) {
	t.Helper()
	data, err := json.Marshal(msg)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	if err := conn.WriteMessage(websocket.TextMessage, data); err != nil {
		t.Fatalf("write failed: %v", err)
	}
}

func readTestMsg(t *testing.T, conn *websocket.Conn) Outbound {
	t.Helper()
	// 10 秒：CI 上 -race 单核跑完整套测试时广播可能变慢，3 秒容易误报读超时
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	_, data, err := conn.ReadMessage()
	if err != nil {
		t.Fatalf("read failed: %v", err)
	}
	var msg Outbound
	if err := json.Unmarshal(data, &msg); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	return msg
}

func readUntil(t *testing.T, conn *websocket.Conn, msgType string) Outbound {
	t.Helper()
	for {
		msg := readTestMsg(t, conn)
		if msg.Type == msgType {
			return msg
		}
	}
}

func TestChatBroadcastBetweenTwoPlayers(t *testing.T) {
	server := newTestServer(t)
	alice := dialTestClient(t, server)
	bob := dialTestClient(t, server)

	aliceWelcome := readUntil(t, alice, OutWelcome)
	bobWelcome := readUntil(t, bob, OutWelcome)

	sendTestMsg(t, alice, Inbound{Type: InJoin, RoomSize: 3})
	aliceJoined := readUntil(t, alice, OutJoined)
	if aliceJoined.RoomSize != 3 || len(aliceJoined.Members) != 1 {
		t.Fatalf("unexpected alice joined: %+v", aliceJoined)
	}

	sendTestMsg(t, bob, Inbound{Type: InJoin, RoomSize: 3})
	bobJoined := readUntil(t, bob, OutJoined)
	if bobJoined.RoomID != aliceJoined.RoomID {
		t.Fatalf("expected same room, got %s and %s", aliceJoined.RoomID, bobJoined.RoomID)
	}
	if len(bobJoined.Members) != 2 {
		t.Fatalf("expected 2 members, got %d", len(bobJoined.Members))
	}
	// 先加入的 Alice 会收到成员变化通知
	roomUpdate := readUntil(t, alice, OutRoom)
	if len(roomUpdate.Members) != 2 {
		t.Fatalf("expected room notice with 2 members, got %d", len(roomUpdate.Members))
	}

	sendTestMsg(t, alice, Inbound{Type: InChat, Text: "  你好，鲍勃  "})
	aliceChat := readUntil(t, alice, OutChat)
	bobChat := readUntil(t, bob, OutChat)
	if aliceChat.Message == nil || bobChat.Message == nil {
		t.Fatal("expected chat messages")
	}
	if aliceChat.Message.Text != "你好，鲍勃" {
		t.Fatalf("expected trimmed text, got %q", aliceChat.Message.Text)
	}
	if aliceChat.Message.ID != bobChat.Message.ID {
		t.Fatalf("expected same chat id on both clients")
	}
	if aliceChat.Message.PlayerID != aliceWelcome.PlayerID {
		t.Fatalf("expected alice player id, got %q", aliceChat.Message.PlayerID)
	}
	if bobChat.Message.PlayerID == bobWelcome.PlayerID {
		t.Fatalf("expected remote player id on bob's copy")
	}

	// 后加入的玩家应能收到历史消息
	carol := dialTestClient(t, server)
	readUntil(t, carol, OutWelcome)
	sendTestMsg(t, carol, Inbound{Type: InJoin, RoomSize: 3})
	carolJoined := readUntil(t, carol, OutJoined)
	if len(carolJoined.History) != 1 || carolJoined.History[0].Text != "你好，鲍勃" {
		t.Fatalf("expected chat history for late joiner, got %+v", carolJoined.History)
	}
}

// readRoomsUntil 读取房间概览，直到满足条件（连接/加入/离开都会触发多次广播）。
func readRoomsUntil(t *testing.T, conn *websocket.Conn, pred func([]RoomView) bool) []RoomView {
	t.Helper()
	for {
		msg := readTestMsg(t, conn)
		if msg.Type == OutRooms && pred(msg.Rooms) {
			return msg.Rooms
		}
	}
}

func findRoomBySize(rooms []RoomView, size int) *RoomView {
	for i := range rooms {
		if rooms[i].Size == size {
			return &rooms[i]
		}
	}
	return nil
}

func TestFixedRoomsRejectWhenFull(t *testing.T) {
	server := newTestServer(t)
	a := dialTestClient(t, server)
	b := dialTestClient(t, server)
	c := dialTestClient(t, server)
	for _, conn := range []*websocket.Conn{a, b, c} {
		readUntil(t, conn, OutWelcome)
	}

	sendTestMsg(t, a, Inbound{Type: InJoin, RoomSize: 2})
	joinedA := readUntil(t, a, OutJoined)
	if joinedA.RoomID != "room_2" {
		t.Fatalf("expected fixed room_2, got %q", joinedA.RoomID)
	}
	sendTestMsg(t, b, Inbound{Type: InJoin, RoomSize: 2})
	joinedB := readUntil(t, b, OutJoined)
	if joinedB.RoomID != joinedA.RoomID {
		t.Fatalf("expected same fixed room, got %s and %s", joinedA.RoomID, joinedB.RoomID)
	}
	readUntil(t, a, OutRoom)

	// 2 人房已满：第三人无法进入，应得到「房间人数已满」错误
	sendTestMsg(t, c, Inbound{Type: InJoin, RoomSize: 2})
	if msg := readUntil(t, c, OutError); !strings.Contains(msg.Error, "房间人数已满") {
		t.Fatalf("expected room full error, got %q", msg.Error)
	}

	// 3 人房仍可正常加入，且固定为 room_3
	sendTestMsg(t, c, Inbound{Type: InJoin, RoomSize: 3})
	joinedC := readUntil(t, c, OutJoined)
	if joinedC.RoomID != "room_3" || joinedC.RoomSize != 3 {
		t.Fatalf("expected fixed room_3, got %+v", joinedC)
	}
	_ = joinedA
}

func TestRoomsOverviewShowsWaitingPlayersToEveryone(t *testing.T) {
	server := newTestServer(t)
	observer := dialTestClient(t, server)
	readUntil(t, observer, OutWelcome)

	initial := readRoomsUntil(t, observer, func(rooms []RoomView) bool { return len(rooms) == 3 })
	for _, size := range []int{2, 3, 4} {
		room := findRoomBySize(initial, size)
		if room == nil || room.ID != fixedRoomID(size) || room.Full || len(room.Members) != 0 {
			t.Fatalf("unexpected initial room %d: %+v", size, room)
		}
	}

	// 阿甲进入 2 人房等待：未加入任何房间的观察者也能看到他的名字
	alice := dialTestClient(t, server)
	readUntil(t, alice, OutWelcome)
	sendTestMsg(t, alice, Inbound{Type: InJoin, RoomSize: 2, Name: "阿甲"})
	readUntil(t, alice, OutJoined)
	rooms := readRoomsUntil(t, observer, func(rooms []RoomView) bool {
		room := findRoomBySize(rooms, 2)
		return room != nil && len(room.Members) == 1 && room.Members[0].Name == "阿甲"
	})
	if room := findRoomBySize(rooms, 3); room == nil || len(room.Members) != 0 {
		t.Fatalf("3-player room should stay empty, got %+v", room)
	}

	// 阿乙进入同一个 2 人房等待，房满后自动开局；所有人都能看到该房已满
	bob := dialTestClient(t, server)
	readUntil(t, bob, OutWelcome)
	sendTestMsg(t, bob, Inbound{Type: InJoin, RoomSize: 2, Name: "阿乙"})
	readUntil(t, bob, OutJoined)
	readRoomsUntil(t, observer, func(rooms []RoomView) bool {
		room := findRoomBySize(rooms, 2)
		return room != nil && room.Full && room.Started
	})

	carol := dialTestClient(t, server)
	readUntil(t, carol, OutWelcome)
	sendTestMsg(t, carol, Inbound{Type: InJoin, RoomSize: 2, Name: "阿丙"})
	if msg := readUntil(t, carol, OutError); !strings.Contains(msg.Error, "房间人数已满") {
		t.Fatalf("expected room full error for 2-player room, got %q", msg.Error)
	}
	readRoomsUntil(t, observer, func(rooms []RoomView) bool {
		room := findRoomBySize(rooms, 2)
		return room != nil && room.Full && room.Started
	})

	// 所有人离开后固定房间重置为等待状态，可以再次进入
	sendTestMsg(t, alice, Inbound{Type: InLeave})
	sendTestMsg(t, bob, Inbound{Type: InLeave})
	readRoomsUntil(t, observer, func(rooms []RoomView) bool {
		room := findRoomBySize(rooms, 2)
		return room != nil && !room.Full && !room.Started && len(room.Members) == 0
	})
	dave := dialTestClient(t, server)
	readUntil(t, dave, OutWelcome)
	sendTestMsg(t, dave, Inbound{Type: InJoin, RoomSize: 2, Name: "阿丁"})
	if joined := readUntil(t, dave, OutJoined); joined.RoomID != "room_2" {
		t.Fatalf("expected fixed room_2 to be reusable, got %+v", joined)
	}
}

func TestJoinAndChatValidation(t *testing.T) {
	server := newTestServer(t)
	conn := dialTestClient(t, server)
	readUntil(t, conn, OutWelcome)

	sendTestMsg(t, conn, Inbound{Type: InChat, Text: "还没进房"})
	if msg := readUntil(t, conn, OutError); msg.Error == "" {
		t.Fatal("expected error when chatting before join")
	}

	sendTestMsg(t, conn, Inbound{Type: InJoin, RoomSize: 5})
	if msg := readUntil(t, conn, OutError); msg.Error == "" {
		t.Fatal("expected error for invalid room size")
	}

	sendTestMsg(t, conn, Inbound{Type: InJoin, RoomSize: 4})
	readUntil(t, conn, OutJoined)

	sendTestMsg(t, conn, Inbound{Type: InChat, Text: "   "})
	if msg := readUntil(t, conn, OutError); msg.Error == "" {
		t.Fatal("expected error for blank chat")
	}

	sendTestMsg(t, conn, Inbound{Type: InChat, Text: strings.Repeat("长", chatMaxLength+1)})
	if msg := readUntil(t, conn, OutError); msg.Error == "" {
		t.Fatal("expected error for overlong chat")
	}
}

func TestFullRoomStartsGameWithSeatsAndNames(t *testing.T) {
	server := newTestServer(t)
	alice := dialTestClient(t, server)
	bob := dialTestClient(t, server)
	readUntil(t, alice, OutWelcome)
	readUntil(t, bob, OutWelcome)

	sendTestMsg(t, alice, Inbound{Type: InJoin, RoomSize: 2, Name: "阿甲"})
	aliceJoined := readUntil(t, alice, OutJoined)

	sendTestMsg(t, bob, Inbound{Type: InJoin, RoomSize: 2, Name: "阿乙"})
	bobJoined := readUntil(t, bob, OutJoined)
	if bobJoined.RoomID != aliceJoined.RoomID {
		t.Fatalf("expected same room, got %s and %s", aliceJoined.RoomID, bobJoined.RoomID)
	}

	aliceStart := readUntil(t, alice, OutGameStart)
	bobStart := readUntil(t, bob, OutGameStart)

	if aliceStart.RoomSize != 2 || bobStart.RoomSize != 2 {
		t.Fatalf("expected 2-player game, got %d and %d", aliceStart.RoomSize, bobStart.RoomSize)
	}
	if len(aliceStart.Players) != 2 || len(bobStart.Players) != 2 {
		t.Fatalf("expected 2 players in game_start, got %d and %d", len(aliceStart.Players), len(bobStart.Players))
	}
	if aliceStart.MySeatID == nil || bobStart.MySeatID == nil {
		t.Fatal("expected mySeatId in game_start")
	}
	if *aliceStart.MySeatID == *bobStart.MySeatID {
		t.Fatalf("expected distinct seat ids, both got %d", *aliceStart.MySeatID)
	}

	seatSeen := map[int]string{}
	nameSeen := map[string]bool{}
	for _, p := range aliceStart.Players {
		if _, dup := seatSeen[p.SeatID]; dup {
			t.Fatalf("duplicate seat id %d", p.SeatID)
		}
		seatSeen[p.SeatID] = p.Name
		nameSeen[p.Name] = true
	}
	if len(seatSeen) != 2 || !nameSeen["阿甲"] || !nameSeen["阿乙"] {
		t.Fatalf("unexpected players in game_start: %+v", aliceStart.Players)
	}
	for _, p := range aliceStart.Players {
		if p.PlayerID == aliceJoined.PlayerID && (aliceStart.MySeatID == nil || p.SeatID != *aliceStart.MySeatID) {
			t.Fatalf("alice mySeatId %v does not match her PlayerView %+v", aliceStart.MySeatID, p)
		}
		if p.PlayerID == bobJoined.PlayerID && (bobStart.MySeatID == nil || p.SeatID != *bobStart.MySeatID) {
			t.Fatalf("bob mySeatId %v does not match his PlayerView %+v", bobStart.MySeatID, p)
		}
	}

	// 开局后聊天仍然可用
	sendTestMsg(t, alice, Inbound{Type: InChat, Text: "开局啦"})
	aliceChat := readUntil(t, alice, OutChat)
	bobChat := readUntil(t, bob, OutChat)
	if aliceChat.Message == nil || bobChat.Message == nil || aliceChat.Message.Text != "开局啦" {
		t.Fatalf("expected chat broadcast after game start, got %+v / %+v", aliceChat, bobChat)
	}
}

func TestRenameUpdatesMembersAndChatName(t *testing.T) {
	server := newTestServer(t)
	alice := dialTestClient(t, server)
	bob := dialTestClient(t, server)
	aliceWelcome := readUntil(t, alice, OutWelcome)
	readUntil(t, bob, OutWelcome)

	sendTestMsg(t, alice, Inbound{Type: InJoin, RoomSize: 3, Name: "甲"})
	readUntil(t, alice, OutJoined)
	sendTestMsg(t, bob, Inbound{Type: InJoin, RoomSize: 3, Name: "乙"})
	readUntil(t, bob, OutJoined)
	readUntil(t, alice, OutRoom)

	sendTestMsg(t, alice, Inbound{Type: InRename, Name: "  新昵称  "})
	aliceRoom := readUntil(t, alice, OutRoom)
	bobRoom := readUntil(t, bob, OutRoom)
	for _, notice := range []Outbound{aliceRoom, bobRoom} {
		found := false
		for _, m := range notice.Members {
			if m.ID == aliceWelcome.PlayerID {
				found = m.Name == "新昵称"
			}
		}
		if !found {
			t.Fatalf("expected renamed member in room notice, got %+v", notice.Members)
		}
	}

	sendTestMsg(t, alice, Inbound{Type: InChat, Text: "我的新名字"})
	chat := readUntil(t, bob, OutChat)
	if chat.Message == nil || chat.Message.Name != "新昵称" {
		t.Fatalf("expected chat message to use new name, got %+v", chat.Message)
	}

	sendTestMsg(t, bob, Inbound{Type: InRename, Name: "   "})
	if msg := readUntil(t, bob, OutError); msg.Error == "" {
		t.Fatal("expected error for blank name")
	}
	sendTestMsg(t, bob, Inbound{Type: InRename, Name: strings.Repeat("名", nameMaxLength+1)})
	if msg := readUntil(t, bob, OutError); msg.Error == "" {
		t.Fatal("expected error for overlong name")
	}
}
