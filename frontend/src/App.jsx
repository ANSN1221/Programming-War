import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import MainMenu from './components/MainMenu.jsx';
import Hud from './components/Hud.jsx';
import Seat from './components/Seat.jsx';
import GameSeat from './components/GameSeat.jsx';
import CenterPanel from './components/CenterPanel.jsx';
import HandArea from './components/HandArea.jsx';
import GameOverlay from './components/GameOverlay.jsx';
import RunModal from './components/RunModal.jsx';
import RulesModal from './components/RulesModal.jsx';
import BattleLogModal from './components/BattleLogModal.jsx';
import GameGuide from './components/GameGuide.jsx';
import { IconSprite } from './theme/Icon.jsx';
import { THEME_LABELS, NEXT_THEME, applyTheme, loadTheme, saveTheme } from './theme/themes.js';
import ChatBox from './components/ChatBox.jsx';
import { isOfflineHosting } from './net/lobbyChat.js';
import { createLocalDriver } from './drivers/localDriver.js';
import { createRemoteDriver } from './drivers/remoteDriver.js';
import { createFxEngine } from './fx/fxEngine.js';
import { SFX } from './fx/sound.js';
import {
  CARD_TYPES,
  ROLE_KEYS,
  ROLES,
  RUN_AFFIXES,
  RUN_STAGES,
  SPEED_OPTIONS,
  THINK_TIME,
  THINK_TIME_OPTIONS,
  applyRunUpgrade,
  emptyRunMods,
  isAttackCard,
  normalizeRole,
  rollRunAffixes,
  rollRunUpgrades,
  runModsSummary,
} from './game/constants.js';
import { previewCardEffect } from './game/logic.js';
import { AI_LEVELS, AI_LEVEL_LABELS, loadAiLevel, saveAiLevel } from './game/ai.js';
import { loadStats, recordResult, saveStats } from './game/stats.js';
import { makeExecLogEntry, makeResultLogEntry } from './game/log.js';
import { useLobbyChat } from './net/lobbyChat.js';
import { loadPlayerName, normalizeName, savePlayerName } from './net/identity.js';
import { buildMemberSeats, createSeats, fillWithBots, getSeatPosition } from './rooms.js';

const noopSubscribe = () => () => {};
const getNullSnapshot = () => null;

function createFxSeen() {
  return {
    round: 0,
    timeLeft: null,
    revealKey: null,
    effectKey: null,
    alive: null,
    botCounts: null,
    resultShown: false,
  };
}

/* 座位面板中心相对特效画布的坐标，用于发射攻击光束、回血粒子等 */
function getPanelCenter(canvas, seatId) {
  if (!canvas) return null;
  const table = canvas.closest('.table');
  const panel = table?.querySelector(`.player-panel[data-seat-id="${seatId}"]`);
  if (!panel) return null;
  const pr = panel.getBoundingClientRect();
  const cr = canvas.getBoundingClientRect();
  if (pr.width === 0) return null;
  return {
    x: pr.left - cr.left + pr.width / 2,
    y: pr.top - cr.top + pr.height / 2,
  };
}

/* 交换卡结算后，出牌人是不是回血了（用当前快照里 flash 判断） */
function owner0IsHealed(snapshot, exec) {
  const owner = snapshot.players.find(player => player.seatId === exec.ownerId);
  return owner?.flash === 'heal';
}

/* 单机思考时间：15 / 20 / 30 秒，存 localStorage['bw_think_time'] */
function loadThinkTime() {
  try {
    const n = Number(localStorage.getItem('bw_think_time'));
    return THINK_TIME_OPTIONS.includes(n) ? n : THINK_TIME;
  } catch {
    return THINK_TIME;
  }
}

/* 结算播放倍速：1× / 2× / 3×，存 localStorage['bw_speed'] */
function loadSpeed() {
  try {
    const n = Number(localStorage.getItem('bw_speed'));
    return SPEED_OPTIONS.includes(n) ? n : 1;
  } catch {
    return 1;
  }
}

/* 单机可选程序语言：'random' 或某个角色 key，存 localStorage['bw_role'] */
function loadRole() {
  try {
    const saved = localStorage.getItem('bw_role');
    return saved === 'random' || normalizeRole(saved) ? saved : 'random';
  } catch {
    return 'random';
  }
}

/* 音效开关，存 localStorage['bw_muted'] */
function loadMuted() {
  try {
    return localStorage.getItem('bw_muted') === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [phase, setPhase] = useState('menu'); // menu | matching | game
  const [roomSize, setRoomSize] = useState(null);
  const [seats, setSeats] = useState([]);
  const [driver, setDriver] = useState(null);
  const [isOnlineGame, setIsOnlineGame] = useState(false);
  const [playerName, setPlayerName] = useState(loadPlayerName);
  // 首次进入自动弹出「新手引导」（看完一次后记在 localStorage，之后只在菜单/对局里点按钮打开）
  const [guideSeen, setGuideSeen] = useState(() => {
    try {
      return localStorage.getItem('bw_guide_seen') === '1';
    } catch {
      return true;
    }
  });
  const [showRules, setShowRules] = useState(() => !guideSeen);
  // 对局内分步引导：第一次进入对局时出现一次（手牌 → ＋ → 结算），看完记 localStorage
  const [gameGuideDone, setGameGuideDone] = useState(() => {
    try {
      return localStorage.getItem('bw_ingame_guide_seen') === '1';
    } catch {
      return true;
    }
  });
  // 三套主题：经典牌桌 / 液态玻璃 / 代码终端，存 localStorage['bw_theme']（与旧版一致）
  const [theme, setTheme] = useState(loadTheme);
  // 单机机器人难度：easy 简单 / normal 普通 / hard 困难，存 localStorage['bw_ai_level']
  const [aiLevel, setAiLevel] = useState(loadAiLevel);
  // 本地战绩：总局数 / 胜场 / 当前连胜 / 最佳连胜 / 最近几局，存 localStorage['bw_stats']
  const [stats, setStats] = useState(loadStats);
  const resultRecordedRef = useRef(false);
  // 单机思考时间（秒）与结算倍速、音效开关
  const [thinkTime, setThinkTime] = useState(loadThinkTime);
  const [role, setRole] = useState(loadRole);
  const [speed, setSpeed] = useState(loadSpeed);
  const [muted, setMuted] = useState(loadMuted);
  // 本局战报（每一张牌的结算结果 + 最终结果），点「📜 战报」可回看
  const [battleLog, setBattleLog] = useState([]);
  const [showLog, setShowLog] = useState(false);
  const logSeqRef = useRef(0);
  // 刷机模式（单机肉鸽）：null 表示不在刷机模式
  const [run, setRun] = useState(null);

  // GitHub Pages 等静态托管没有后端，只提供单机玩法（不建 WebSocket 连接）
  const offlineOnly = isOfflineHosting();
  // 菜单页也保持连接，用于实时展示三个固定房间的等待玩家与满员状态；匹配/联网对局期间继续复用
  const lobby = useLobbyChat(
    phase === 'menu' || phase === 'matching' || (phase === 'game' && isOnlineGame),
    roomSize,
    playerName,
  );

  const canvasRef = useRef(null);
  const fxRef = useRef(null);
  const fxSeenRef = useRef(createFxSeen());

  const snapshot = useSyncExternalStore(
    driver ? driver.subscribe : noopSubscribe,
    driver ? driver.getSnapshot : getNullSnapshot,
  );

  /* 服务端人数凑满下发 game_start：交给联网驱动接管，进入对局界面（发牌由服务端 game_state 推送） */
  useEffect(() => {
    if (phase !== 'matching' || !lobby.game) return;
    const remoteDriver = createRemoteDriver({
      game: lobby.game,
      myPlayerId: lobby.myPlayerId,
      getState: lobby.getGameState,
      subscribeState: lobby.subscribeGameState,
      send: lobby.sendAction,
    });
    fxSeenRef.current = createFxSeen();
    resultRecordedRef.current = false;
    logSeqRef.current = 0;
    setBattleLog([]);
    setDriver(remoteDriver);
    setIsOnlineGame(true);
    setPhase('game');
  }, [phase, lobby.game, lobby.myPlayerId]);

  useEffect(() => {
    return () => {
      driver?.destroy();
    };
  }, [driver]);

  /* 对局阶段挂载特效画布引擎，退出对局时销毁 */
  useEffect(() => {
    if (phase !== 'game') return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const engine = createFxEngine(canvas);
    fxRef.current = engine;
    return () => {
      engine.destroy();
      fxRef.current = null;
    };
  }, [phase]);

  /* 监听快照变化，把结算事件翻译成粒子特效与音效 */
  useEffect(() => {
    if (phase !== 'game' || !snapshot) {
      fxSeenRef.current = createFxSeen();
      return;
    }
    const seen = fxSeenRef.current;
    const engine = fxRef.current;
    const canvas = canvasRef.current;

    // 新回合：发牌与回合开始
    if (snapshot.round !== seen.round) {
      if (snapshot.round > 0 && snapshot.phase === 'plan') {
        SFX.draw();
        SFX.roundStart();
      }
      seen.round = snapshot.round;
      seen.timeLeft = null;
      seen.revealKey = null;
      seen.effectKey = null;
      seen.alive = new Set(snapshot.players.filter(player => player.alive).map(player => player.seatId));
      seen.botCounts = new Map();
      seen.resultShown = false;
    }

    if (snapshot.phase === 'plan') {
      // 机器人插入卡牌音效（玩家自己插入的音效在点击处理里播放）
      if (!seen.botCounts) seen.botCounts = new Map();
      for (const player of snapshot.players) {
        if (player.seatId === snapshot.mySeatId) continue;
        const prevCount = seen.botCounts.get(player.seatId) || 0;
        if (player.playArea.length > prevCount) SFX.insert();
        seen.botCounts.set(player.seatId, player.playArea.length);
      }
      // 倒计时最后 3 秒滴答
      if (snapshot.timeLeft !== seen.timeLeft) {
        if (snapshot.timeLeft > 0 && snapshot.timeLeft <= 3 && snapshot.timeLeft < snapshot.timeLimit) {
          SFX.tick();
        }
        seen.timeLeft = snapshot.timeLeft;
      }
    }

    // 揭示当前卡牌
    if (snapshot.phase === 'resolve' && snapshot.currentExec && !snapshot.lastEffect) {
      const revealKey = `${snapshot.round}-${snapshot.currentExec.qIndex}-${snapshot.currentExec.uid}`;
      if (revealKey !== seen.revealKey) {
        seen.revealKey = revealKey;
        SFX.reveal();
      }
    }

    // 卡牌结算生效：攻击光束 / 回血 + 号 / 翻转爆发
    if (snapshot.phase === 'resolve' && snapshot.currentExec && snapshot.lastEffect) {
      const exec = snapshot.currentExec;
      const effectKey = `${snapshot.round}-${exec.qIndex}-${exec.uid}-${snapshot.lastEffect}`;
      if (effectKey !== seen.effectKey) {
        seen.effectKey = effectKey;
        const fromPos = getPanelCenter(canvas, exec.ownerId);
        // 战报：记下这张牌的结算播报（单机与联网快照通用）
        const logEntry = makeExecLogEntry(snapshot, ++logSeqRef.current);
        if (logEntry) setBattleLog(prev => [...prev.slice(-199), logEntry]);

        if (exec.card === 'shr') {
          if (exec.targetId != null) {
            const toPos = getPanelCenter(canvas, exec.targetId);
            if (fromPos && toPos) {
              engine?.attackBeam(fromPos, toPos, {
                color: '#14b8a6',
                core: '#5eead4',
                arrowColor: '#ccfbf1',
                sparkA: '#99f6e4',
                sparkB: '#fca5a5',
              });
            }
            SFX.attack();
            const target = snapshot.players.find(player => player.seatId === exec.targetId);
            if (target?.flash === 'hurt') SFX.hurt();
          } else {
            SFX.invalid();
          }
        } else if (exec.card === 'swap') {
          if (fromPos) engine?.flipBurst(fromPos, owner0IsHealed(snapshot, exec));
          if (owner0IsHealed(snapshot, exec)) SFX.flipUp();
          else SFX.flipDown();
        } else if (exec.card === 'break') {
          if (fromPos) engine?.healPlus(fromPos);
          SFX.heal();
        } else if (exec.card === 'loop') {
          SFX.flipDown();
        } else if (exec.card === 'copy') {
          SFX.insert();
        } else if (isAttackCard(exec.card)) {
          if (exec.targetId != null) {
            const toPos = getPanelCenter(canvas, exec.targetId);
            if (fromPos && toPos) {
              if (exec.card === 'prevAttack') {
                engine?.attackBeam(fromPos, toPos, {
                  color: '#f97316',
                  core: '#fb923c',
                  arrowColor: '#ffedd5',
                  sparkA: '#fdba74',
                  sparkB: '#fca5a5',
                });
              } else {
                engine?.attackBeam(fromPos, toPos);
              }
            }
            SFX.attack();
            const target = snapshot.players.find(player => player.seatId === exec.targetId);
            if (target?.flash === 'hurt') SFX.hurt();
          } else {
            SFX.invalid();
          }
        } else if (exec.card === 'reset') {
          if (fromPos) engine?.healPlus(fromPos);
          SFX.heal();
        } else if (exec.card === 'flip') {
          const owner = snapshot.players.find(player => player.seatId === exec.ownerId);
          const up = owner?.flash === 'heal';
          if (fromPos) engine?.flipBurst(fromPos, up);
          if (up) SFX.flipUp();
          else SFX.flipDown();
        }
      }
    }

    // 玩家被淘汰
    if (seen.alive) {
      for (const player of snapshot.players) {
        if (!player.alive && seen.alive.has(player.seatId)) {
          seen.alive.delete(player.seatId);
          setTimeout(() => SFX.death(), 120);
        }
      }
    }

    // 结算胜负
    if (snapshot.result) {
      if (!seen.resultShown) {
        seen.resultShown = true;
        const outcome = snapshot.result.outcome;
        const resultEntry = makeResultLogEntry(snapshot, ++logSeqRef.current);
        if (resultEntry) setBattleLog(prev => [...prev.slice(-199), resultEntry]);
        setTimeout(() => (outcome === 'win' ? SFX.win() : SFX.lose()), 260);
      }
    } else if (seen.resultShown) {
      seen.resultShown = false;
    }
  }, [snapshot, phase]);

  function handleRename(rawName) {
    const next = normalizeName(rawName);
    if (!next) return false;
    SFX.resume();
    SFX.click();
    setPlayerName(next);
    savePlayerName(next);
    return true;
  }

  function handleChooseRoom(size, rawName) {
    SFX.resume();
    SFX.click();
    const finalName = normalizeName(rawName) || playerName;
    setPlayerName(finalName);
    savePlayerName(finalName);
    setRoomSize(size);
    setSeats(createSeats(size, finalName));
    setIsOnlineGame(false);
    setPhase('matching');
  }

  function handleFillBots() {
    SFX.resume();
    SFX.click();
    const botSeats = fillWithBots(seats);
    // 单机对局只带入自己发过的消息，避免把匹配房间里其他玩家的消息误算成自己的
    const ownChat = lobby.messages.filter(msg =>
      lobby.myPlayerId ? msg.playerId === lobby.myPlayerId : msg.seatId === null || msg.seatId === undefined,
    );
    // 空位全部由本地机器人补齐 → 单机驱动；匹配到真人时由 game_start 分支改用联网驱动
    const localDriver = createLocalDriver({
      seats: botSeats,
      thinkTime,
      chat: ownChat,
      aiLevel,
      speed,
      role,
    });
    localDriver.start();
    fxSeenRef.current = createFxSeen();
    resultRecordedRef.current = false;
    resetBattleLog();
    setSeats(botSeats);
    setIsOnlineGame(false);
    setDriver(localDriver);
    setPhase('game');
  }

  function handleBackToMenu() {
    SFX.click();
    driver?.destroy();
    setDriver(null);
    setIsOnlineGame(false);
    setRun(null);
    setPhase('menu');
    setRoomSize(null);
    setSeats([]);
    resetBattleLog();
  }

  /* ===== 刷机模式（单机肉鸽 5 关） ===== */
  function beginRunStage(stageIndex, mods, runRole, affixes) {
    const stage = RUN_STAGES[stageIndex];
    const affix = affixes?.[stageIndex] || 'none';
    const finalName = normalizeName(playerName) || playerName;
    const baseSeats = createSeats(stage.size, finalName);
    const botSeats = fillWithBots(baseSeats);
    const localDriver = createLocalDriver({
      seats: botSeats,
      thinkTime,
      chat: [],
      aiLevel: stage.aiLevel,
      speed,
      role: runRole,
      mods,
      affix,
    });
    localDriver.start();
    fxSeenRef.current = createFxSeen();
    resultRecordedRef.current = false;
    resetBattleLog();
    setPlayerName(finalName);
    savePlayerName(finalName);
    setRoomSize(stage.size);
    setSeats(botSeats);
    setIsOnlineGame(false);
    setDriver(localDriver);
    setRun({ active: true, stageIndex, mods, role: runRole, status: 'playing', choices: [], affixes });
    setPhase('game');
  }

  function handleStartRun() {
    SFX.resume();
    SFX.click();
    beginRunStage(0, emptyRunMods(), normalizeRole(role) || 'random', rollRunAffixes());
  }

  function handlePickRunUpgrade(key) {
    SFX.click();
    if (!run) return;
    beginRunStage(run.stageIndex + 1, applyRunUpgrade(run.mods, key), run.role, run.affixes);
  }

  function handleRestartRun() {
    SFX.resume();
    SFX.click();
    beginRunStage(0, emptyRunMods(), run?.role || normalizeRole(role) || 'random', rollRunAffixes());
  }

  function handleRestart() {
    SFX.resume();
    SFX.click();
    fxSeenRef.current = createFxSeen();
    resultRecordedRef.current = false;
    resetBattleLog();
    driver?.restart();
  }

  function handlePickAiLevel(level) {
    SFX.click();
    setAiLevel(level);
    saveAiLevel(level);
  }

  function handlePickThinkTime(sec) {
    SFX.click();
    setThinkTime(sec);
    try {
      localStorage.setItem('bw_think_time', String(sec));
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  function handlePickRole(nextRole) {
    SFX.click();
    const value = nextRole === 'random' || normalizeRole(nextRole) ? nextRole : 'random';
    setRole(value);
    try {
      localStorage.setItem('bw_role', value);
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  function handleCycleSpeed() {
    SFX.click();
    setSpeed(prev => SPEED_OPTIONS[(SPEED_OPTIONS.indexOf(prev) + 1) % SPEED_OPTIONS.length]);
  }

  function handleToggleMute() {
    setMuted(prev => !prev);
  }

  function handleOpenLog() {
    SFX.resume();
    SFX.click();
    setShowLog(true);
  }

  function handleCloseLog() {
    SFX.click();
    setShowLog(false);
  }

  function resetBattleLog() {
    logSeqRef.current = 0;
    setBattleLog([]);
    setShowLog(false);
  }

  /* 刷机模式：本关分出胜负后进入 插件三选一 / 失败 / 通关 */
  useEffect(() => {
    if (!run || !run.active || run.status !== 'playing') return;
    if (phase !== 'game' || !snapshot || snapshot.phase !== 'over' || !snapshot.result) return;
    const won = snapshot.result.outcome === 'win';
    const last = run.stageIndex >= RUN_STAGES.length - 1;
    if (!won) {
      setRun(prev => (prev ? { ...prev, status: 'lost' } : prev));
    } else if (last) {
      setRun(prev => (prev ? { ...prev, status: 'won' } : prev));
    } else {
      setRun(prev => (prev ? { ...prev, status: 'reward', choices: rollRunUpgrades(prev.mods) } : prev));
    }
  }, [phase, snapshot, run]);

  /* 对局结束：把本局结果记入本地战绩（每局只记一次；再来一局/退出重进会重置标记） */
  useEffect(() => {
    if (phase !== 'game' || !snapshot || snapshot.phase !== 'over' || !snapshot.result) return;
    if (resultRecordedRef.current) return;
    resultRecordedRef.current = true;
    setStats(prev => {
      const next = recordResult(prev, {
        outcome: snapshot.result.outcome,
        round: snapshot.result.round || snapshot.round,
        roomSize: snapshot.roomSize,
      });
      saveStats(next);
      return next;
    });
  }, [phase, snapshot]);

  function handleSelectCard(index) {
    if (!driver) return;
    driver.selectCard(index);
    SFX.select();
  }

  function handleInsertCard() {
    if (!driver) return;
    const before = driver.getSnapshot()?.myHand.length;
    driver.insertCard();
    const after = driver.getSnapshot()?.myHand.length;
    if (before !== undefined && after !== undefined && after < before) SFX.insert();
  }

  function handleRecallCard(uid) {
    if (!driver) return;
    driver.recallCard(uid);
    SFX.recall();
  }

  function handleResolveNow() {
    if (!driver) return;
    SFX.click();
    driver.resolveNow();
  }

  function handleOpenRules() {
    SFX.resume();
    SFX.click();
    setShowRules(true);
  }

  function handleCloseRules() {
    SFX.click();
    setShowRules(false);
    if (!guideSeen) {
      setGuideSeen(true);
      try {
        localStorage.setItem('bw_guide_seen', '1');
      } catch {
        /* 隐私模式下忽略 */
      }
    }
  }

  /* 音效开关：同步给 SFX 并记住选择 */
  useEffect(() => {
    SFX.setMuted(muted);
    try {
      localStorage.setItem('bw_muted', muted ? '1' : '0');
    } catch {
      /* 隐私模式下忽略 */
    }
  }, [muted]);

  /* 倍速：驱动支持才生效（单机驱动有 setSpeed，联网驱动由服务端节奏决定） */
  useEffect(() => {
    if (driver && typeof driver.setSpeed === 'function') driver.setSpeed(speed);
    try {
      localStorage.setItem('bw_speed', String(speed));
    } catch {
      /* 隐私模式下忽略 */
    }
  }, [driver, speed]);

  const handleFinishGameGuide = useCallback(() => {
    setGameGuideDone(true);
    try {
      localStorage.setItem('bw_ingame_guide_seen', '1');
    } catch {
      /* 隐私模式下忽略 */
    }
  }, []);

  function handleCycleTheme() {
    SFX.click();
    setTheme(prev => NEXT_THEME[prev] || 'classic');
  }

  /* 主题类挂在 body 上（body.theme-classic / theme-glass / theme-code），并写入 localStorage */
  useEffect(() => {
    applyTheme(theme);
    saveTheme(theme);
  }, [theme]);

  /*
   * 聊天发送：
   * - 对局中交给驱动（单机驱动只追加本地消息；将来联网驱动发给服务端广播）
   * - 匹配阶段交给房间聊天连接（在线走服务端广播，后端不在线时本地回显）
   */
  function handleSendChat(rawText) {
    const content = rawText.trim();
    if (!content) return;
    SFX.resume();
    SFX.click();
    if (phase === 'game' && isOnlineGame) {
      lobby.send(content);
      return;
    }
    if (phase === 'game' && driver) {
      driver.sendChat(content);
      return;
    }
    lobby.send(content);
  }

  const firstPlayerName = snapshot?.players.find(
    player => player.seatId === snapshot.firstSeatId,
  )?.name;
  const myGamePlayer = snapshot?.players.find(player => player.seatId === snapshot.mySeatId);
  const myReady = Boolean(myGamePlayer?.ready);

  const onlineMatching = phase === 'matching' && lobby.status === 'online' && Boolean(lobby.myPlayerId);
  const matchingSeats = onlineMatching
    ? buildMemberSeats(roomSize, lobby.members, lobby.myPlayerId, playerName)
    : seats;
  const matchingReadyCount = matchingSeats.filter(seat => seat.kind !== 'empty').length;

  const onlineGame = phase === 'game' && isOnlineGame;
  const showRoom = phase === 'matching' || (phase === 'game' && Boolean(snapshot && driver));
  const chatMessages = phase === 'game' && snapshot && !isOnlineGame ? snapshot.chat : lobby.messages;
  const chatMySeatId = phase === 'game' && snapshot && !isOnlineGame ? snapshot.mySeatId : null;
  const chatMyPlayerId = phase === 'matching' || onlineGame ? lobby.myPlayerId : null;
  const chatStatus = phase === 'matching' || onlineGame ? lobby.status : null;
  const chatMemberCount = phase === 'matching' || onlineGame ? lobby.members.length : 0;

  // 选中手牌后的“这一下会发生什么”预览（高亮目标座位 + 提示行文案）
  const selKey = snapshot && snapshot.phase === 'plan'
    && snapshot.selectedCardIndex !== null && snapshot.selectedCardIndex !== undefined
    ? snapshot.myHand[snapshot.selectedCardIndex]
    : null;
  const selectionPreview = snapshot && selKey
    ? previewCardEffect(snapshot.players, snapshot.mySeatId, selKey)
    : null;

  return (
    <div className={`app app--${phase}`}>
      <IconSprite />
      {phase === 'menu' && (
        <MainMenu
          playerName={playerName}
          rooms={lobby.rooms}
          onRename={handleRename}
          onChooseRoom={handleChooseRoom}
          onOpenRules={handleOpenRules}
          theme={theme}
          onCycleTheme={handleCycleTheme}
          onStartRun={handleStartRun}
          stats={stats}
          offlineOnly={offlineOnly}
        />
      )}

      {showRoom && (
        <div className="room-layout">
          <div className="room-main">
            {phase === 'matching' && (
              <>
                <Hud mode="matching" roomSize={roomSize} readyCount={matchingReadyCount} total={seats.length} />

                <div className="table table--matching">
                  {matchingSeats.map(seat => (
                    <Seat key={seat.id} seat={seat} />
                  ))}

                  <div className="center-panel center-panel--matching">
                    <div className="center-box center-box--matching">
                      {lobby.error ? (
                        <>
                          <div className="center-emoji">🔒</div>
                          <div className="center-title">{lobby.error}</div>
                          <div className="center-desc">请返回主菜单选择其他房间，或稍后再试</div>
                        </>
                      ) : (
                        <>
                          <div className="center-emoji">🔍</div>
                          <div className="center-title">正在匹配对手…</div>
                          <div className="center-desc">
                            {roomSize} 人房 · 已就绪 {matchingReadyCount}/{seats.length}
                            <br />
                            补齐机器人可直接开局
                            {offlineOnly && (
                              <>
                                <br />
                                当前是离线版页面，真人匹配不可用：直接点下方「🤖 进入单机模式」开局
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="hand-area">
                  <div className="hand-label">🎴 你的手牌</div>
                  <div className="empty-hint">进入对局后，发到的手牌会显示在这里</div>
                </div>

                <div className="footer">
                  <span className="ai-level" role="group" aria-label="单机思考时间">
                    ⏱️ 思考时间
                    {THINK_TIME_OPTIONS.map(sec => (
                      <button
                        key={sec}
                        type="button"
                        className={`ai-level-btn${thinkTime === sec ? ' on' : ''}`}
                        aria-pressed={thinkTime === sec}
                        title="仅单机模式生效；联网对局由服务端统一下发"
                        onClick={() => handlePickThinkTime(sec)}
                      >
                        {sec} 秒
                      </button>
                    ))}
                  </span>
                  <span className="ai-level" role="group" aria-label="单机机器人难度">
                    🤖 难度
                    {AI_LEVELS.map(level => (
                      <button
                        key={level}
                        type="button"
                        className={`ai-level-btn${aiLevel === level ? ' on' : ''}`}
                        aria-pressed={aiLevel === level}
                        title={level === 'easy' ? '简单：机器人随机出牌' : level === 'normal' ? '普通：机器人会挑最优的牌' : '困难：机器人会算两步、会收残血'}
                        onClick={() => handlePickAiLevel(level)}
                      >
                        {AI_LEVEL_LABELS[level]}
                      </button>
                    ))}
                  </span>
                  <span className="ai-level" role="group" aria-label="单机程序语言">
                    💻 语言
                    <select
                      className="role-select"
                      value={role}
                      aria-label="单机程序语言（每局一个被动技能）"
                      title="仅单机模式生效；联网对局由服务端随机分配。悬停选项可看被动说明"
                      onChange={event => handlePickRole(event.target.value)}
                    >
                      <option value="random">🎲 随机</option>
                      {ROLE_KEYS.map(key => (
                        <option key={key} value={key}>
                          {ROLES[key].emoji} {ROLES[key].short} —— {ROLES[key].desc}
                        </option>
                      ))}
                    </select>
                  </span>
                  <button type="button" className="btn primary" onClick={handleFillBots}>
                    🤖 进入单机模式
                  </button>
                  <button type="button" className="btn" onClick={handleBackToMenu}>
                    取消匹配
                  </button>
                </div>
              </>
            )}

            {phase === 'game' && snapshot && driver && (
              <>
                <Hud mode="game" snapshot={snapshot} />
                {run && run.active && (() => {
                  const idx = Math.min(run.stageIndex, RUN_STAGES.length - 1);
                  const affix = RUN_AFFIXES[run.affixes?.[idx] || 'none'] || RUN_AFFIXES.none;
                  return (
                    <div className="run-banner" role="status">
                      🛠 刷机模式 · 第 {idx + 1}/{RUN_STAGES.length} 关「{RUN_STAGES[idx].name}」 · {affix.emoji} 环境：{affix.name}（{affix.desc}） · 插件：{runModsSummary(run.mods)}
                    </div>
                  );
                })()}

                <div className={`table table--seats-${snapshot.roomSize}`}>
                  {snapshot.players.map(player => (
                    <GameSeat
                      key={player.seatId}
                      player={player}
                      position={getSeatPosition(snapshot.roomSize, snapshot.mySeatId, player.seatId)}
                      isMe={player.seatId === snapshot.mySeatId}
                      snapshot={snapshot}
                      onRecall={handleRecallCard}
                      onInsert={handleInsertCard}
                      preview={selectionPreview}
                    />
                  ))}

                  <canvas ref={canvasRef} className="fx-canvas" aria-hidden="true" />
                  {snapshot.roundNotice && snapshot.phase === 'plan' && (
                    <div className="round-notice" role="status">{snapshot.roundNotice}</div>
                  )}
                  <CenterPanel snapshot={snapshot} />
                  {!(run && run.active) && (
                    <GameOverlay
                      snapshot={snapshot}
                      canRestart={!isOnlineGame}
                      onRestart={handleRestart}
                      onExit={handleBackToMenu}
                      stats={stats}
                    />
                  )}
                </div>

                <HandArea snapshot={snapshot} onSelectCard={handleSelectCard} theme={theme} />

                <div className="footer">
                  {snapshot.phase === 'plan' && !(snapshot.mode === 'identity' && myGamePlayer && !myGamePlayer.alive) && (
                    <button type="button" className="btn primary" onClick={handleResolveNow} disabled={myReady}>
                      {myReady ? '⏳ 等待其他玩家…' : '⚡ 立即结算'}
                    </button>
                  )}
                  <button type="button" className="btn" onClick={handleOpenRules}>
                    📖 规则
                  </button>
                  <button type="button" className="btn" onClick={handleOpenLog} title="回看本局每一张牌的结算结果">
                    📜 战报
                  </button>
                  {!isOnlineGame && (
                    <button
                      type="button"
                      className="btn"
                      onClick={handleCycleSpeed}
                      title="结算播放倍速（仅单机）：1× / 2× / 3×，点一下切换"
                    >
                      ⏩ {speed}×
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    onClick={handleToggleMute}
                    aria-label={muted ? '开启音效' : '关闭音效'}
                    title={muted ? '音效已关，点击开启' : '音效已开，点击静音'}
                  >
                    {muted ? '🔇' : '🔊'}
                  </button>
                  <button
                    type="button"
                    className="btn theme-btn"
                    onClick={handleCycleTheme}
                    title="切换主题：经典牌桌 / 代码终端 / 液态玻璃"
                  >
                    🎨 {THEME_LABELS[theme]}
                  </button>
                  {snapshot.phase !== 'over' && (
                    <button type="button" className="btn danger" onClick={handleBackToMenu}>
                      退出对局
                    </button>
                  )}
                  <span className="footer-hint">
                    {snapshot.phase === 'waiting' && '已进入对局，等待发牌…'}
                    {snapshot.phase === 'plan' && (() => {
                      if (snapshot.mode === 'identity' && myGamePlayer && !myGamePlayer.alive) {
                        return '你已出局，正在观战：剩下的玩家会自动出牌并结算，分出胜负后公布所有身份';
                      }
                      const selType = selKey ? CARD_TYPES[selKey] : null;
                      if (selType && selectionPreview) {
                        return `已选 ${selType.emoji} ${selType.name}：${selectionPreview.text} → 点「＋」插入`;
                      }
                      return `本回合先手：${firstPlayerName} · 先点手牌，再点「＋」插入`;
                    })()}
                    {snapshot.phase === 'resolve' && '逐张结算中…'}
                    {snapshot.phase === 'over' && '对局结束，可再来一局或退出对局'}
                  </span>
                </div>

                {!gameGuideDone && snapshot.phase !== 'over' && (
                  <GameGuide snapshot={snapshot} onFinish={handleFinishGameGuide} />
                )}
              </>
            )}
          </div>

          <ChatBox
            messages={chatMessages}
            mySeatId={chatMySeatId}
            myPlayerId={chatMyPlayerId}
            status={chatStatus}
            memberCount={chatMemberCount}
            onSend={handleSendChat}
          />
        </div>
      )}

      <RunModal
        run={run}
        onPickUpgrade={handlePickRunUpgrade}
        onRestartRun={handleRestartRun}
        onExit={handleBackToMenu}
      />
      {showRules && <RulesModal onClose={handleCloseRules} firstTime={!guideSeen} />}
      {showLog && <BattleLogModal entries={battleLog} onClose={handleCloseLog} />}
    </div>
  );
}
