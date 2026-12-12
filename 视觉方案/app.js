"use strict";

// 图标目录同时驱动展示、筛选与矢量导出，避免维护多份名称。
const icons = [
  { id: "function", name: "函数卡", en: "FUNCTION 函数", category: "card" },
  { id: "variable", name: "变量卡", en: "VARIABLE 变量", category: "card" },
  { id: "algorithm", name: "算法卡", en: "ALGORITHM 算法", category: "card" },
  { id: "error", name: "错误卡", en: "ERROR 错误", category: "card" },
  { id: "compiler", name: "编译器卡", en: "COMPILER 编译器", category: "card" },
  { id: "folder", name: "目录卡", en: "FOLDER 文件夹目录", category: "card" },
  { id: "energy", name: "算力能量", en: "ENERGY 能量", category: "resource" },
  { id: "memory", name: "内存资源", en: "MEMORY 内存", category: "resource" },
  { id: "binary", name: "二进制资源", en: "BINARY 二进制", category: "resource" },
  { id: "deck", name: "牌库", en: "DECK 牌库", category: "resource" },
  { id: "discard", name: "弃牌堆", en: "DISCARD 弃牌堆", category: "resource" },
  { id: "draw", name: "抽取卡牌", en: "DRAW 抽牌", category: "resource" },
  { id: "turn", name: "回合等待", en: "TURN 回合", category: "turn" },
  { id: "plan", name: "编译规划", en: "PLAN 规划", category: "turn" },
  { id: "execute", name: "队列执行", en: "EXECUTE 执行", category: "turn" },
  { id: "clock", name: "回合计时", en: "TIMER 计时", category: "turn" },
  { id: "attack", name: "攻击伤害", en: "ATTACK 攻击", category: "skill" },
  { id: "shield", name: "护盾防御", en: "SHIELD 护盾", category: "skill" },
  { id: "heal", name: "修复生命", en: "REPAIR 修复", category: "skill" },
  { id: "loop", name: "循环叠加", en: "LOOP 循环", category: "skill" },
  { id: "debug", name: "调试净化", en: "DEBUG 调试", category: "skill" },
  { id: "branch", name: "版本分支", en: "BRANCH 分支", category: "skill" },
  { id: "spark", name: "稀有增益", en: "BUFF 增益", category: "skill" },
  { id: "settings", name: "设置入口", en: "SETTINGS 设置", category: "system" },
  { id: "terminal", name: "运行终端", en: "TERMINAL 终端", category: "system" },
  { id: "sound", name: "声音开关", en: "SOUND 声音", category: "system" },
  { id: "info", name: "规则说明", en: "INFO 信息", category: "system" },
  { id: "cards", name: "卡牌图鉴", en: "COLLECTION 图鉴", category: "system" },
  { id: "eye", name: "详情预览", en: "PREVIEW 预览", category: "system" },
  { id: "download", name: "资源导出", en: "DOWNLOAD 下载", category: "system" },
  { id: "play", name: "开始对局", en: "PLAY 开始", category: "system" },
  { id: "arrow-left", name: "返回上级", en: "BACK 返回", category: "system" },
  { id: "close", name: "关闭面板", en: "CLOSE 关闭", category: "system" },
  { id: "chevron", name: "流程前进", en: "NEXT 下一步", category: "system" },
  { id: "victory", name: "胜利提示", en: "VICTORY 胜利", category: "result" },
  { id: "defeat", name: "失败提示", en: "DEFEAT 失败", category: "result" }
];

const cardData = {
  recursion: {
    name: "递归打击", type: "FUNCTION 函数卡 · 攻击", cost: 3, rarity: "稀有", id: "FN_004",
    description: "对目标造成 6 点伤害。每拥有一层「循环」，额外造成 2 点伤害；最多叠加 3 层。",
    code: "function recurse(depth) {\n  if (depth === 0) return 6;\n  return recurse(depth - 1) + 2;\n}\n// 递归深度决定最终伤害",
    flavor: "「函数再次呼唤自己，直到答案浮出水面。」", className: "function", icon: "function"
  },
  defense: {
    name: "防御协议", type: "ALGORITHM 算法卡 · 防御", cost: 2, rarity: "普通", id: "AL_012",
    description: "获得 5 点护盾，持续 1 个回合。若本回合未受攻击，则恢复 1 点算力。",
    code: "if (incomingDamage > 0) {\n  shield.absorb(5);\n} else {\n  energy.restore(1);\n}\n// 优先保证进程完整性",
    flavor: "「最好的异常，是被提前拦截的异常。」", className: "algorithm", icon: "shield"
  },
  variable: {
    name: "变量注入", type: "VARIABLE 变量卡 · 增益", cost: 1, rarity: "普通", id: "VAR_001",
    description: "声明一个临时变量，使本回合下一张函数卡的算力消耗减少 1 点。",
    code: "let discount = 1;\nnextFunction.cost -= discount;\n// 临时变量将在回合结束后回收",
    flavor: "「一个恰到好处的变量，能省下整段循环。」", className: "variable", icon: "variable"
  },
  exception: {
    name: "异常捕获", type: "ERROR 错误卡 · 控制", cost: 2, rarity: "稀有", id: "ERR_404",
    description: "抵消下一次针对你的错误效果，并从牌库抽取 1 张卡牌。",
    code: "try {\n  opponent.execute();\n} catch (error) {\n  draw(1);\n}\n// 捕获异常，不让进程中崩溃",
    flavor: "「错误不是终点，只是另一条执行路径。」", className: "error", icon: "error"
  },
  branch: {
    name: "版本分支", type: "VERSION CONTROL 版本控制卡 · 技能", cost: 2, rarity: "史诗", id: "GIT_007",
    description: "复制编译队列中的上一张卡牌，并将复制体加入相邻空槽位。",
    code: "git branch echo-play\ngit checkout echo-play\nqueue.duplicate(previousCard);\n// 从历史提交创建新的可能",
    flavor: "「不必覆盖过去，也能抵达另一种未来。」", className: "branch", icon: "branch"
  }
};

const screens = [...document.querySelectorAll(".screen")];
const dialogs = [...document.querySelectorAll("dialog")];
const toast = document.getElementById("toast");
let toastTimer;
let countdownTimer;
let currentCard = null;
let isExecuting = false;
let energy = 5;
let queueCount = 3;

function iconMarkup(id, className = "icon") {
  return `<svg class="${className}" aria-hidden="true"><use href="#i-${id}"></use></svg>`;
}

function showToast(message) {
  clearTimeout(toastTimer);
  toast.querySelector("span").textContent = message;
  toast.classList.add("is-visible");
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

function showScreen(name) {
  screens.forEach(screen => {
    const active = screen.id === `screen-${name}`;
    screen.hidden = !active;
    screen.classList.toggle("is-active", active);
  });
  document.body.dataset.currentScreen = name;
  clearInterval(countdownTimer);
  if (name === "battle") {
    resetBattlePreview();
    startCountdown();
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

function openDialog(name) {
  const dialog = document.getElementById(`${name}-dialog`);
  if (!dialog) return;
  if (name === "assets") renderIcons();
  dialog.showModal();
}

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => showScreen(button.dataset.go));
});
document.querySelectorAll("[data-open]").forEach(button => {
  button.addEventListener("click", () => openDialog(button.dataset.open));
});
document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => button.closest("dialog").close());
});
dialogs.forEach(dialog => {
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
});
document.querySelectorAll("[data-toast]").forEach(button => {
  button.addEventListener("click", () => showToast(button.dataset.toast));
});

// 设置控件真实影响玻璃模糊与动态偏好。
document.querySelectorAll(".switch").forEach(toggle => {
  toggle.addEventListener("click", () => {
    const on = toggle.getAttribute("aria-checked") !== "true";
    toggle.setAttribute("aria-checked", String(on));
    toggle.classList.toggle("is-on", on);
    if (toggle.id === "motion-switch") document.body.classList.toggle("no-motion", !on);
  });
});
const volumeRange = document.getElementById("volume-range");
volumeRange.addEventListener("input", () => {
  document.getElementById("volume-output").value = `${volumeRange.value}%`;
});
const blurRange = document.getElementById("blur-range");
blurRange.addEventListener("input", () => {
  document.documentElement.style.setProperty("--glass-blur", `${blurRange.value}px`);
  document.getElementById("blur-output").value = blurRange.value;
});

// 手牌详情：保留真实卡框，检视器直接放大当前卡牌。
document.querySelectorAll("#hand-cards .game-card[data-card]").forEach(card => {
  const hitarea = document.createElement("button");
  hitarea.className = "card-hitarea";
  hitarea.type = "button";
  hitarea.setAttribute("aria-label", card.getAttribute("aria-label"));
  card.appendChild(hitarea);
  card.addEventListener("click", () => inspectCard(card));
});

function inspectCard(card) {
  const data = cardData[card.dataset.card];
  if (!data) return;
  currentCard = card;
  const clone = card.cloneNode(true);
  clone.removeAttribute("tabindex");
  clone.removeAttribute("role");
  clone.removeAttribute("aria-label");
  clone.querySelector(".card-hitarea")?.remove();
  const holder = document.getElementById("detail-card");
  holder.replaceChildren(clone);
  document.getElementById("detail-title").textContent = data.name;
  document.getElementById("detail-type").textContent = data.type;
  document.getElementById("detail-description").textContent = data.description;
  document.getElementById("detail-code").textContent = data.code;
  document.getElementById("detail-cost").textContent = data.cost;
  document.getElementById("detail-rarity").textContent = data.rarity;
  document.getElementById("detail-id").textContent = data.id;
  document.getElementById("detail-flavor").textContent = data.flavor;
  document.getElementById("detail-queue-cost").textContent = `消耗 ${data.cost} 点算力`;
  const addButton = document.getElementById("add-to-queue");
  addButton.disabled = card.classList.contains("is-played") || queueCount >= 5;
  document.getElementById("card-detail-dialog").showModal();
}

document.getElementById("add-to-queue").addEventListener("click", () => {
  if (!currentCard) return;
  const data = cardData[currentCard.dataset.card];
  if (energy < data.cost) {
    showToast("算力不足，无法加入编译队列");
    return;
  }
  if (queueCount >= 5) {
    showToast("编译队列已满");
    return;
  }
  energy -= data.cost;
  queueCount += 1;
  currentCard.classList.add("is-played");
  currentCard.setAttribute("aria-disabled", "true");
  currentCard.querySelector(".card-hitarea").disabled = true;
  document.getElementById("energy-value").textContent = energy;
  document.getElementById("queue-count").textContent = `${queueCount} / 5`;
  document.getElementById("hand-count").textContent = document.querySelectorAll("#hand-cards .game-card[data-card]:not(.is-played)").length;

  const emptySlot = document.getElementById("queue-empty");
  const queued = document.createElement("article");
  queued.className = `queued-card ${data.className}`;
  queued.dataset.queue = String(queueCount - 1);
  queued.dataset.added = "true";
  queued.innerHTML = `<span class="queue-index">0${queueCount}</span>${iconMarkup(data.icon)}<b>${data.name}</b><small>ƒ 新加入队列</small><i class="resolve-flash"></i>`;
  if (emptySlot) emptySlot.replaceWith(queued);
  else document.getElementById("compile-flow").appendChild(queued);
  document.getElementById("card-detail-dialog").close();
  appendLog(`${data.name}已加入编译队列`);
  showToast(`${data.name}已入队 · 消耗 ${data.cost} 点算力`);
});

document.getElementById("compile-flow").addEventListener("click", event => {
  if (!event.target.closest("#queue-empty")) return;
  showToast("先点击一张手牌，再将卡牌加入编译队列");
  document.querySelector("#hand-cards .game-card[data-card]:not(.is-played) .card-hitarea")?.focus();
});

function startCountdown() {
  let seconds = 28;
  const output = document.getElementById("timer-value");
  output.textContent = String(seconds).padStart(2, "0");
  countdownTimer = setInterval(() => {
    if (isExecuting || document.querySelector("dialog[open]")) return;
    seconds = seconds <= 1 ? 28 : seconds - 1;
    output.textContent = String(seconds).padStart(2, "0");
  }, 1000);
}

function appendLog(message, warning = false) {
  const stream = document.getElementById("log-stream");
  const line = document.createElement("p");
  if (warning) line.className = "log-warning";
  const stamp = document.createElement("span");
  stamp.textContent = `04:${String(stream.children.length + 1).padStart(2, "0")}`;
  line.append(stamp, document.createTextNode(` ${message}`));
  stream.appendChild(line);
  stream.scrollTop = stream.scrollHeight;
}

const executeButton = document.getElementById("execute-button");
executeButton.addEventListener("click", executeQueue);

function executeQueue() {
  if (isExecuting) return;
  isExecuting = true;
  executeButton.disabled = true;
  executeButton.querySelector("b").textContent = "正在执行";
  document.getElementById("turn-status").textContent = "运行时正在处理队列";
  document.getElementById("turn-substatus").textContent = "按顺序执行卡牌，观察对手完整性变化";
  const phases = document.querySelectorAll(".phase-track li");
  phases.forEach(phase => phase.classList.remove("active"));
  phases[2].classList.add("active");
  const queue = [...document.querySelectorAll(".queued-card")];
  const damage = [4, 3, 4, 2, 2];
  let health = 11;

  queue.forEach((card, index) => {
    setTimeout(() => {
      queue[index - 1]?.classList.remove("is-resolving");
      queue[index - 1]?.classList.add("is-resolved");
      card.classList.add("is-resolving");
      health = Math.max(0, health - (damage[index] || 1));
      updateEnemyHealth(health);
      appendLog(`执行 ${card.querySelector("b").textContent}，目标完整性 ${health}`);
    }, index * 620);
  });

  setTimeout(() => {
    queue.at(-1)?.classList.remove("is-resolving");
    queue.at(-1)?.classList.add("is-resolved");
    isExecuting = false;
    setResult("win");
    showScreen("result");
  }, queue.length * 620 + 600);
}

function updateEnemyHealth(value) {
  document.getElementById("enemy-health").textContent = value;
  document.getElementById("enemy-health-bar").style.width = `${(value / 15) * 100}%`;
  const bits = value.toString(2).padStart(4, "0").slice(-4).split("");
  document.getElementById("enemy-binary").innerHTML = bits.map(bit => `<b>${bit}</b>`).join("");
}

function resetBattlePreview() {
  energy = 5;
  queueCount = 3;
  isExecuting = false;
  document.getElementById("energy-value").textContent = "5";
  document.getElementById("queue-count").textContent = "3 / 5";
  document.getElementById("hand-count").textContent = "5";
  document.querySelectorAll("#hand-cards .game-card[data-card]").forEach(card => {
    card.classList.remove("is-played");
    card.removeAttribute("aria-disabled");
    card.querySelector(".card-hitarea").disabled = false;
  });
  document.querySelectorAll(".queued-card").forEach(card => card.classList.remove("is-resolving", "is-resolved"));
  document.querySelectorAll(".queued-card[data-added]").forEach(card => card.remove());
  if (!document.getElementById("queue-empty")) {
    const empty = document.createElement("button");
    empty.className = "queue-empty";
    empty.id = "queue-empty";
    empty.type = "button";
    empty.setAttribute("aria-label", "从手牌选择卡牌加入队列");
    empty.innerHTML = `${iconMarkup("function")}<span>空槽位</span>`;
    document.getElementById("compile-flow").appendChild(empty);
  }
  updateEnemyHealth(11);
  executeButton.disabled = false;
  executeButton.querySelector("b").textContent = "执行队列";
  document.getElementById("turn-status").textContent = "等待编译指令";
  document.getElementById("turn-substatus").textContent = "选择手牌查看详情，或直接执行当前队列";
  const phases = document.querySelectorAll(".phase-track li");
  phases.forEach(phase => phase.classList.remove("active"));
  phases[1].classList.add("active");
}

// 空格执行仅在牌桌且没有弹层时生效，避免干扰按钮与表单。
document.addEventListener("keydown", event => {
  const activeTag = document.activeElement?.tagName;
  if (event.code === "Space" && document.body.dataset.currentScreen === "battle" && !document.querySelector("dialog[open]") && !["INPUT", "BUTTON"].includes(activeTag)) {
    event.preventDefault();
    executeQueue();
  }
});

// 胜利与失败共用组件，确保两种提示都有完整视觉状态。
document.querySelectorAll("[data-result]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-result]").forEach(item => item.classList.toggle("active", item === button));
    setResult(button.dataset.result);
  });
});

function setResult(type) {
  const win = type === "win";
  const screen = document.getElementById("screen-result");
  screen.classList.toggle("is-defeat", !win);
  document.getElementById("result-icon-use").setAttribute("href", win ? "#i-victory" : "#i-defeat");
  document.getElementById("result-code-bg").textContent = win ? "0" : "1";
  document.getElementById("result-overline").textContent = win ? "PROCESS EXIT 进程退出 · CODE 代码 0" : "PROCESS EXIT 进程退出 · CODE 代码 1";
  document.getElementById("result-title").innerHTML = win ? "编译成功<span>胜利</span>" : "编译中断<span>失败</span>";
  document.getElementById("result-description").textContent = win ? "对手进程已安全终止。你的算法经住了运行时的考验。" : "本地进程完整性归零。检查异常日志，优化牌组后重新运行。";
  document.getElementById("rank-badge").textContent = win ? "S" : "C";
  document.getElementById("stat-damage").textContent = win ? "42" : "27";
  document.getElementById("stat-cards").textContent = win ? "17" : "14";
  document.getElementById("stat-combo").textContent = win ? "05" : "03";
  document.getElementById("xp-value").textContent = win ? "+ 240 XP 经验" : "+ 80 XP 经验";
  document.getElementById("xp-bar").style.width = win ? "82%" : "77%";
  document.getElementById("reward-box").querySelector("small").textContent = win ? "NEW CARD UNLOCKED 新卡牌解锁" : "NO CARD UNLOCKED 本局未解锁卡牌";
  document.querySelectorAll("[data-result]").forEach(button => button.classList.toggle("active", button.dataset.result === type));
}

// 图标筛选与下载。
function renderIcons(filter = "all") {
  const grid = document.getElementById("icon-grid");
  const visible = icons.filter(icon => filter === "all" || icon.category === filter);
  grid.innerHTML = visible.map(icon => `
    <button class="icon-tile" type="button" data-icon="${icon.id}" data-category="${icon.category}" aria-label="下载${icon.name}图标">
      ${iconMarkup(icon.id)}
      <span><b>${icon.name}</b><small>${icon.en}</small></span>
      <i class="download-mini">${iconMarkup("download")}</i>
    </button>`).join("");
  grid.querySelectorAll(".icon-tile").forEach(tile => {
    tile.addEventListener("click", () => exportIcon(tile.dataset.icon));
  });
  const allCount = document.querySelector('[data-filter="all"] span');
  if (allCount) allCount.textContent = icons.length;
}

document.querySelectorAll("[data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-filter]").forEach(item => item.classList.toggle("active", item === button));
    renderIcons(button.dataset.filter);
  });
});

function iconSource(id) {
  const symbol = document.getElementById(`i-${id}`);
  return symbol ? symbol.innerHTML : "";
}

function downloadBlob(source, filename) {
  const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportIcon(id) {
  const item = icons.find(icon => icon.id === id);
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#78F7C5" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><title>${item.name}</title>${iconSource(id)}</svg>`;
  downloadBlob(source, `bit-deck-${id}.svg`);
  showToast(`${item.name}图标已导出`);
}

document.getElementById("export-all").addEventListener("click", () => {
  const symbols = icons.map(icon => `<symbol id="bit-${icon.id}" viewBox="0 0 24 24"><title>${icon.name}</title>${iconSource(icon.id)}</symbol>`).join("");
  const source = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="#78F7C5" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${symbols}</svg>`;
  downloadBlob(source, "bit-deck-complete-icons.svg");
  showToast(`已导出 ${icons.length} 枚统一矢量图标`);
});
