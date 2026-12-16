import { useEffect, useMemo } from 'react';

/* 战报弹窗：按回合分组展示本局每一张牌的结算结果（最新回合在最上面） */
export default function BattleLogModal({ entries = [], onClose }) {
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rounds = useMemo(() => {
    const map = new Map();
    for (const entry of entries) {
      const key = entry.round || 0;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(entry);
    }
    return [...map.entries()].sort((a, b) => b[0] - a[0]);
  }, [entries]);

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal-card log-modal"
        role="dialog"
        aria-modal="true"
        aria-label="本局战报"
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-title">📜 本局战报</span>
          <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="log-sub">按出牌顺序记录每一张牌的结果（最新回合在最上面）</div>

        {rounds.length === 0 ? (
          <div className="log-empty">
            还没有战报——等第一回合结算后，这里会记下每一张牌干了什么。
            <br />
            下回合开始前点「📜 战报」就能回看上回合谁打了谁、掉了多少血。
          </div>
        ) : (
          rounds.map(([round, list]) => (
            <div key={round} className="log-round">
              <div className="log-round-title">第 {round} 回合 · {list.length} 条</div>
              <div className="log-list">
                {list.map(entry => (
                  <div
                    key={entry.seq}
                    className={`log-row log-row--${entry.kind || 'info'}${entry.isMe ? ' log-row--me' : ''}`}
                  >
                    <span className="log-emoji">{entry.emoji}</span>
                    <span className="log-text">{entry.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
