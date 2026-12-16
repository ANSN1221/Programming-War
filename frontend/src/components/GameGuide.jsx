import { useEffect, useLayoutEffect, useState } from 'react';
import { CARD_TYPES } from '../game/constants.js';

/*
 * 对局内分步引导（第一次进对局时出现一次）：
 *   第 1 步：高亮手牌 → 玩家点一张牌
 *   第 2 步：高亮自己面板前的「＋」→ 玩家把牌插进去
 *   第 3 步：高亮「立即结算」/ 倒计时 → 玩家点「知道了」或等结算自动结束
 * 高亮圈和气泡都不拦截点击（pointer-events: none），只有气泡里的按钮可点。
 */
export default function GameGuide({ snapshot, onFinish }) {
  const mySeatId = snapshot.mySeatId;
  const me = snapshot.players.find(player => player.seatId === mySeatId);
  const hasCard = snapshot.myHand.length > 0;
  const selectedCardKey = snapshot.selectedCardIndex === null || snapshot.selectedCardIndex === undefined
    ? null
    : snapshot.myHand[snapshot.selectedCardIndex];
  const hasSelection = selectedCardKey !== null;
  const inserted = Boolean(me && me.playArea.length > 0);

  const [step, setStep] = useState(0);
  const [rect, setRect] = useState(null);

  // 动作驱动推进：选了牌 → 第 2 步；插了牌 → 第 3 步
  useEffect(() => {
    if (snapshot.phase !== 'plan') return;
    if (step === 0 && hasSelection) setStep(1);
    else if (step === 1 && inserted) setStep(2);
  }, [snapshot.phase, step, hasSelection, inserted]);

  // 进入对局时手牌为空（极少数情况）直接跳到结算说明
  useEffect(() => {
    if (snapshot.phase === 'plan' && !hasCard && step === 0) setStep(2);
  }, [snapshot.phase, hasCard, step]);

  // 倒计时结束进入结算、自己出局或对局结束：引导自动收尾
  useEffect(() => {
    if (snapshot.phase !== 'plan' || (me && !me.alive)) onFinish();
  }, [snapshot.phase, me, onFinish]);

  const targetSelector = step === 0
    ? '.hand-area .hand-list .card'
    : step === 1
      ? '.mini-slot'
      : '.footer .btn.primary';

  useLayoutEffect(() => {
    let raf = 0;
    const measure = () => {
      const el = document.querySelector(targetSelector);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        setRect(null);
        return;
      }
      setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
    };
    const tick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    tick();
    window.addEventListener('resize', tick);
    window.addEventListener('scroll', tick, true);
    const timer = setInterval(tick, 400);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', tick);
      window.removeEventListener('scroll', tick, true);
      clearInterval(timer);
    };
  }, [targetSelector, snapshot.phase, snapshot.round, snapshot.myHand.length, snapshot.selectedCardIndex, inserted]);

  if (!rect) return null;

  const pad = 6;
  const ringStyle = {
    left: rect.left - pad,
    top: rect.top - pad,
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
  };

  // 气泡固定放在目标正上方，水平居中并夹在视口内
  const viewportW = window.innerWidth;
  const bubbleW = Math.min(320, viewportW - 24);
  const centerX = Math.min(Math.max(rect.left + rect.width / 2, bubbleW / 2 + 12), viewportW - bubbleW / 2 - 12);
  const bubbleStyle = {
    left: centerX,
    bottom: window.innerHeight - rect.top + pad + 12,
    width: bubbleW,
  };

  const selectedType = selectedCardKey ? CARD_TYPES[selectedCardKey] : null;

  let title = '';
  let body = null;
  if (step === 0) {
    title = '第 1 步 · 点一张手牌';
    body = '先选一张你这一回合想出的牌。卡面写着它干什么；鼠标悬停（手机长按）能看「什么时候用」。';
  } else if (step === 1) {
    title = '第 2 步 · 点自己面板前的「＋」';
    body = (
      <>
        把选好的牌插进出牌区。一回合最多插 5 张，<b>插进去的先后就是结算顺序</b>；插错了点那张牌就能收回。
      </>
    );
  } else {
    title = '第 3 步 · 等结算或立即结算';
    body = '插好了！倒计时归零会自动开打，也可以点「⚡ 立即结算」。所有人从先手开始轮流亮牌，一张张生效。';
  }

  return (
    <>
      <div className="coach-ring" style={ringStyle} aria-hidden="true" />
      <div className="coach-bubble" style={bubbleStyle} role="dialog" aria-label="新手引导">
        <div className="coach-step">新手引导 {step + 1}/3</div>
        <div className="coach-title">{title}</div>
        <div className="coach-body">{body}</div>
        {selectedType && step === 1 && (
          <div className="coach-picked">
            <span>{selectedType.emoji}</span> 已选：<b>{selectedType.name}</b> — {selectedType.plain}
          </div>
        )}
        <div className="coach-actions">
          <button type="button" className="coach-skip" onClick={onFinish}>
            跳过引导
          </button>
          {step === 2 && (
            <button type="button" className="coach-done" onClick={onFinish}>
              知道了，开打！
            </button>
          )}
        </div>
      </div>
    </>
  );
}