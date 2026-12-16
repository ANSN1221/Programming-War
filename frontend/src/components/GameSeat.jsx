import { CARD_TYPES, IDENTITIES, MAX_PLAY, ROLES } from '../game/constants.js';
import { bitScore } from '../game/ai.js';
import { cyclesMax, cyclesUsed } from '../game/logic.js';

function isDamageCard(cardKey) {
  return cardKey === 'attack' || cardKey === 'prevAttack' || cardKey === 'shr';
}

const BIT_VALUES = [8, 4, 2, 1];

export default function GameSeat({ player, position, isMe, snapshot, onRecall, onInsert, preview }) {
  const panel = <PlayerPanel player={player} isMe={isMe} snapshot={snapshot} preview={preview} />;
  const area = (
    <PlayArea
      player={player}
      isMe={isMe}
      snapshot={snapshot}
      onRecall={onRecall}
      onInsert={onInsert}
    />
  );

  return (
    <div className={`seat seat-${position}`}>
      <div className="seat-inner">
        {position === 'bottom' ? (
          <>
            {area}
            {panel}
          </>
        ) : (
          <>
            {panel}
            {area}
          </>
        )}
      </div>
    </div>
  );
}

function PlayerPanel({ player, isMe, snapshot, preview }) {
  const classes = ['player-panel'];
  if (!isMe) classes.push('bot');
  if (!player.alive) classes.push('dead');
  if (player.flash === 'hurt') classes.push('flash-hurt');
  if (player.flash === 'heal') classes.push('flash-heal');
  if (player.hoarder && player.alive) classes.push('hoarder');
  if (snapshot.phase === 'plan' && isMe && player.alive) classes.push('active');
  // 选牌预览：高亮这张牌会作用到的座位（红=要掉血，绿=回血，黄=可能吃亏/无效）
  if (snapshot.phase === 'plan' && preview && preview.targetId === player.seatId) {
    classes.push(`preview-${preview.kind}`);
  }

  const exec = snapshot.currentExec;
  if (snapshot.phase === 'resolve' && exec) {
    if (exec.ownerId === player.seatId) {
      classes.push(isDamageCard(exec.card) ? 'attacker' : 'casting');
    }
    if (isDamageCard(exec.card) && exec.targetId === player.seatId && exec.ownerId !== player.seatId) {
      classes.push('targeted');
    }
  }

  const displayBits = [...player.bits].reverse();
  const areaFull = player.playArea.length >= MAX_PLAY;
  const usedCycles = cyclesUsed(player);
  const maxCycles = cyclesMax(player.role, player.bonusCycles || 0);
  const roleInfo = ROLES[player.role] || null;
  const identityInfo = IDENTITIES[player.identity] || null;

  return (
    <div className={classes.join(' ')} data-seat-id={player.seatId}>
      <span className="seat-no">座位 {player.seatId}</span>
      <div className="avatar">{player.avatar}</div>
      <div className="pname">
        {player.name}
        {!player.alive && ' 💀'}
        {player.hoarder && player.alive && <span className="hoard-tag">💤 蓄牌</span>}
      </div>
      <div className="tag-row">
        {roleInfo && (
          <div className="role-tag" title={`💻 ${roleInfo.name}：${roleInfo.desc}（${roleInfo.tip}）`}>
            {roleInfo.emoji} {roleInfo.short}
          </div>
        )}
        {identityInfo && (
          <div className={`identity-tag identity-${identityInfo.key}`} title={`🕵️ ${identityInfo.name}：${identityInfo.desc}`}>
            {identityInfo.emoji} {identityInfo.name}
          </div>
        )}
      </div>
      <div className="bits">
        {displayBits.map((bit, index) => (
          <span
            key={index}
            className={`bit ${bit ? 'on' : 'off'}`}
            data-val={BIT_VALUES[index]}
            title={`这盏灯值 ${BIT_VALUES[index]} 分`}
          >
            {bit}
          </span>
        ))}
      </div>
      <div className="handcount">
        <span className="bit-total" title={`当前血量 ${bitScore(player.bits)} / 15 分`}>
          ❤ {bitScore(player.bits)} 分
        </span>
        {' · '}🃏 手牌 {player.handCount} · 已出{' '}
        <span className={areaFull ? 'full' : ''}>
          {player.playArea.length}/{MAX_PLAY}
        </span>
      </div>
      <div className="seat-status">
        <span
          className={`cycle-tag${usedCycles >= maxCycles ? ' spent' : ''}`}
          title="时钟周期：每回合按上限给，每张牌按 ⚡ 费用扣，用完就不能再插牌"
        >
          ⚡ {usedCycles}/{maxCycles}
        </span>
        {player.shield && player.alive && (
          <span className="status-tag status-shield" title="⛔ 断点护盾：本回合第一次被别人打时伤害无效">⛔ 断点</span>
        )}
        {player.loop && player.alive && (
          <span className="status-tag status-loop" title="🔂 死循环：下回合开始时若为奇数血将跳过摸牌">🔂 死循环</span>
        )}
        {player.mirror && player.alive && (
          <span className="status-tag status-mirror" title="🪞 反弹：本回合第一次被别人攻击 / 逆袭 / 右移时，伤害原样弹回给对方">🪞 反弹</span>
        )}
        {player.skipOnce && player.alive && (
          <span className="status-tag status-skip" title="⏭️ 跳过卡：下回合开始时跳过摸牌">⏭ 跳过摸牌</span>
        )}
      </div>
    </div>
  );
}

function PlayArea({ player, isMe, snapshot, onRecall, onInsert }) {
  const canAct = isMe && player.alive && snapshot.phase === 'plan';
  const exec = snapshot.currentExec;

  return (
    <div className="play-area" aria-label="出牌区">
      {player.playArea.map(item => {
        const queueIndex = snapshot.previewQueue.findIndex(q => q.uid === item.uid);
        const order = queueIndex >= 0 ? queueIndex + 1 : '';
        const isCurrent = snapshot.phase === 'resolve' && exec && exec.uid === item.uid;
        const isUsed = snapshot.phase === 'resolve' && exec && queueIndex >= 0 && queueIndex < exec.qIndex;
        const type = CARD_TYPES[item.card];
        const classes = ['mini-card', 'card-enter'];
        if (isCurrent) classes.push('active');
        if (isUsed) classes.push('used');
        if (canAct) classes.push('recallable');

        return (
          <button
            key={item.uid}
            type="button"
            className={classes.join(' ')}
            style={{ background: type.bg }}
            title={canAct ? `${type.name}：${type.desc}（点击收回手牌）` : `${type.name}：${type.desc}`}
            disabled={!canAct}
            onClick={() => onRecall(item.uid)}
          >
            <span className="mini-index">{order}</span>
            <span className="mini-emoji">{type.emoji}</span>
          </button>
        );
      })}

      {canAct && player.playArea.length >= MAX_PLAY && (
        <div className="mini-slot-full">已满</div>
      )}
      {canAct && player.playArea.length < MAX_PLAY && (
        <button
          type="button"
          className="mini-slot"
          title="把选中的手牌插入出牌区"
          disabled={snapshot.selectedCardIndex === null}
          onClick={onInsert}
        >
          +
        </button>
      )}
    </div>
  );
}
