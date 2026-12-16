export default function GameOverlay({ snapshot, canRestart = true, onRestart, onExit, stats }) {
  if (snapshot.phase !== 'over' || !snapshot.result) return null;

  const win = snapshot.result.outcome === 'win';
  let statsLine = '';
  if (stats && stats.games > 0) {
    if (win) {
      const record = stats.streak > 1 && stats.streak >= stats.bestStreak;
      statsLine = `🔥 当前连胜 ${stats.streak} 场${record ? '（新纪录！）' : ` · 最佳 ${stats.bestStreak} 场`} · 本地胜 ${stats.wins}/${stats.games}`;
    } else {
      statsLine = `本地战绩：已玩 ${stats.games} 局 · 胜 ${stats.wins} 局${stats.bestStreak > 0 ? ` · 最佳连胜 ${stats.bestStreak} 场` : ''}`;
    }
  }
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
        {statsLine && <div className="overlay-stats">{statsLine}</div>}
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
