import { CARD_TYPES, MAX_PLAY } from '../game/constants.js';

export default function HandArea({ snapshot, onSelectCard }) {
  const me = snapshot.players.find(player => player.seatId === snapshot.mySeatId);
  const areaFull = me ? me.playArea.length >= MAX_PLAY : false;
  const canSelect = Boolean(me && me.alive && snapshot.phase === 'plan' && !areaFull);

  let body;
  if (snapshot.phase === 'waiting') {
    body = <div className="empty-hint">等待发牌…</div>;
  } else if (me && !me.alive) {
    body = <div className="empty-hint">你已被淘汰 💀</div>;
  } else if (snapshot.myHand.length === 0) {
    body = <div className="empty-hint">手牌已空，等下一回合发牌…</div>;
  } else {
    body = (
      <div className="hand-list">
        {snapshot.myHand.map((cardKey, index) => {
          const type = CARD_TYPES[cardKey];
          const selected = snapshot.selectedCardIndex === index;
          const classes = ['card'];
          if (selected) classes.push('selected');
          if (!canSelect) classes.push('disabled');

          return (
            <button
              key={`${index}-${cardKey}`}
              type="button"
              className={classes.join(' ')}
              style={{ background: type.bg }}
              disabled={!canSelect}
              onClick={() => onSelectCard(index)}
            >
              <span className="card-emoji">{type.emoji}</span>
              <span className="card-name">{type.name}</span>
              <span className="card-desc">{type.desc}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="hand-area">
      <div className="hand-label">
        🎴 你的手牌
        <span className="hl-sub">
          {' '}—— 点选卡牌后点出牌区「＋」插入（最多 <b>{MAX_PLAY}</b> 张）；已插入的牌
          <b>点击即可收回</b>手牌
        </span>
      </div>
      {body}
    </div>
  );
}
