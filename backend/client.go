package main

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = 25 * time.Second
	maxMessageSize = 4 << 10 // 单条消息上限 4KB，聊天内容上限另由 chatMaxLength 校验
)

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

	id     string
	name   string
	avatar string
	seq    int64 // 连接序号，用于稳定排序房间成员

	room *Room
}

func (c *Client) readPump() {
	defer func() {
		// 先从在线概览列表移除，再离开房间，避免房间概览广播发给已断开的连接
		c.hub.unregisterClient(c)
		c.hub.leave(c)
		c.close()
	}()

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
func (h *Hub) serveWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("websocket upgrade failed: %v", err)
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
	}))
	h.broadcastRooms()
	client.readPump()
}
