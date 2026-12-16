import { CARD_TYPES, isAttackCard } from './constants.js';

/*
 * 战报（battle log）：把快照里的“刚结算完的那张牌”翻译成一条战报记录。
 * 单机与联网快照结构一致（currentExec / lastEffect / result / players 都有），所以两边通用。
 *   kind: 'attack' | 'heal' | 'self' | 'info' | 'victory' | 'death'
 */
export function makeExecLogEntry(snapshot, seq) {
  const exec = snapshot && snapshot.currentExec;
  if (!exec || !snapshot.lastEffect) return null;
  const owner = snapshot.players.find(player => player.seatId === exec.ownerId);
  const target = exec.targetId != null
    ? snapshot.players.find(player => player.seatId === exec.targetId)
    : null;
  const type = CARD_TYPES[exec.card];

  let kind = 'self';
  if (isAttackCard(exec.card) || exec.card === 'shr') kind = exec.targetId != null ? 'attack' : 'info';
  else if (exec.card === 'reset' || exec.card === 'break') kind = 'heal';

  return {
    seq,
    round: snapshot.round || 0,
    kind,
    cardKey: exec.card,
    emoji: type ? type.emoji : '🃏',
    ownerSeatId: exec.ownerId,
    ownerName: owner ? owner.name : '玩家',
    targetSeatId: target ? target.seatId : null,
    targetName: target ? target.name : null,
    text: snapshot.lastEffect,
    isMe: exec.ownerId === snapshot.mySeatId,
  };
}

export function makeResultLogEntry(snapshot, seq) {
  if (!snapshot || !snapshot.result) return null;
  const win = snapshot.result.outcome === 'win';
  const round = snapshot.result.round || snapshot.round || 0;
  return {
    seq,
    round,
    kind: win ? 'victory' : 'death',
    cardKey: null,
    emoji: win ? '🏆' : '💀',
    ownerSeatId: snapshot.mySeatId,
    ownerName: '你',
    targetSeatId: null,
    targetName: null,
    text: win ? `对局结束：你赢了！活到第 ${round} 回合` : `对局结束：你在第 ${round} 回合被淘汰`,
    isMe: true,
  };
}
