import { RUN_AFFIXES, RUN_STAGES, runModsSummary } from '../game/constants.js';

/*
 * 刷机模式（单机肉鸽）的关卡结算浮层：
 *   reward → 通过一关，三选一拿一个插件
 *   won    → 5 关全部通关
 *   lost   → 失败，可重新开始
 */
export default function RunModal({ run, onPickUpgrade, onRestartRun, onExit }) {
  if (!run || !run.active || run.status === 'playing') return null;
  const stage = RUN_STAGES[Math.min(run.stageIndex, RUN_STAGES.length - 1)];
  const stageNo = run.stageIndex + 1;
  const nextStage = RUN_STAGES[run.stageIndex + 1];
  const nextAffix = RUN_AFFIXES[run.affixes?.[run.stageIndex + 1] || 'none'] || RUN_AFFIXES.none;

  return (
    <div className="overlay run-overlay">
      <div className="overlay-card run-card">
        {run.status === 'reward' && (
          <>
            <div className="overlay-emoji">🎉</div>
            <div className="overlay-title">第 {stageNo} 关「{stage.name}」通过！</div>
            <div className="overlay-sub">
              选一个插件装进你的程序（本轮一直生效 · 当前：{runModsSummary(run.mods)}）
            </div>
            <div className="run-choices">
              {run.choices.map(upgrade => (
                <button
                  key={upgrade.key}
                  type="button"
                  className="run-choice"
                  onClick={() => onPickUpgrade(upgrade.key)}
                >
                  <span className="run-choice-tag">{upgrade.tag}</span>
                  <span className="run-choice-name">{upgrade.name}</span>
                  <span className="run-choice-desc">{upgrade.desc}</span>
                  {run.mods[upgrade.key] > 0 && (
                    <span className="run-choice-stack">已叠 {run.mods[upgrade.key]}/{upgrade.max} 层</span>
                  )}
                </button>
              ))}
            </div>
            {nextStage && (
              <div className="overlay-sub">
                下一关：第 {stageNo + 1} 关「{nextStage.name}」 · {nextAffix.emoji} 环境「{nextAffix.name}」：{nextAffix.desc}
              </div>
            )}
          </>
        )}
        {run.status === 'won' && (
          <>
            <div className="overlay-emoji">🏆</div>
            <div className="overlay-title">刷机成功！5 关全部通关</div>
            <div className="overlay-sub">最终插件：{runModsSummary(run.mods)}</div>
            <div className="overlay-actions">
              <button type="button" className="btn primary" onClick={onRestartRun}>再来一轮</button>
              <button type="button" className="btn danger" onClick={onExit}>返回主菜单</button>
            </div>
          </>
        )}
        {run.status === 'lost' && (
          <>
            <div className="overlay-emoji">💀</div>
            <div className="overlay-title">刷机失败</div>
            <div className="overlay-sub">倒在第 {stageNo} 关「{stage.name}」 · 已获得插件：{runModsSummary(run.mods)}</div>
            <div className="overlay-sub">每一轮的环境词缀和插件三选一都不一样，换个思路再来一次试试</div>
            <div className="overlay-actions">
              <button type="button" className="btn primary" onClick={onRestartRun}>重新开始</button>
              <button type="button" className="btn danger" onClick={onExit}>返回主菜单</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
