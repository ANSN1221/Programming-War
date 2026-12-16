import { useEffect, useRef, useState } from 'react';
import { CHAT_MAX_LENGTH } from '../game/constants.js';

export default function ChatBox({ messages, mySeatId, myPlayerId = null, status = null, memberCount = 0, onSend }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const statusLabel = status === 'online'
    ? `在线 · ${memberCount} 人`
    : status === 'connecting'
      ? '连接中…'
      : status === 'offline'
        ? '离线'
        : null;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  function handleSubmit(event) {
    event.preventDefault();
    const content = text.trim();
    if (!content) return;
    onSend(content);
    setText('');
  }

  return (
    <aside className="chat-box" aria-label="聊天">
      <div className="chat-head">
        <span>💬 聊天</span>
        <span className="chat-head-meta">
          {statusLabel && (
            <span className={`chat-status chat-status--${status}`} title={statusLabel}>
              <i className="chat-status-dot" aria-hidden="true" />
              {statusLabel}
            </span>
          )}
          <span className="chat-count">{messages.length} 条</span>
        </span>
      </div>

      <div className="chat-list" ref={listRef}>
        {messages.length === 0 ? (
          <div className="chat-empty">还没有消息，打个招呼吧～</div>
        ) : (
          messages.map(msg => {
            // 联网消息按 playerId 判断归属；单机/离线消息沿用座位号判断
            const mine = myPlayerId
              ? msg.playerId === myPlayerId
              : msg.seatId === null || msg.seatId === undefined || msg.seatId === mySeatId;
            return (
              <div key={msg.id} className={`chat-msg ${mine ? 'chat-msg--mine' : ''}`}>
                <span className="chat-avatar">{msg.avatar || '🙂'}</span>
                <div className="chat-msg-body">
                  <div className="chat-meta">
                    <span className="chat-name">{mine ? '你' : msg.name || '玩家'}</span>
                    {!mine && msg.seatId !== null && msg.seatId !== undefined && (
                      <span className="chat-seat">座位 {msg.seatId}</span>
                    )}
                  </div>
                  <div className="chat-bubble">{msg.text}</div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          className="chat-input"
          type="text"
          value={text}
          maxLength={CHAT_MAX_LENGTH}
          placeholder="输入消息…"
          aria-label="聊天输入框"
          onChange={event => setText(event.target.value)}
        />
        <button type="submit" className="chat-send" disabled={!text.trim()}>
          发送
        </button>
      </form>
    </aside>
  );
}
