import { CARD_TYPES } from '../game/constants.js';

export default function CenterPanel({ snapshot }) {
  if (snapshot.phase === 'waiting') {
    return (
      <div className="center-panel center-panel--matching">
        <div className="center-box center-box--matching">
          <div className="center-emoji">⏳</div>
          <div className="center-title">等待发牌</div>
          <div className="center-desc">
            {snapshot.roomSize} 人已就位
            <br />
            正在准备牌局…
          </div>
        </div>
      </div>
    );
  }

  if (snapshot.phase === 'plan') {
    const time = Math.max(0, snapshot.timeLeft);
    const pct = snapshot.timeLimit > 0
      ? Math.max(0, Math.min(100, (time / snapshot.timeLimit) * 100))
      : 0;
    const warnEdge = Math.ceil(snapshot.timeLimit * 0.5);
    const dangerEdge = Math.ceil(snapshot.timeLimit * 0.3);
    const classes = ['countdown'];
    if (time <= warnEdge && time > dangerEdge) classes.push('warn');
    if (time <= dangerEdge) classes.push('danger');

    return (
      <div className="center-panel">
        <div className={classes.join(' ')} style={{ '--p': pct }}>
          <span className="cd-num">{time}</span>
          <span className="cd-unit">SEC</span>
        </div>
      </div>
    );
  }

  const exec = snapshot.currentExec;
  if (snapshot.phase !== 'resolve' || !exec) return null;

  const owner = snapshot.players.find(player => player.seatId === exec.ownerId);
  if (!owner) return null;

  const type = CARD_TYPES[exec.card];
  const target = exec.targetId != null
    ? snapshot.players.find(player => player.seatId === exec.targetId)
    : null;
  const isSelf = Boolean(target && target.seatId === owner.seatId);

  return (
    <div className="center-panel">
      <div className="resolve-panel">
        <div className="rp-head">
          <span className="rp-emoji">{type.emoji}</span>
          <span className="rp-name">{type.name}</span>
        </div>
        <div className="rp-base">{type.desc}</div>
        <div className="rp-flow">
          <span className="rp-side">
            {owner.avatar} {owner.name}
          </span>
          <span className="rp-arrow">{isSelf ? '⟳' : '➜'}</span>
          <span className="rp-side">
            {target ? (isSelf ? '自身' : `${target.avatar} ${target.name}`) : '无目标'}
          </span>
        </div>
        <div className="rp-effect">{snapshot.lastEffect || '……'}</div>
      </div>
    </div>
  );
}
