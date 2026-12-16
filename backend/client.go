package main

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"golang.org/x/time/rate"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = 25 * time.Second
	maxMessageSize = 4 << 10 // 单条消息上限 4KB，聊天内容上限另由 chatMaxLength 校验

	// 单连接消息限流：每秒最多 15 条，允许 30 条突发（正常玩家一次插 5 张牌 + 聊天远用不到）
	messageRatePerSecond = 15
	messageBurst         = 30

	// 对局进行中掉线后的宽限期：期间保留座位与手牌，带 token 重连即可恢复
	disconnectGrace = 20 * time.Second
)

// disconnectGraceNanos 保存当前的掉线宽限期（纳秒，原子读写），测试里可调小。
var disconnectGraceNanos atomic.Int64

func init() { disconnectGraceNanos.Store(int64(disconnectGrace)) }

func disconnectGracePeriod() time.Duration { return time.Duration(disconnectGraceNanos.Load()) }

// setDisconnectGrace 调整掉线宽限期并返回恢复函数（仅供测试）。
func setDisconnectGrace(d time.Duration) func() {
	old := disconnectGraceNanos.Swap(int64(d))
	return func() { disconnectGraceNanos.Store(old) }
}

// 匿名玩家的头像池，按连接顺序轮换，方便在聊天栏区分不同玩家。
var avatars = []string{"😎", "🐱", "🦊", "🐼", "👾", "🐸", "🦉", "🐙"}

// Client 表示一条 WebSocket 连接。
// 生命周期：writePump 独占写连接，readPump 独占读连接；room 字段只在持有 Hub.mu 时读写。
type Client struct {
	hub       *Hub
	conn      *websocket.Conn
	send      chan []byte
	done      chan struct{}
	closeOnce sync.Once

	id      string
	name    string
	avatar  string
	seq     int64  // 连接序号，用于稳定排序房间成员
	token   string // 会话令牌：断线重连时凭它找回原身份（放在 ws 地址的 ?token= 里）
	limiter *rate.Limiter

	room *Room

	// 以下字段只在持有 Hub.mu 时读写
	superseded   bool // 已被新连接接管（重连成功），旧连接收尾时不再做离开处理
	disconnected bool // 对局中掉线、处于重连宽限期
	graceTimer   *time.Timer
}

func (c *Client) readPump() {
	defer c.hub.handleDisconnect(c)

	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		if !c.limiter.Allow() {
			// 发送过快：直接断开，交给重连逻辑（不刷错误包，避免反向放大）
			return
		}
		var in Inbound
		if err := json.Unmarshal(data, &in); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: "消息格式错误"}))
			continue
		}
		c.handle(in)
	}
}

func (c *Client) handle(in Inbound) {
	switch in.Type {
	case InJoin:
		// 重复 join 视作切换房间：先离开旧房间，再加入新房间
		c.hub.leave(c)
		if err := c.hub.join(c, in.RoomSize, in.Name); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: err.Error()}))
		}
	case InRename:
		if err := c.hub.rename(c, in.Name); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: err.Error()}))
		}
	case InChat:
		if err := c.hub.chat(c, in.Text); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: err.Error()}))
		}
	case InLeave:
		c.hub.leave(c)
	case InInsertCard:
		if err := c.hub.insertCard(c, in.HandIndex); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: err.Error()}))
		}
	case InRecallCard:
		if err := c.hub.recallCard(c, in.UID); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: err.Error()}))
		}
	case InResolveNow:
		if err := c.hub.resolveNow(c); err != nil {
			c.trySend(encodeOutbound(Outbound{Type: OutError, Error: err.Error()}))
		}
	default:
		c.trySend(encodeOutbound(Outbound{Type: OutError, Error: "未知消息类型"}))
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		c.close()
	}()

	for {
		select {
		case payload := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.TextMessage, payload); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		case <-c.done:
			return
		}
	}
}

func (c *Client) trySend(payload []byte) {
	if payload == nil {
		return
	}
	select {
	case <-c.done:
	case c.send <- payload:
	default:
		// 发送缓冲已满：该客户端消费过慢，直接断开，避免拖慢整个房间的广播
		c.close()
	}
}

func (c *Client) close() {
	c.closeOnce.Do(func() {
		close(c.done)
		_ = c.conn.Close()
	})
}

// serveWS 升级 HTTP 请求为 WebSocket，并为新连接启动读写循环。
// 地址带 ?token= 且令牌仍有效时，把新连接接管到原身份（断线重连），否则按新玩家处理。
func (h *Hub) serveWS(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	full := len(h.clients) >= maxOnlineConnections
	h.mu.Unlock()
	if full {
		http.Error(w, "服务器繁忙，请稍后再试", http.StatusServiceUnavailable)
		return
	}

	token := r.URL.Query().Get("token")
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("websocket upgrade failed: %v", err)
		return
	}
	if token != "" && h.resumeClient(token, conn) {
		return
	}
	client := h.newClient(conn)
	h.registerClient(client)
	go client.writePump()
	client.trySend(encodeOutbound(Outbound{
		Type:     OutWelcome,
		PlayerID: client.id,
		Name:     client.name,
		Avatar:   client.avatar,
		Token:    client.token,
	}))
	h.broadcastRooms()
	client.readPump()
}

// handleDisconnect 是 readPump 退出后的统一收尾：
//   - 已被新连接接管（重连成功）：只关掉旧连接
//   - 对局进行中掉线：保留座位与手牌，等待宽限期内带 token 重连；超时再按离开处理
//   - 其它情况：立即离开房间并清理令牌
func (h *Hub) handleDisconnect(c *Client) {
	h.mu.Lock()
	if c.superseded {
		h.mu.Unlock()
		c.close()
		return
	}
	room := c.room
	if room != nil && room.Started && room.Game != nil && room.Game.Phase != phaseOver {
		c.disconnected = true
		c.graceTimer = time.AfterFunc(disconnectGracePeriod(), func() { h.expireDisconnect(c) })
		h.mu.Unlock()
		return
	}
	delete(h.tokens, c.token)
	h.mu.Unlock()
	h.unregisterClient(c)
	h.leave(c)
	c.close()
}

// expireDisconnect 宽限期满仍未重连：按正常离开处理（对局中视为阵亡）。
func (h *Hub) expireDisconnect(c *Client) {
	h.mu.Lock()
	if c.superseded || !c.disconnected {
		h.mu.Unlock()
		return
	}
	c.disconnected = false
	c.graceTimer = nil
	delete(h.tokens, c.token)
	h.mu.Unlock()
	h.unregisterClient(c)
	h.leave(c)
	c.close()
}

// resumeClient 用 token 把新连接接管到原客户端：沿用原 id/昵称/头像/座位，并补发当前房间与对局状态。
// 成功时会阻塞在 readPump 直到新连接断开，返回 true；令牌无效返回 false（按新连接处理）。
func (h *Hub) resumeClient(token string, conn *websocket.Conn) bool {
	h.mu.Lock()
	old := h.tokens[token]
	if old == nil || old.superseded {
		h.mu.Unlock()
		return false
	}
	if old.graceTimer != nil {
		old.graceTimer.Stop()
		old.graceTimer = nil
	}
	old.superseded = true
	old.disconnected = false

	c := &Client{
		hub:     h,
		conn:    conn,
		send:    make(chan []byte, 64),
		done:    make(chan struct{}),
		id:      old.id,
		name:    old.name,
		avatar:  old.avatar,
		seq:     old.seq,
		token:   old.token,
		limiter: rate.NewLimiter(rate.Limit(messageRatePerSecond), messageBurst),
	}
	delete(h.clients, old)
	h.clients[c] = struct{}{}
	h.tokens[token] = c

	room := old.room
	c.room = room
	if room != nil {
		delete(room.Members, old)
		room.Members[c] = struct{}{}
		for i, member := range room.Seats {
			if member == old {
				room.Seats[i] = c
			}
		}
		if room.Game != nil {
			for _, p := range room.Game.Players {
				if p != nil && p.Client == old {
					p.Client = c
				}
			}
		}
	}

	var joinedPayload, startPayload, statePayload []byte
	if room != nil {
		joinedPayload = encodeOutbound(Outbound{
			Type:     OutJoined,
			PlayerID: c.id,
			Name:     c.name,
			RoomID:   room.ID,
			RoomSize: room.Size,
			Members:  room.memberViewsLocked(),
			Full:     len(room.Members) >= room.Size,
			History:  append([]ChatMessage(nil), room.History...),
		})
		if room.Started && room.Game != nil {
			for seatID, member := range room.Seats {
				if member != c {
					continue
				}
				seat := seatID
				startPayload = encodeOutbound(Outbound{
					Type:     OutGameStart,
					RoomID:   room.ID,
					RoomSize: room.Size,
					Started:  true,
					Players:  room.playerViewsLocked(),
					MySeatID: &seat,
				})
				statePayload = encodeOutbound(Outbound{Type: OutGameState, State: room.Game.stateFor(seat)})
				break
			}
		}
	}
	h.mu.Unlock()

	// 关掉旧连接：它的 readPump 退出后 handleDisconnect 会看到 superseded，不做任何离开处理
	old.conn.Close()

	go c.writePump()
	c.trySend(encodeOutbound(Outbound{
		Type:     OutWelcome,
		PlayerID: c.id,
		Name:     c.name,
		Avatar:   c.avatar,
		Token:    c.token,
		Resumed:  true,
	}))
	if joinedPayload != nil {
		c.trySend(joinedPayload)
	}
	if startPayload != nil {
		c.trySend(startPayload)
	}
	if statePayload != nil {
		c.trySend(statePayload)
	}
	h.broadcastRooms()
	c.readPump()
	return true
}
