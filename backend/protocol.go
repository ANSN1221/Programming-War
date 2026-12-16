package main

import "encoding/json"

/* 客户端 → 服务端消息类型 */
const (
	InJoin       = "join"        // { type: "join", roomSize: 2|3|4, name: "可选昵称" }
	InRename     = "rename"      // { type: "rename", name: "新昵称" }
	InChat       = "chat"        // { type: "chat", text: "..." }
	InLeave      = "leave"       // 离开当前房间（断开连接也会自动离开）
	InInsertCard = "insert_card" // { type: "insert_card", handIndex: 0 } 把手牌插入出牌区
	InRecallCard = "recall_card" // { type: "recall_card", uid: 1 } 把出牌区的牌收回手牌
	InResolveNow = "resolve_now" // 自己本回合已就绪，全部存活玩家就绪后立即结算
)

/* 服务端 → 客户端消息类型 */
const (
	OutWelcome   = "welcome"    // 连接建立后下发自己的玩家标识与默认昵称
	OutRooms     = "rooms"      // 固定房间概览：各房间人数、满员状态与等待中的玩家（广播给所有连接）
	OutJoined    = "joined"     // 加入房间成功：房间、成员与历史聊天
	OutRoom      = "room"       // 房间成员变化（含改名）广播
	OutChat      = "chat"       // 一条聊天消息（广播给同房间所有人，包括发送者）
	OutGameStart = "game_start" // 房间满员，进入对局：下发服务端排好的座位与玩家名单
	OutGameState = "game_state" // 对局个性化快照（发牌、出牌、倒计时、结算、结果）
	OutError     = "error"      // 操作非法或消息格式错误
)

const (
	// 与前端 constants.js 的 CHAT_MAX_LENGTH / CHAT_MAX_MESSAGES / NAME_MAX_LENGTH 保持一致
	chatMaxLength  = 80
	chatMaxHistory = 100
	nameMaxLength  = 12
)

// Inbound 是客户端上行消息的统一结构，按 Type 取用对应字段。
type Inbound struct {
	Type      string `json:"type"`
	RoomSize  int    `json:"roomSize,omitempty"`
	Name      string `json:"name,omitempty"`
	Text      string `json:"text,omitempty"`
	HandIndex int    `json:"handIndex,omitempty"`
	UID       int64  `json:"uid,omitempty"`
}

// ChatMessage 是一条房间聊天消息；字段与前端聊天栏使用的结构对齐。
type ChatMessage struct {
	ID       int64  `json:"id"`
	PlayerID string `json:"playerId"`
	Name     string `json:"name"`
	Avatar   string `json:"avatar"`
	Text     string `json:"text"`
	Time     int64  `json:"time"` // Unix 毫秒时间戳
}

// MemberView 是房间成员的公开信息（不含连接等内部状态）。
type MemberView struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Avatar string `json:"avatar"`
}

// RoomView 是固定房间的公开概览：Full 表示已满或已开局；
// Members 只在等待匹配阶段下发，让所有在线玩家都能看到谁在等。
type RoomView struct {
	ID      string       `json:"id"`
	Size    int          `json:"size"`
	Full    bool         `json:"full"`
	Started bool         `json:"started"`
	Members []MemberView `json:"members,omitempty"`
}

// PlayerView 是对局开始时的玩家座位信息；SeatID 由服务端排座时分配。
type PlayerView struct {
	PlayerID string `json:"playerId"`
	SeatID   int    `json:"seatId"`
	Name     string `json:"name"`
	Avatar   string `json:"avatar"`
}

// PlayedCardView 是出牌区里的一张牌。
type PlayedCardView struct {
	UID  int64  `json:"uid"`
	Card string `json:"card"`
}

// ExecView 是结算阶段当前正在揭示的一张牌；TargetID 为 null 表示没有目标。
type ExecView struct {
	QIndex   int    `json:"qIndex"`
	UID      int64  `json:"uid"`
	OwnerID  int    `json:"ownerId"`
	Card     string `json:"card"`
	TargetID *int   `json:"targetId"`
}

// GamePlayerView 是对局快照里一个座位的公开状态；HandCount 是手牌数，不暴露具体手牌。
type GamePlayerView struct {
	SeatID    int              `json:"seatId"`
	Name      string           `json:"name"`
	Avatar    string           `json:"avatar"`
	Alive     bool             `json:"alive"`
	Bits      []int            `json:"bits"`
	HandCount int              `json:"handCount"`
	PlayArea  []PlayedCardView `json:"playArea"`
	Flash     string           `json:"flash"`
	Ready     bool             `json:"ready"`
	Shield    bool             `json:"shield"`             // ⛔ 断点护盾生效中
	Mirror    bool             `json:"mirror"`             // 🪞 反弹生效中
	Loop      bool             `json:"loop"`               // 🔂 身上有死循环待判定
	SkipOnce  bool             `json:"skipOnce"`           // ⏭️ 跳过卡：下回合跳过摸牌
	Role      string           `json:"role"`               // 程序语言角色 key（被动技能）
	Identity  string           `json:"identity,omitempty"` // 身份局身份：仅本人可见，结束时全员公开
}

// GameResultView 是对局结束时的个人结果：outcome 为 win 或 lose。
type GameResultView struct {
	Outcome    string            `json:"outcome"`
	Round      int               `json:"round"`
	Mode       string            `json:"mode,omitempty"`
	Winner     string            `json:"winner,omitempty"`     // 身份局胜方阵营 key
	MyIdentity string            `json:"myIdentity,omitempty"` // 身份局：自己的身份
	Identities map[string]string `json:"identities,omitempty"` // 身份局：结束时公开的座位→身份
}

// GameStateView 是 game_state 消息里下发给单个玩家的对局快照，字段与前端驱动快照对齐。
type GameStateView struct {
	RoomSize    int              `json:"roomSize"`
	Mode        string           `json:"mode"` // classic | identity
	MySeatID    int              `json:"mySeatId"`
	Phase       string           `json:"phase"` // plan | resolve | over
	Round       int              `json:"round"`
	TimeLeft    int              `json:"timeLeft"`
	TimeLimit   int              `json:"timeLimit"`
	FirstSeatID int              `json:"firstSeatId"`
	Players     []GamePlayerView `json:"players"`
	MyHand      []string         `json:"myHand"`
	CurrentExec *ExecView        `json:"currentExec"`
	LastEffect  string           `json:"lastEffect"`
	RoundNotice string           `json:"roundNotice"` // 回合开始提示（死循环判定结果等）
	Result      *GameResultView  `json:"result"`
}

// Outbound 是服务端下行消息的统一结构，未使用的字段序列化时省略。
type Outbound struct {
	Type     string         `json:"type"`
	PlayerID string         `json:"playerId,omitempty"`
	Token    string         `json:"token,omitempty"`   // welcome 下发：断线重连用的会话令牌
	Resumed  bool           `json:"resumed,omitempty"` // welcome 下发：true 表示这是重连恢复的会话
	Name     string         `json:"name,omitempty"`
	Avatar   string         `json:"avatar,omitempty"`
	RoomID   string         `json:"roomId,omitempty"`
	RoomSize int            `json:"roomSize,omitempty"`
	Rooms    []RoomView     `json:"rooms,omitempty"`
	Members  []MemberView   `json:"members,omitempty"`
	Full     bool           `json:"full,omitempty"`
	Started  bool           `json:"started,omitempty"`
	History  []ChatMessage  `json:"history,omitempty"`
	Message  *ChatMessage   `json:"message,omitempty"`
	Players  []PlayerView   `json:"players,omitempty"`
	MySeatID *int           `json:"mySeatId,omitempty"`
	State    *GameStateView `json:"state,omitempty"`
	Error    string         `json:"error,omitempty"`
}

func encodeOutbound(msg Outbound) []byte {
	data, err := json.Marshal(msg)
	if err != nil {
		// 结构体字段全部可序列化，正常不会失败；失败时返回 nil 由调用方忽略
		return nil
	}
	return data
}
