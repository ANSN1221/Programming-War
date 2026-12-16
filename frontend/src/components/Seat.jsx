const MAX_PLAY = 5;

export default function Seat({ seat }) {
  if (seat.kind === 'empty') {
    return (
      <div className={`seat seat-${seat.position}`}>
        <div className="seat-inner">
          <div className="player-panel waiting">
            <span className="seat-no">座位 -</span>
            <div className="waiting-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div className="waiting-text">匹配中…</div>
            <div className="waiting-sub">空位</div>
          </div>
        </div>
      </div>
    );
  }

  const panel = <PlayerPanel seat={seat} />;
  const playArea = <div className="play-area" aria-label="出牌区" />;

  return (
    <div className={`seat seat-${seat.position}`}>
      <div className="seat-inner">
        {seat.position === 'bottom' ? (
          <>
            {playArea}
            {panel}
          </>
        ) : (
          <>
            {panel}
            {playArea}
          </>
        )}
      </div>
    </div>
  );
}

function PlayerPanel({ seat }) {
  const isBot = seat.kind === 'bot';

  return (
    <div className={`player-panel ${isBot ? 'bot' : 'active'}`}>
      <span className="seat-no">座位 -</span>
      <div className="avatar">{seat.avatar}</div>
      <div className="pname">
        {seat.name}
        {isBot && <span className="bot-tag">BOT</span>}
      </div>
      <div className="bits" title="等待驱动同步血量">
        {[0, 1, 2, 3].map(i => (
          <span key={i} className="bit off">·</span>
        ))}
      </div>
      <div className="handcount">
        🃏 手牌 0 · 已出 <span>0/{MAX_PLAY}</span>
      </div>
    </div>
  );
}
