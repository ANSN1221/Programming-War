export default function GameOverlay({ snapshot, canRestart = true, onRestart, onExit }) {
  if (snapshot.phase !== 'over' || !snapshot.result) return null;

  const win = snapshot.result.outcome === 'win';
  return (
    <div className="overlay">
      <div className="overlay-card">
        <div className="overlay-emoji">{win ? '🏆' : '💀'}</div>
        <div className="overlay-title">{win ? '你赢了！' : '你被淘汰了'}</div>
        <div className="overlay-sub">
          {win
            ? `坚持了 ${snapshot.result.round} 个回合，最后的比特战士！`
            : `你在第 ${snapshot.result.round} 回合倒下了……`}
        </div>
        <div className="overlay-actions">
          {canRestart && (
            <button type="button" className="btn primary" onClick={onRestart}>
              再来一局
            </button>
          )}
          <button type="button" className="btn danger" onClick={onExit}>
            退出对局
          </button>
        </div>
      </div>
    </div>
  );
}
