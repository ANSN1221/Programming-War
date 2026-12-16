package main

import (
	crand "crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"math/rand"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gorilla/websocket"
	"golang.org/x/time/rate"
)

// maxOnlineConnections 是在线连接上限，防止被大量空连接拖垮内存与广播。
const maxOnlineConnections = 200

// allowedOrigins 是额外放行的跨域来源（逗号分隔的完整 origin，如 https://game.example.com）。
// 同源请求（Origin 的 host 与请求 Host 一致）始终放行；没有 Origin 头的非浏览器客户端也放行。
var allowedOrigins = parseAllowedOrigins(os.Getenv("ALLOWED_ORIGINS"))

func parseAllowedOrigins(raw string) []string {
	var list []string
	for _, part := range strings.Split(raw, ",") {
		if item := strings.TrimRight(strings.TrimSpace(part), "/"); item != "" {
			list = append(list, item)
		}
	}
	return list
}

// originAllowed 校验 WebSocket 握手的 Origin，防跨站 WebSocket 劫持（CSWSH）。
func originAllowed(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return false
	}
	if strings.EqualFold(u.Host, r.Host) {
		return true
	}
	for _, allowed := range allowedOrigins {
		if strings.EqualFold(strings.TrimRight(origin, "/"), allowed) {
			return true
		}
	}
	return false
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin:     originAllowed,
}

// 固定房间：全服只有 2/3/4 人各一个房间，不再按需创建无限新房间。
var fixedRoomSizes = []int{2, 3, 4}

func fixedRoomID(size int) string {
	return fmt.Sprintf("room_%d", size)
}

// Hub 管理所有等待/对局中的房间，是唯一的房间状态源。
// 当前阶段只负责按人数匹配房间与聊天广播，后续对局驱动也挂在这里。
type Hub struct {
	mu         sync.Mutex
	rooms      map[string]*Room
	clients    map[*Client]struct{} // 所有在线连接（含未加入房间、仅观察房间概览的客户端）
	tokens     map[string]*Client   // 会话令牌 → 客户端，用于断线重连时找回原身份
	nextPlayer int64
	chatSeq    int64
}

// Room 是一个按人数划分的房间：2/3/4 人房。所有人满之前后来的玩家继续补位。
// 人满后立即进入对局（Started=true），由服务端随机排座、创建 Game 并启动对局循环；
// 已开局的房间不再接收新玩家，避免中途补位。
type Room struct {
	ID      string
	Size    int
	Members map[*Client]struct{}
	History []ChatMessage
	Started bool
	Seats   []*Client // 下标即 seatId；仅开局后有效
	Game    *Game     // 开局后的服务端权威对局状态；房间空时置空
}

func NewHub() *Hub {
	rooms := make(map[string]*Room, len(fixedRoomSizes))
	for _, size := range fixedRoomSizes {
		room := &Room{
			ID:      fixedRoomID(size),
			Size:    size,
			Members: make(map[*Client]struct{}),
		}
		rooms[room.ID] = room
	}
	return &Hub{
		rooms:   rooms,
		clients: make(map[*Client]struct{}),
		tokens:  make(map[string]*Client),
	}
}

func (h *Hub) newClient(conn *websocket.Conn) *Client {
	h.mu.Lock()
	h.nextPlayer++
	seq := h.nextPlayer
	h.mu.Unlock()

	return &Client{
		hub:     h,
		conn:    conn,
		send:    make(chan []byte, 64),
		done:    make(chan struct{}),
		id:      fmt.Sprintf("p_%d", seq),
		name:    defaultPlayerName(),
		avatar:  avatars[int((seq-1)%int64(len(avatars)))],
		seq:     seq,
		token:   newSessionToken(),
		limiter: rate.NewLimiter(rate.Limit(messageRatePerSecond), messageBurst),
	}
}

// newSessionToken 生成 128 位随机会话令牌（hex）。
func newSessionToken() string {
	b := make([]byte, 16)
	if _, err := crand.Read(b); err != nil {
		// crypto/rand 不可用属于极端异常，用序号兜底避免空令牌
		return fmt.Sprintf("fallback-%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

// defaultPlayerName 生成匿名默认昵称：玩家 + 随机五位数字。
func defaultPlayerName() string {
	return fmt.Sprintf("玩家%05d", rand.Intn(100000))
}

func normalizeName(raw string) (string, error) {
	name := strings.TrimSpace(raw)
	if name == "" {
		return "", errors.New("昵称不能为空")
	}
	if utf8.RuneCountInString(name) > nameMaxLength {
		return "", fmt.Errorf("昵称过长（最多 %d 字）", nameMaxLength)
	}
	return name, nil
}

// join 把连接放进对应人数的固定房间；房间满员或已开局时拒绝进入。
// 加入后若人数凑满则立即开局：服务端随机排座并向所有成员下发 game_start。
func (h *Hub) join(c *Client, roomSize int, rawName string) error {
	if roomSize != 2 && roomSize != 3 && roomSize != 4 {
		return errors.New("房间人数只能选择 2、3 或 4")
	}
	providedName := ""
	if strings.TrimSpace(rawName) != "" {
		name, err := normalizeName(rawName)
		if err != nil {
			return err
		}
		providedName = name
	}

	type delivery struct {
		client  *Client
		payload []byte
	}

	h.mu.Lock()
	if providedName != "" {
		c.name = providedName
	}
	// 固定房间：每个人数只有一个房间，满员/开局后拒绝新玩家进入
	room := h.rooms[fixedRoomID(roomSize)]
	if room == nil {
		h.mu.Unlock()
		return errors.New("房间不存在")
	}
	if room.Started || len(room.Members) >= room.Size {
		h.mu.Unlock()
		return errors.New("房间人数已满")
	}

	room.Members[c] = struct{}{}
	c.room = room

	members := room.memberViewsLocked()
	history := append([]ChatMessage(nil), room.History...)
	full := len(room.Members) >= room.Size
	joined := Outbound{
		Type:     OutJoined,
		PlayerID: c.id,
		Name:     c.name,
		RoomID:   room.ID,
		RoomSize: room.Size,
		Members:  members,
		Full:     full,
		History:  history,
	}
	roomNotice := Outbound{
		Type:     OutRoom,
		RoomID:   room.ID,
		RoomSize: room.Size,
		Members:  members,
		Full:     full,
	}
	others := room.clientsLocked(c)

	// 按顺序先发 joined / room，再在满员时给所有成员各发一份带自己座位号的 game_start
	deliveries := make([]delivery, 0, len(room.Members)+1)
	deliveries = append(deliveries, delivery{client: c, payload: encodeOutbound(joined)})
	noticePayload := encodeOutbound(roomNotice)
	for _, member := range others {
		deliveries = append(deliveries, delivery{client: member, payload: noticePayload})
	}

	var startedGame *Game
	if full && !room.Started {
		room.startLocked()
		startedGame = room.Game
		players := room.playerViewsLocked()
		for seatID, member := range room.Seats {
			if member == nil {
				continue
			}
			seat := seatID
			msg := Outbound{
				Type:     OutGameStart,
				RoomID:   room.ID,
				RoomSize: room.Size,
				Started:  true,
				Players:  players,
				MySeatID: &seat,
			}
			deliveries = append(deliveries, delivery{client: member, payload: encodeOutbound(msg)})
		}
	}
	h.mu.Unlock()

	for _, d := range deliveries {
		d.client.trySend(d.payload)
	}
	h.broadcastRooms()
	// 保证 game_start 排在下发队列前面，再启动对局循环开始发牌
	if startedGame != nil {
		go h.runGame(room, startedGame)
	}
	return nil
}

// startLocked 为房间随机排座（0..Size-1）并创建对局状态，调用方需持有 Hub.mu。
func (r *Room) startLocked() {
	members := r.sortedMembersLocked()
	rand.Shuffle(len(members), func(i, j int) {
		members[i], members[j] = members[j], members[i]
	})
	r.Seats = members
	r.Started = true
	r.Game = newGame(r)
}

// playerViewsLocked 返回按 seatId 升序排列的玩家视图，跳过已离桌的空位。
func (r *Room) playerViewsLocked() []PlayerView {
	views := make([]PlayerView, 0, len(r.Seats))
	for seatID, member := range r.Seats {
		if member == nil {
			continue
		}
		views = append(views, PlayerView{
			PlayerID: member.id,
			SeatID:   seatID,
			Name:     member.name,
			Avatar:   member.avatar,
		})
	}
	return views
}

// rename 修改自己的昵称；若已在房间内，把最新成员列表广播给同房间所有人（含自己）。
func (h *Hub) rename(c *Client, rawName string) error {
	name, err := normalizeName(rawName)
	if err != nil {
		return err
	}

	h.mu.Lock()
	c.name = name
	room := c.room
	if room == nil {
		h.mu.Unlock()
		return nil
	}
	notice := Outbound{
		Type:     OutRoom,
		RoomID:   room.ID,
		RoomSize: room.Size,
		Members:  room.memberViewsLocked(),
		Full:     len(room.Members) >= room.Size,
		Started:  room.Started,
	}
	targets := room.clientsLocked(nil)
	if room.Started && room.Game != nil {
		// 对局中改名：把最新名字同步到对局快照（座位名牌随之更新）
		h.broadcastGameLocked(room, room.Game)
	}
	h.mu.Unlock()

	payload := encodeOutbound(notice)
	for _, member := range targets {
		member.trySend(payload)
	}
	h.broadcastRooms()
	return nil
}

// leave 让连接离开当前房间；房间空了就重置为等待状态，否则把最新成员列表广播给留下的人。
// 对局中离开视为阵亡：标记 Left 并唤醒对局循环（人数不足 2 时直接判定胜负）。
func (h *Hub) leave(c *Client) {
	h.mu.Lock()
	room := c.room
	if room == nil {
		h.mu.Unlock()
		return
	}
	delete(room.Members, c)
	c.room = nil
	if room.Started {
		for i, member := range room.Seats {
			if member == c {
				room.Seats[i] = nil
				break
			}
		}
	}
	if g := room.Game; g != nil {
		if p := g.playerFor(c); p != nil && !p.Left {
			p.Left = true
			p.Alive = false
			p.Hand = nil
			p.PlayArea = nil
			p.Ready = false
			p.Flash = ""
		}
		if len(room.Members) == 0 {
			g.Closed = true
			room.Game = nil
		}
		g.signal()
	}

	if len(room.Members) == 0 {
		// 固定房间：空了只重置等待状态，房间本身保留在 Hub 里
		room.resetLocked()
		h.mu.Unlock()
		h.broadcastRooms()
		return
	}

	notice := Outbound{
		Type:     OutRoom,
		RoomID:   room.ID,
		RoomSize: room.Size,
		Members:  room.memberViewsLocked(),
		Full:     len(room.Members) >= room.Size,
		Started:  room.Started,
	}
	targets := room.clientsLocked(nil)
	h.mu.Unlock()

	payload := encodeOutbound(notice)
	for _, member := range targets {
		member.trySend(payload)
	}
	h.broadcastRooms()
}

// resetLocked 把空房间恢复成初始等待状态：清空历史、座位与对局引用。
// 调用方需持有 Hub.mu。
func (r *Room) resetLocked() {
	r.History = nil
	r.Started = false
	r.Seats = nil
	r.Game = nil
}

// roomViewsLocked 返回固定房间（2/3/4 人）的公开概览，顺序固定。
// 调用方需持有 Hub.mu。
func (h *Hub) roomViewsLocked() []RoomView {
	views := make([]RoomView, 0, len(fixedRoomSizes))
	for _, size := range fixedRoomSizes {
		room := h.rooms[fixedRoomID(size)]
		if room == nil {
			continue
		}
		views = append(views, room.viewLocked())
	}
	return views
}

// viewLocked 生成房间概览：已满或已开局都视为不可进入，等待阶段附带等待中的玩家名单。
func (r *Room) viewLocked() RoomView {
	full := r.Started || len(r.Members) >= r.Size
	view := RoomView{
		ID:      r.ID,
		Size:    r.Size,
		Full:    full,
		Started: r.Started,
	}
	if !r.Started {
		view.Members = r.memberViewsLocked()
	}
	return view
}

// broadcastRooms 把最新房间概览广播给所有在线连接（含只在主菜单观察的客户端）。
func (h *Hub) broadcastRooms() {
	h.mu.Lock()
	payload := encodeOutbound(Outbound{Type: OutRooms, Rooms: h.roomViewsLocked()})
	targets := make([]*Client, 0, len(h.clients))
	for client := range h.clients {
		targets = append(targets, client)
	}
	h.mu.Unlock()

	for _, client := range targets {
		client.trySend(payload)
	}
}

// registerClient 记录在线连接；调用方随后应发送 welcome 与房间概览。
func (h *Hub) registerClient(c *Client) {
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.tokens[c.token] = c
	h.mu.Unlock()
}

// unregisterClient 在连接断开时移除记录（房间离开由 leave 处理）。
func (h *Hub) unregisterClient(c *Client) {
	h.mu.Lock()
	delete(h.clients, c)
	h.mu.Unlock()
}

// chat 校验并追加一条消息，再广播给同房间所有成员（含发送者自己，作为消息已送达的确认）。
func (h *Hub) chat(c *Client, rawText string) error {
	text := strings.TrimSpace(rawText)
	if text == "" {
		return errors.New("消息不能为空")
	}
	if utf8.RuneCountInString(text) > chatMaxLength {
		return fmt.Errorf("消息过长（最多 %d 字）", chatMaxLength)
	}

	h.mu.Lock()
	room := c.room
	if room == nil {
		h.mu.Unlock()
		return errors.New("请先加入房间再发言")
	}
	h.chatSeq++
	message := ChatMessage{
		ID:       h.chatSeq,
		PlayerID: c.id,
		Name:     c.name,
		Avatar:   c.avatar,
		Text:     text,
		Time:     time.Now().UnixMilli(),
	}
	room.History = append(room.History, message)
	if len(room.History) > chatMaxHistory {
		// 复制一份再切片，避免底层数组一直引用被淘汰的旧消息
		room.History = append([]ChatMessage(nil), room.History[len(room.History)-chatMaxHistory:]...)
	}
	targets := room.clientsLocked(nil)
	h.mu.Unlock()

	payload := encodeOutbound(Outbound{Type: OutChat, Message: &message})
	for _, member := range targets {
		member.trySend(payload)
	}
	return nil
}

func (r *Room) memberViewsLocked() []MemberView {
	members := r.sortedMembersLocked()
	views := make([]MemberView, 0, len(members))
	for _, member := range members {
		views = append(views, MemberView{
			ID:     member.id,
			Name:   member.name,
			Avatar: member.avatar,
		})
	}
	return views
}

func (r *Room) clientsLocked(exclude *Client) []*Client {
	members := r.sortedMembersLocked()
	clients := make([]*Client, 0, len(members))
	for _, member := range members {
		if member == exclude {
			continue
		}
		clients = append(clients, member)
	}
	return clients
}

func (r *Room) sortedMembersLocked() []*Client {
	members := make([]*Client, 0, len(r.Members))
	for member := range r.Members {
		members = append(members, member)
	}
	sort.Slice(members, func(i, j int) bool {
		return members[i].seq < members[j].seq
	})
	return members
}
