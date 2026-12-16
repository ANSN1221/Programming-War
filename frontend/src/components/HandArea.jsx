import { CARD_TYPES, CLOCK_CYCLES, IDENTITIES, MAX_PLAY, ROLES } from '../game/constants.js';
import { cardCost, cyclesLeft, cyclesMax } from '../game/logic.js';
import { Icon } from '../theme/Icon.jsx';

export default function HandArea({ snapshot, onSelectCard, theme = 'classic' }) {
  const me = snapshot.players.find(player => player.seatId === snapshot.mySeatId);
  const areaFull = me ? me.playArea.length >= MAX_PLAY : false;
  const left = me ? cyclesLeft(me) : 0;
  const maxCycles = me ? cyclesMax(me.role, me.bonusCycles || 0) : CLOCK_CYCLES;
  const roleInfo = me ? ROLES[me.role] : null;
  const identityInfo = me ? IDENTITIES[me.identity] : null;
  const canSelect = Boolean(me && me.alive && snapshot.phase === 'plan' && !areaFull && left > 0);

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
          const cost = cardCost(cardKey, me?.role, me?.discount2, me?.discount1);
          const affordable = cost <= left;
          const classes = ['card'];
          if (selected) classes.push('selected');
          if (!canSelect || !affordable) classes.push('disabled');

          return (
            <button
              key={`${index}-${cardKey}`}
              type="button"
              className={classes.join(' ')}
              style={{ background: type.bg }}
              disabled={!canSelect || !affordable}
              onClick={() => onSelectCard(index)}
              title={`${type.name}（⚡ ${cost} 周期）：${type.plain}\n代码写法：${type.desc}\n什么时候用：${type.tip}${affordable ? '' : '\n（时钟周期不够，本回合插不进去了）'}`}
            >
              <span className="card-cost" title={`占用 ${cost} 个时钟周期`}>⚡{cost}</span>
              {theme === 'code' ? (
                <Icon name={type.icon} className="card-emoji" />
              ) : (
                <span className="card-emoji">{type.emoji}</span>
              )}
              <span className="card-name">{type.name}</span>
              <span className="card-desc">{type.plain}</span>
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
          {' '}—— 先点一张牌，再点自己出牌区的「＋」插进去（一回合最多 <b>{MAX_PLAY}</b> 张，总共只有{' '}
          <b>⚡{maxCycles}</b> 个时钟周期，卡面左上角 ⚡ 是费用）；插错了点那张牌就<b>收回</b>
          {me && me.alive && snapshot.phase === 'plan' && (
            <span className={`hl-cycles${left <= 0 ? ' spent' : ''}`}> · 本回合剩余 ⚡{left}/{maxCycles}</span>
          )}
          {roleInfo && (
            <span className="hl-role" title={roleInfo.tip}> · 💻 你：{roleInfo.emoji} {roleInfo.name} —— {roleInfo.desc}</span>
          )}
          {identityInfo && (
            <span className={`hl-identity identity-${identityInfo.key}`} title={identityInfo.desc}> · 🕵️ 你的身份：{identityInfo.emoji} {identityInfo.name} —— {identityInfo.desc}</span>
          )}
        </span>
      </div>
      {body}
    </div>
  );
}
