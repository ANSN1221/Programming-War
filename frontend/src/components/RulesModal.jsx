import { CARD_TYPES } from '../game/constants.js';

export default function RulesModal({ onClose }) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="玩法说明"
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-title">🎮 比特牌局 · 玩法说明</span>
          <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="rules-goal">
          <b>🎯 目标</b>　每人持有 4 位二进制比特（初始 <code>1111</code>）。
          用卡牌把对手的比特清零，活到最后即获胜。
        </div>

        <div className="rules-flow">
          <b>⏳ 每回合</b>　存活玩家各抽 3 张牌（手牌可累积）→ 规划阶段在倒计时内选牌插入出牌区，
          最多 5 张，点已插入的牌可收回 → 倒计时结束或点「立即结算」后，
          从随机先手开始按座位顺时针逐张结算。
          <br />
          <b>🤖 机器人</b>　每局随机一名机器人是「💤 蓄牌型」，可能先攒牌再突然爆发。
        </div>

        <div className="rules-cards">
          {Object.values(CARD_TYPES).map(type => (
            <div key={type.key} className="rules-card" style={{ background: type.bg }}>
              <span className="rules-card-emoji">{type.emoji}</span>
              <div>
                <div className="rules-card-name">{type.name}</div>
                <div className="rules-card-desc">{type.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
