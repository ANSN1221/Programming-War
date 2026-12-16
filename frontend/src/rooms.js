export const ROOMS = [
  { size: 2, desc: '你 + 1 名对手' },
  { size: 3, desc: '你 + 2 名对手' },
  { size: 4, desc: '你 + 3 名对手' },
];

/* 座位按顺时针排布：自己永远在下方，其余位置随房间人数裁减 */
export const SEAT_LAYOUTS = {
  2: ['bottom', 'top'],
  3: ['bottom', 'left', 'right'],
  4: ['bottom', 'left', 'top', 'right'],
};

/* 机器人身份与座位方位无关：具体座位由驱动在开局时分配（单机随机、联网由服务端下发） */
const BOT_ROSTER = [
  { name: '机器人 A', avatar: '🤖' },
  { name: '机器人 B', avatar: '👾' },
  { name: '机器人 C', avatar: '🐱' },
];

export function createSeats(size, playerName = '你') {
  return SEAT_LAYOUTS[size].map((position, index) => {
    if (index === 0) {
      return { id: index, position, kind: 'human', name: playerName, avatar: '😎' };
    }
    return { id: index, position, kind: 'empty', name: '', avatar: '' };
  });
}

/*
 * 匹配阶段的实际座位展示：联网时按房间成员渲染（自己固定在下方，其余顺时针排布），
 * 离线/本地模式回退到 createSeats 生成的“自己 + 空位”。
 */
export function buildMemberSeats(size, members, myPlayerId, fallbackName = '你') {
  if (!SEAT_LAYOUTS[size]) return [];
  const list = Array.isArray(members) ? members : [];
  const me = list.find(member => member.id === myPlayerId) || { name: fallbackName, avatar: '😎' };
  const ordered = [me, ...list.filter(member => member.id !== myPlayerId)];

  return SEAT_LAYOUTS[size].map((position, index) => {
    const member = ordered[index];
    if (!member) return { id: index, position, kind: 'empty', name: '', avatar: '' };
    return {
      id: index,
      position,
      kind: 'human',
      name: member.name || fallbackName,
      avatar: member.avatar || '😎',
    };
  });
}

/* 相对视角：把 mySeatId 放到下方，其余玩家按顺时针依次排布 */
export function getSeatPosition(total, mySeatId, seatId) {
  const offset = (((seatId - mySeatId) % total) + total) % total;
  return SEAT_LAYOUTS[total][offset];
}

export function fillWithBots(seats) {
  let botIndex = 0;
  return seats.map(seat => {
    if (seat.kind !== 'empty') return seat;
    const bot = BOT_ROSTER[botIndex % BOT_ROSTER.length];
    botIndex += 1;
    return { ...seat, kind: 'bot', name: bot.name, avatar: bot.avatar };
  });
}
