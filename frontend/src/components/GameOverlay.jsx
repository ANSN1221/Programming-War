import { CAMP_LABELS, IDENTITIES } from '../game/constants.js';

export default function GameOverlay({ snapshot, canRestart = true, onRestart, onExit, stats, restartLabel = '再来一局' }) {
  if (snapshot.phase !== 'over' || !snapshot.result) return null;

  const win = snapshot.result.outcome === 'win';
  const identityMode = snapshot.mode === 'identity' && Boolean(snapshot.result.winner);
  const winnerLabel = identityMode ? (CAMP_LABELS[snapshot.result.winner] || '') : '';
  const myIdentity = identityMode ? IDENTITIES[snapshot.result.myIdentity] : null;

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
        <div className="overlay-title">
          {identityMode
            ? (win ? `${winnerLabel}获胜，你赢了！` : `${winnerLabel}获胜，你没赢`)
            : (win ? '你赢了！' : '你被淘汰了')}
        </div>
        <div className="overlay-sub">
          {identityMode
            ? `你的身份：${myIdentity ? `${myIdentity.emoji} ${myIdentity.name}` : '?'} · 共 ${snapshot.result.round} 回合`
            : (win
              ? `坚持了 ${snapshot.result.round} 个回合，最后的比特战士！`
              : `你在第 ${snapshot.result.round} 回合倒下了……`)}
        </div>
        {identityMode && snapshot.result.identities && (
          <div className="overlay-roles">
            {snapshot.players.map(player => {
              const info = IDENTITIES[snapshot.result.identities[player.seatId]];
              if (!info) return null;
              return (
                <span key={player.seatId} className={`overlay-role identity-${info.key}`}>
                  {info.emoji} {player.name} · {info.name}{player.alive ? '' : ' 💀'}
                </span>
              );
            })}
          </div>
        )}
        {statsLine && <div className="overlay-stats">{statsLine}</div>}
        <div className="overlay-actions">
          {canRestart && (
            <button type="button" className="btn primary" onClick={onRestart}>
              {restartLabel}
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
