import { CARD_TYPES, IDENTITIES, ROLES } from '../game/constants.js';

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
          <b>谁先把别人的灯全弄灭，谁就赢。</b>每回合你有 <b>⚡3 个时钟周期</b>用来插牌，每回合再随机拿到一种程序语言的被动。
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
            倒置卡则只在<b>最右边两盏灯（1 分灯、2 分灯）</b>里随机翻一盏，不会一次掉大分
            ——但只有 1 分或 2 分血时别碰它：翻到仅剩的那盏灯就直接出局！
          </p>
        </section>

        <section className="rules-section">
          <div className="rules-h">🃏 {Object.keys(CARD_TYPES).length} 种牌，大白话版（附：费用、什么时候用）</div>
          <div className="rules-cards">
            {Object.values(CARD_TYPES).map(type => (
              <div key={type.key} className="rules-card" style={{ background: type.bg }}>
                <span className="rules-card-emoji">{type.emoji}</span>
                <div>
                  <div className="rules-card-name">{type.name}</div>
                  <div className="rules-card-desc">{type.plain}</div>
                  <div className="rules-card-plain">💡 {type.tip}</div>
                  <div className="rules-card-code">⚡ {type.cost} 周期 · 卡面代码写法：{type.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rules-section">
          <div className="rules-h">💻 六种程序语言角色（每局一个被动技能）</div>
          <p className="rules-text">
            开局每人随机拿到一种程序语言（单机模式可在匹配界面指定想玩的）。名字显示在座位面板名字下方，
            被动立刻生效，不用记按钮——不知道自己是什么语言时，看一眼手牌区上方的提示行就行。
          </p>
          <div className="rules-roles">
            {Object.values(ROLES).map(role => (
              <div key={role.key} className="rules-role">
                <b>{role.emoji} {role.name}</b>：{role.desc}
              </div>
            ))}
          </div>
        </section>

        <section className="rules-section">
          <div className="rules-h">🕵️ 4 人身份暗牌局（4 人房自动开启）</div>
          <p className="rules-text">
            4 人房里每人会偷偷拿到一个身份（只有自己能看到，其他人只能靠谁打谁来猜）；
            2~3 人房和刷机模式仍是经典混战。身份只看「谁赢」，出牌规则完全一样：
          </p>
          <div className="rules-roles">
            {Object.values(IDENTITIES).map(role => (
              <div key={role.key} className="rules-role">
                <b>{role.emoji} {role.name}</b>：{role.desc}
              </div>
            ))}
          </div>
          <p className="rules-text">
            🧠 + 🧵 主进程阵营（主进程、内核线程）vs 🦠 病毒 vs 🐴 木马（内奸）：
            主进程被淘汰时，如果场上只剩木马一人则木马赢，否则病毒阵营赢；主进程活着并清掉病毒和木马，主进程阵营赢。
            棋局结束后所有身份公开，战报和结算面板会列出每个人的身份。
          </p>
        </section>

        <section className="rules-section">
          <div className="rules-h">🛠 单机刷机模式（肉鸽 5 关）</div>
          <p className="rules-text">
            从主菜单点「🛠 刷机模式」进入：连续打 5 关，机器人一关比一关强，最后一关是 4 人身份暗牌局。
            每过一关可以从 3 个插件里选 1 个装到自己身上（⚡ 周期 +1、精简指令集：2 费牌变 1 费、内联展开：1 费牌 0 费、
            多摸牌、扩容手牌、熔断护盾、超频散热、内存溢出、裸奔编译……），本轮一直生效；输了就整轮重来，通关 5 关就是刷机成功。
          </p>
          <p className="rules-text">
            没有哪一条是固定最优解：有的插件让周期变多但手牌变少，有的让你每回合多摸牌却存不住牌，有的让你残血翻盘——
            每过一关三选一都是随机的，选什么决定了你这一轮走「爆发 / 大牌 / 铺场 / 手牌 / 防守 / 风险」哪条流派。
            另外第 2~5 关每一关还会随机带一个「环境词缀」（供电不足、全员超频、内存扩容、内存泄漏、内存脆弱），
            对所有人包括机器人都生效，每一轮的关卡组合都不一样，上一轮的套路下一轮未必好使。
          </p>
        </section>

        <section className="rules-section">
          <div className="rules-h">▶️ 一回合怎么打</div>
          <ol className="rules-steps">
            <li>
              <b>摸牌</b>：每人摸 3 张。手牌最多存 8 张，存满后再摸就装不下了。
            </li>
            <li>
              <b>插牌</b>：点一张手牌 → 点自己出牌区的「＋」插进去，一回合最多插 5 张，
              并且总共只有 <b>⚡3 个时钟周期</b>（每张牌左上角的 ⚡ 数字就是费用，2 费的大牌很猛但要省着用）。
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
              🩸 <b>掉血了</b>：先用重设卡点亮灭灯——回血量看二进制，<b>7 血能一次 +8 回满</b>，
              11 血 +4、13 血 +2、14 血 +1；1/2/4/8 血时它只回 1~2 分。
            </li>
            <li>
              💣 <b>手里有攻击</b>：尽快打出去；盯着血量是偶数的人打（能掉 2 / 4 / 8 分），
              打奇数血只掉 1 分。
            </li>
            <li>
              🎲 <b>倒置卡看血用</b>：4 / 8 / 12 血时最右边两盏都灭着，用了一定回 1~2 分；
              满血或两盏都亮时用了一定掉分；<b>1 血或 2 血时有一半概率直接把自己翻到出局，千万别用</b>。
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

        <section className="rules-section">
          <div className="rules-h">🧩 三个新机制，一句话看懂</div>
          <ul className="rules-tips">
            <li>
              ⛔ <b>断点护盾</b>：断点卡结算后，你身上会出现「⛔ 断点」标记，
              本回合<b>第一次</b>被别人打（攻击 / 逆袭 / 右移）伤害直接无效，挡完标记消失。
              因为它按出牌顺序结算，想挡刀就<b>把断点卡插在第一张</b>。
            </li>
            <li>
              🔂 <b>死循环</b>：贴在下一家身上（「🔂 死循环」标记）。他下回合开始时只看<b>最右边那盏灯（1 分灯）</b>：
              亮着（奇数血 1、3、5…15）就<b>跳过摸牌</b>；灭着（偶数血）就<b>自动跳出</b>、正常摸牌。
              所以残血的时候先想办法把血量凑成双数（比如用倒置卡翻 1 分灯，或让别人打掉 1 分），就能破解。
            </li>
            <li>
              📋 <b>复制卡</b>：重复你出牌区里<b>上一张</b>牌的效果（连续两张复制都抄同一张源牌）。
              比如 攻击 → 复制 = 连打两下；放在第一个位置没有上一张牌，会空放。
            </li>
          </ul>
        </section>

        <section className="rules-section">
          <div className="rules-h">⚡ 进阶连招（记住这几条就比新手强）</div>
          <ul className="rules-tips">
            <li>
              ⚔️ <b>攻击连击表</b>：连续打同一个人会越打越疼——15 → 14 → 12 → 8 → 0。
              满血 15 分只要 <b>4 张攻击牌</b>就能一轮带走；对手是奇数血时第一下只掉 1 分，先把他打成偶数更划算。
            </li>
            <li>
              🔧 <b>重设回血表</b>：7 血 → 15（+8）、11 血 → 15（+4）、13 血 → 15（+2）、14 血 → 15（+1）；
              3 血 → 7（+4）、5/6 血 → 7。所以 7 血、11 血、13 血是用重设卡的最佳时机。
            </li>
            <li>
              🔄 <b>倒置安全血线</b>：4 / 8 / 12 血（二进制末两位是 00）时倒置卡稳赚 1~2 分；
              1 血、2 血时禁用（50% 直接出局）；15 血、3 血时别用（必定掉分）。
            </li>
            <li>
              ⏩ <b>右移卡打高血</b>：15 → 7（掉 8 分），14 → 7，12 → 6；但 1~3 血只剩 1~2 分伤害，收尾还是交给攻击卡。
              💡 现在每回合只有 3 个周期，<b>满血 15 分一轮打不死</b>（3 张攻击最多 15→14→12→8），先磨血再补刀才是正道。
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