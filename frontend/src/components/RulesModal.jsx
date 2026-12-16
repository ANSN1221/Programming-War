import { CARD_TYPES } from '../game/constants.js';

const LAMPS = [
  { bit: '1', value: 8 },
  { bit: '1', value: 4 },
  { bit: '1', value: 2 },
  { bit: '1', value: 1 },
];

/*
 * 玩法说明（小白版）
 * firstTime = true 时作为首次进入的新手引导，文案与按钮更友好一些。
 */
export default function RulesModal({ onClose, firstTime = false }) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="玩法说明"
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-title">
            {firstTime ? '👋 欢迎来到比特牌局 · 30 秒上手' : '🎮 比特牌局 · 玩法说明（小白版）'}
          </span>
          <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="rules-hero">
          <b>一句话玩法：</b>每个人面前有 <b>4 盏灯</b>，亮着的灯就是你的「血」。
          <b>谁先把别人的灯全弄灭，谁就赢。</b>
        </div>

        <section className="rules-section">
          <div className="rules-h">💡 血量怎么看：四盏灯分别值 8、4、2、1 分</div>
          <div className="rules-lamps" aria-hidden="true">
            {LAMPS.map(lamp => (
              <span key={lamp.value} className="rules-lamp">
                <span className="rules-lamp-dot on">{lamp.bit}</span>
                <span className="rules-lamp-val">{lamp.value} 分</span>
              </span>
            ))}
          </div>
          <p className="rules-text">
            四盏灯全亮（<code>1111</code>）就是满血 15 分，全灭（<code>0000</code>）就出局。
            打灭哪盏灯就掉哪盏的分：比如 <code>1111 → 1110</code> 灭的是最右边那盏，只掉 1 分；
            <code>0111 → 1111</code> 点亮的是最左边那盏，直接回 8 分。
            所有牌都<b>从最右边符合条件的那盏灯开始动</b>：攻击 / 逆袭总是灭最右边亮着的灯，
            所以对手血量是奇数时只掉 1 分，是偶数时才能打掉 2 / 4 / 8 分；
            倒置卡则只在<b>最右边两盏灯（1 分灯、2 分灯）</b>里随机翻一盏，不会一次掉大分。
          </p>
        </section>

        <section className="rules-section">
          <div className="rules-h">🃏 四种牌，大白话版（附：什么时候用）</div>
          <div className="rules-cards">
            {Object.values(CARD_TYPES).map(type => (
              <div key={type.key} className="rules-card" style={{ background: type.bg }}>
                <span className="rules-card-emoji">{type.emoji}</span>
                <div>
                  <div className="rules-card-name">{type.name}</div>
                  <div className="rules-card-desc">{type.plain}</div>
                  <div className="rules-card-plain">💡 {type.tip}</div>
                  <div className="rules-card-code">卡面代码写法：{type.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rules-section">
          <div className="rules-h">▶️ 一回合怎么打</div>
          <ol className="rules-steps">
            <li>
              <b>摸牌</b>：每人摸 3 张。手牌最多存 8 张，存满后再摸就装不下了。
            </li>
            <li>
              <b>插牌</b>：点一张手牌 → 点自己出牌区的「＋」插进去，一回合最多插 5 张。
              插进去的先后顺序就是结算顺序；插错了，点那张已插入的牌就能收回。
            </li>
            <li>
              <b>结算</b>：倒计时结束（或点「⚡ 立即结算」）后，从随机的先手开始，
              大家轮流亮出第 1 张牌并立刻生效，再轮流亮第 2 张……直到所有人插的牌都打完。
            </li>
            <li>
              <b>出局</b>：灯全灭的人出局。<b>提前出局的人，后面排着的牌就不会再生效了</b>
              ——所以别光顾着攒牌，也要算一算自己会不会先挨打。
            </li>
            <li>
              <b>获胜</b>：活到最后的人赢。如果同归于尽（所有人都灭灯），这局没人赢。
            </li>
          </ol>
        </section>

        <section className="rules-section">
          <div className="rules-h">🧠 新手小抄：为什么这时候出这张</div>
          <ul className="rules-tips">
            <li>
              🩸 <b>自己血少</b>：先打重设卡补灯；实在没牌时，倒置卡在血少的时候反而能搏一把。
            </li>
            <li>
              💣 <b>手里有攻击</b>：尽快打出去；盯着血量是偶数的人打（能掉 2 / 4 / 8 分），
              打奇数血只掉 1 分。
            </li>
            <li>
              🎲 <b>血多别乱用倒置卡</b>：它只动最右边两盏小灯，满血时两盏都亮着，翻了一定掉 1~2 分；
              这两盏灭着的时候用，才能补回 1~2 分。
            </li>
            <li>
              🔧 <b>满血时重设卡没用</b>：没有灭灯可点，空放不生效，可以先留在手里。
            </li>
            <li>
              💤 <b>机器人</b>：每局随机一名机器人是「蓄牌型」，前期不太出牌、偷偷攒牌，
              攒够了会突然连续爆发，看到它头顶 💤 要留个心眼。
            </li>
          </ul>
        </section>

        <div className="rules-foot">
          <button type="button" className="btn primary" onClick={onClose}>
            {firstTime ? '明白了，开始玩 →' : '知道了'}
          </button>
        </div>
      </div>
    </div>
  );
}