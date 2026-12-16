export default function Hud({ mode, roomSize, readyCount, total, snapshot }) {
  if (mode === 'matching') {
    return (
      <div className="hud">
        <div className="hud-item">
          🏠 <b>{roomSize} 人房</b>
        </div>
        <div className="hud-item phase">🔍 正在匹配对手…</div>
        <div className="hud-item">
          👥 已就绪 <b>{readyCount}</b>/{total}
        </div>
      </div>
    );
  }

  const waiting = snapshot.phase === 'waiting';
  const aliveCount = snapshot.players.filter(player => player.alive).length;
  let phaseText = '🏁 游戏结束';
  if (snapshot.phase === 'waiting') phaseText = '⏳ 等待发牌';
  else if (snapshot.phase === 'plan') phaseText = '⏳ 规划阶段 — 选牌插入出牌区';
  else if (snapshot.phase === 'resolve') phaseText = '⚡ 结算中…';

  return (
    <div className="hud">
      <div className="hud-item">
        {waiting ? (
          <>🏠 <b>{snapshot.roomSize}</b> 人房</>
        ) : (
          <>🏁 第 <b>{snapshot.round}</b> 回合{snapshot.mode === 'identity' ? ' · 🕵️ 身份局' : ''}</>
        )}
      </div>
      <div className="hud-item phase">{phaseText}</div>
      <div className="hud-item">
        {waiting ? (
          <>👥 已就位 <b>{snapshot.players.length}</b>/{snapshot.roomSize}</>
        ) : (
          <>👥 存活 <b>{aliveCount}</b>/{snapshot.roomSize}</>
        )}
      </div>
    </div>
  );
}
