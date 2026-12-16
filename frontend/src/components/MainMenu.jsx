import { useEffect, useState } from 'react';
import { ROOMS } from '../rooms.js';
import { NAME_MAX_LENGTH } from '../game/constants.js';
import { THEME_LABELS } from '../theme/themes.js';

export default function MainMenu({
  playerName,
  rooms = [],
  onRename,
  onChooseRoom,
  onOpenRules,
  theme = 'classic',
  onCycleTheme,
  onStartRun,
  stats,
  offlineOnly = false,
}) {
  const [draft, setDraft] = useState(playerName);

  useEffect(() => {
    setDraft(playerName);
  }, [playerName]);

  const trimmed = draft.trim();
  const canSave = trimmed !== '' && trimmed !== playerName;
  const roomInfoBySize = new Map(rooms.map(room => [room.size, room]));

  function handleSaveName(event) {
    event.preventDefault();
    if (!canSave) return;
    onRename(trimmed);
  }

  return (
    <div className="table table--menu">
      <div className="menu-panel">
        <div className="menu-kicker">🃏 二进制卡牌对战</div>
        <h1 className="menu-title">比特牌局</h1>
        <p className="menu-sub">
          {offlineOnly
            ? '离线版（GitHub Pages）· 仅单机模式可玩：点任意人数房间 → 进入单机模式开局'
            : '选择一个房间开始匹配，空位补齐机器人即可开局'}
        </p>

        <form className="name-form" onSubmit={handleSaveName}>
          <label className="name-label" htmlFor="player-name">昵称</label>
          <input
            id="player-name"
            className="name-input"
            type="text"
            value={draft}
            maxLength={NAME_MAX_LENGTH}
            placeholder="输入你的昵称"
            autoComplete="off"
            onChange={event => setDraft(event.target.value)}
          />
          <button type="submit" className="name-save" disabled={!canSave}>
            保存
          </button>
        </form>
        <p className="name-hint">聊天和对局中其他玩家看到的就是这个名字（最多 {NAME_MAX_LENGTH} 字）</p>

        <div className="room-list">
          {ROOMS.map(room => {
            const info = roomInfoBySize.get(room.size);
            const waitingMembers = info?.members || [];
            const isFull = Boolean(info?.full);
            const statusText = offlineOnly
              ? '离线版房间 · 用机器人补齐即可开局'
              : !info
              ? ''
              : isFull
                ? '🔒 房间人数已满'
                : waitingMembers.length > 0
                  ? `等待中 ${waitingMembers.length}/${room.size}：${waitingMembers.map(member => `${member.avatar || '🙂'} ${member.name}`).join('、')}`
                  : '空闲中，等你加入';
            return (
              <button
                key={room.size}
                type="button"
                className={`room-card room-card--${room.size}${isFull ? ' room-card--full' : ''}`}
                disabled={isFull}
                onClick={() => onChooseRoom(room.size, draft)}
              >
                <span className="room-size">{room.size}</span>
                <span className="room-unit">人房</span>
                <span className="room-desc">{room.desc}</span>
                <span className="room-status">{statusText}</span>
                <span className="room-go">{offlineOnly ? '开始单机 →' : isFull ? '已满' : '进入匹配 →'}</span>
              </button>
            );
          })}
        </div>

        <div className="menu-actions">
          {onStartRun && (
            <button
              type="button"
              className="menu-rules-btn menu-run-btn"
              onClick={onStartRun}
              title="单机肉鸽：连续 5 关，每过一关三选一拿插件"
            >
              🛠 刷机模式（单机肉鸽 5 关）
            </button>
          )}
          <button type="button" className="menu-rules-btn" onClick={onOpenRules}>
            📖 玩法说明（小白版）
          </button>
          {onCycleTheme && (
            <button
              type="button"
              className="menu-rules-btn"
              onClick={onCycleTheme}
              title="切换主题：经典牌桌 / 代码终端 / 液态玻璃"
            >
              🎨 主题：{THEME_LABELS[theme] || '经典牌桌'}
            </button>
          )}
        </div>

        {stats && stats.games > 0 && (
          <p className="menu-stats">
            🏆 本地战绩：已玩 <b>{stats.games}</b> 局 · 胜 <b>{stats.wins}</b> · 当前连胜{' '}
            <b>{stats.streak}</b> 🔥 · 最佳 <b>{stats.bestStreak}</b> 连胜
          </p>
        )}

        <p className="menu-foot">
          {offlineOnly
            ? '离线版页面没有后端：单机模式与刷机模式完整可用，真人联机需运行 Go 后端'
            : '补齐机器人即由单机驱动开局 · 匹配真人后切换到联网驱动'}
        </p>
      </div>
    </div>
  );
}
