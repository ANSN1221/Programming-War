import { INITIAL_BITS, MAX_PLAY, THINK_TIME } from '../game/constants.js';
import { buildResolveQueue } from '../game/logic.js';

/*
 * 联网驱动：与 createLocalDriver 保持同一套订阅接口，界面层无需感知单机/联网差异。
 * 对局状态完全由服务端权威维护（发牌、倒计时、出牌区、逐张结算、胜负），
 * 服务端每次变化通过 game_state 推送一份个性化快照（只有 myHand 是自己的明牌）。
 * 驱动的职责：
 *   - 把服务端快照映射成与本地驱动同结构的快照（previewQueue 由出牌区现场推导）
 *   - 选牌只是本地 UI 状态，插入 / 收回 / 立即结算发给服务端，等服务端广播新快照
 */
export function createRemoteDriver({ game, myPlayerId, getState, subscribeState, send }) {
  const listeners = new Set();
  const roomSize = game.roomSize;
  const mySeatId = game.mySeatId;
  const seats = [...(game.players || [])].sort((a, b) => a.seatId - b.seatId);

  let serverState = null;
  let selectedCardIndex = null;
  let unsubscribeState = null;
  let snapshot = null;

  function buildWaitingSnapshot() {
    return {
      roomSize,
      mode: roomSize === 4 ? 'identity' : 'classic',
      mySeatId,
      phase: 'waiting',
      round: 0,
      timeLeft: 0,
      timeLimit: THINK_TIME,
      firstSeatId: mySeatId,
      players: seats.map(player => ({
        seatId: player.seatId,
        name: player.name || '玩家',
        avatar: player.avatar || '🙂',
        kind: player.playerId === myPlayerId ? 'human' : 'remote',
        role: null,
        identity: null,
        alive: true,
        bonusCycles: 0,
        bonusDraw: 0,
        bonusHand: 0,
        discount2: false,
        bits: [...INITIAL_BITS],
        handCount: 0,
        playArea: [],
        flash: null,
        hoarder: false,
        ready: false,
        shield: false,
        loop: false,
      })),
      myHand: [],
      chat: [],
      selectedCardIndex: null,
      previewQueue: [],
      currentExec: null,
      lastEffect: null,
      roundNotice: null,
      result: null,
    };
  }

  function buildSnapshot() {
    if (!serverState) return buildWaitingSnapshot();

    const players = [...(serverState.players || [])]
      .sort((a, b) => a.seatId - b.seatId)
      .map(player => ({
        seatId: player.seatId,
        name: player.name || '玩家',
        avatar: player.avatar || '🙂',
        kind: player.seatId === mySeatId ? 'human' : 'remote',
        role: player.role || null,
        identity: player.identity || null,
        alive: Boolean(player.alive),
        bonusCycles: 0,
        bonusDraw: 0,
        bonusHand: 0,
        discount2: false,
        bits: Array.isArray(player.bits) ? [...player.bits] : [...INITIAL_BITS],
        handCount: Number.isFinite(player.handCount) ? player.handCount : 0,
        playArea: (player.playArea || []).map(item => ({ uid: item.uid, card: item.card })),
        flash: player.flash || null,
        hoarder: Boolean(player.hoarder),
        ready: Boolean(player.ready),
        shield: Boolean(player.shield),
        loop: Boolean(player.loop),
      }));
    const firstSeatId = Number.isInteger(serverState.firstSeatId) ? serverState.firstSeatId : mySeatId;

    return {
      roomSize: serverState.roomSize ?? roomSize,
      mode: serverState.mode || (roomSize === 4 ? 'identity' : 'classic'),
      mySeatId,
      phase: serverState.phase || 'waiting',
      round: serverState.round || 0,
      timeLeft: serverState.timeLeft || 0,
      timeLimit: serverState.timeLimit || THINK_TIME,
      firstSeatId,
      players,
      myHand: Array.isArray(serverState.myHand) ? [...serverState.myHand] : [],
      chat: [],
      selectedCardIndex,
      previewQueue: buildResolveQueue(players, firstSeatId).map(item => ({ ...item })),
      currentExec: serverState.currentExec ? { ...serverState.currentExec } : null,
      lastEffect: serverState.lastEffect || null,
      roundNotice: serverState.roundNotice || null,
      result: serverState.result ? { ...serverState.result } : null,
    };
  }

  function publish() {
    snapshot = buildSnapshot();
    for (const listener of [...listeners]) listener();
  }

  function findMe() {
    if (!serverState) return null;
    return (serverState.players || []).find(player => player.seatId === mySeatId) || null;
  }

  /* 状态变化后校验本地选牌是否仍然有效（回合切换、手牌变短、阵亡时清空） */
  function sanitizeSelection() {
    if (selectedCardIndex === null) return;
    if (!serverState || serverState.phase !== 'plan') {
      selectedCardIndex = null;
      return;
    }
    const me = findMe();
    const hand = serverState.myHand || [];
    if (!me || !me.alive || selectedCardIndex < 0 || selectedCardIndex >= hand.length) {
      selectedCardIndex = null;
    }
  }

  function handleState(next) {
    if (!next) return;
    serverState = next;
    sanitizeSelection();
    publish();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getSnapshot() {
    return snapshot;
  }

  /* ===== 玩家操作：本地选牌 + 向服务端发意图 ===== */

  function selectCard(index) {
    if (!serverState || serverState.phase !== 'plan') return;
    const me = findMe();
    if (!me || !me.alive || (me.playArea || []).length >= MAX_PLAY) return;
    const hand = serverState.myHand || [];
    if (!Number.isInteger(index) || index < 0 || index >= hand.length) return;
    selectedCardIndex = selectedCardIndex === index ? null : index;
    publish();
  }

  function insertCard() {
    if (!serverState || serverState.phase !== 'plan' || selectedCardIndex === null) return;
    const me = findMe();
    if (!me || !me.alive || (me.playArea || []).length >= MAX_PLAY) return;
    const handIndex = selectedCardIndex;
    if (handIndex < 0 || handIndex >= (serverState.myHand || []).length) {
      selectedCardIndex = null;
      publish();
      return;
    }
    selectedCardIndex = null;
    publish();
    send?.({ type: 'insert_card', handIndex });
  }

  function recallCard(uid) {
    if (!serverState || serverState.phase !== 'plan') return;
    const me = findMe();
    if (!me || !me.alive) return;
    if (!(me.playArea || []).some(item => item.uid === uid)) return;
    selectedCardIndex = null;
    publish();
    send?.({ type: 'recall_card', uid });
  }

  function resolveNow() {
    if (!serverState || serverState.phase !== 'plan') return;
    const me = findMe();
    if (!me || !me.alive) return;
    send?.({ type: 'resolve_now' });
  }

  function sendChat(text) {
    const content = String(text ?? '').trim();
    if (!content) return false;
    return Boolean(send?.({ type: 'chat', text: content }));
  }

  function destroy() {
    if (unsubscribeState) {
      unsubscribeState();
      unsubscribeState = null;
    }
    listeners.clear();
  }

  // 先订阅再取当前快照，避免错过创建瞬间到达的状态
  if (typeof subscribeState === 'function') {
    unsubscribeState = subscribeState(handleState);
  }
  const initial = typeof getState === 'function' ? getState() : null;
  if (initial) serverState = initial;
  snapshot = buildSnapshot();

  return {
    subscribe,
    getSnapshot,
    start: () => {},
    restart: () => {},
    destroy,
    selectCard,
    insertCard,
    recallCard,
    resolveNow,
    sendChat,
  };
}
