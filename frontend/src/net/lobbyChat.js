import { useEffect, useRef, useState } from 'react';
import { CHAT_MAX_LENGTH, CHAT_MAX_MESSAGES } from '../game/constants.js';

const DEFAULT_WS_PORT = 8080;

/*
 * 房间服务地址：
 * - http(s) 页面走同源 /ws：开发/预览时由 Vite 代理到 Go 后端，正式部署时由 Go 后端直接托管前端（同源）
 * - file:// 单文件打开时没有同源服务，默认连本机 Go 后端（可用 VITE_LOBBY_WS_URL 覆盖）
 */
/* GitHub Pages 等纯静态托管：没有 Go 后端，跳过联网连接，只保留单机模式 */
export function isOfflineHosting() {
  return typeof window !== 'undefined' && /\.github\.io$/i.test(window.location.hostname);
}

export function resolveLobbyUrl() {
  const override = import.meta.env.VITE_LOBBY_WS_URL;
  if (override) return override;
  const { protocol, host } = window.location;
  if (protocol === 'http:' || protocol === 'https:') {
    return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/ws`;
  }
  return `ws://127.0.0.1:${DEFAULT_WS_PORT}/ws`;
}

function toChatMessage(raw) {
  return {
    id: raw.id ?? `srv-${raw.time ?? Date.now()}`,
    playerId: raw.playerId ?? null,
    seatId: null,
    name: raw.name || '玩家',
    avatar: raw.avatar || '🙂',
    text: String(raw.text || '').slice(0, CHAT_MAX_LENGTH),
    time: raw.time || Date.now(),
  };
}

/*
 * 房间连接：页面在线时持续连接后端，接收固定房间概览（菜单页也可见谁在等待）；
 * 进入匹配后加入对应人数的房间，负责聊天收发与对局状态推送；
 * 房间满员后收到服务端的 game_start（已排座的玩家名单），随后每个阶段变化都会推来 game_state。
 * 对局快照不放在 React state 里（避免每秒倒计时引发整个页面重渲染），
 * 而是放在 ref 存储里，由联网驱动通过 getGameState / subscribeGameState 订阅。
 *
 * 断线重连：
 * - 连上后服务端在 welcome 里下发会话 token；连接意外断开时按退避（0.5s → 8s 封顶）自动重连
 * - 重连时把 token 带在地址 ?token= 里；对局进行中服务端会保留座位 20 秒，重连成功即恢复原身份与对局
 * - 主动退出（离开匹配/返回菜单/组件卸载）会发送 leave 并清空 token，下次从新会话开始
 * - 后端不可用时自动退回本地模式（只回显自己的消息，不广播），不影响单机流程
 */
export function useLobbyChat(active, roomSize, playerName = '玩家') {
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [error, setError] = useState('');
  const [myPlayerId, setMyPlayerId] = useState(null);
  const [status, setStatus] = useState('offline'); // connecting | online | offline
  const [game, setGame] = useState(null);

  const wsRef = useRef(null);
  const tokenRef = useRef(null);
  const localSeqRef = useRef(0);
  const nameRef = useRef(playerName);
  nameRef.current = playerName;
  // 服务端最新对局快照与订阅者（联网驱动的状态源）
  const gameStoreRef = useRef({ state: null, listeners: new Set() });

  useEffect(() => {
    const store = gameStoreRef.current;
    store.state = null;
    if (!active) {
      setMessages([]);
      setMembers([]);
      setMyPlayerId(null);
      setGame(null);
      setError('');
      setStatus('offline');
      return undefined;
    }

    setMessages([]);
    setMembers([]);
    setMyPlayerId(null);
    setGame(null);
    setError('');
    setStatus('connecting');

    if (isOfflineHosting()) {
      // 静态托管没有后端：不建连接、不重试
      setStatus('offline');
      return undefined;
    }

    let closedByUs = false;
    let retryTimer = null;
    let retryCount = 0;

    function scheduleRetry() {
      if (closedByUs || retryTimer) return;
      retryCount = Math.min(retryCount + 1, 5);
      const delay = Math.min(500 * 2 ** (retryCount - 1), 8000);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    }

    function sendJoin(socket) {
      if (!roomSize || !socket || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ type: 'join', roomSize, name: nameRef.current }));
    }

    function connect() {
      if (closedByUs) return;
      const base = resolveLobbyUrl();
      const token = tokenRef.current;
      const url = token ? `${base}${base.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}` : base;

      let socket;
      try {
        socket = new WebSocket(url);
      } catch {
        setStatus('offline');
        scheduleRetry();
        return;
      }
      wsRef.current = socket;

      socket.onmessage = event => {
        if (wsRef.current !== socket) return;
        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }
        if (payload.type === 'welcome') {
          // 服务端下发的会话令牌：断线重连时凭它找回原身份
          if (payload.token) tokenRef.current = payload.token;
          retryCount = 0;
          setMyPlayerId(payload.playerId || null);
          setStatus('online');
          // 新会话（非重连恢复）且处于匹配中：立刻加入房间；重连恢复时服务端已自动带回原房间
          if (!payload.resumed) sendJoin(socket);
        } else if (payload.type === 'joined') {
          setMyPlayerId(payload.playerId || null);
          setStatus('online');
          setError('');
          setMembers(payload.members || []);
          setMessages((payload.history || []).map(toChatMessage).slice(-CHAT_MAX_MESSAGES));
        } else if (payload.type === 'rooms') {
          setRooms(payload.rooms || []);
        } else if (payload.type === 'room') {
          setMembers(payload.members || []);
        } else if (payload.type === 'chat' && payload.message) {
          const next = toChatMessage(payload.message);
          setMessages(prev => [...prev, next].slice(-CHAT_MAX_MESSAGES));
        } else if (payload.type === 'game_start') {
          setGame({
            roomId: payload.roomId || '',
            roomSize: payload.roomSize,
            mySeatId: payload.mySeatId,
            players: payload.players || [],
          });
        } else if (payload.type === 'game_state' && payload.state) {
          const currentStore = gameStoreRef.current;
          currentStore.state = payload.state;
          for (const listener of [...currentStore.listeners]) listener(payload.state);
        } else if (payload.type === 'error') {
          setError(payload.error || '操作失败');
        }
      };

      socket.onclose = () => {
        if (wsRef.current !== socket) return; // 已被新连接替换或我们主动关闭
        wsRef.current = null;
        if (closedByUs) return;
        // 意外断开：保留 token 和已有界面状态，退避后自动重连（对局中可恢复原座位）
        setStatus('offline');
        scheduleRetry();
      };

      socket.onerror = () => {
        // 浏览器随后会触发 onclose，统一在那里重连
      };
    }

    connect();

    return () => {
      closedByUs = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      const socket = wsRef.current;
      if (wsRef.current === socket) wsRef.current = null;
      try {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'leave' }));
        }
      } catch {
        // 关闭阶段忽略发送失败
      }
      try {
        socket?.close();
      } catch {
        // ignore
      }
      tokenRef.current = null;
      gameStoreRef.current.state = null;
    };
  }, [active, roomSize]);

  function send(text) {
    const content = String(text ?? '').trim().slice(0, CHAT_MAX_LENGTH);
    if (!content) return false;

    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      // 在线时交给服务端广播；自己的消息会随广播回到本地，不需要本地再追加
      socket.send(JSON.stringify({ type: 'chat', text: content }));
      return true;
    }

    // 未联网：本地回显，只自己可见
    localSeqRef.current += 1;
    setMessages(prev => [
      ...prev,
      {
        id: `local-${Date.now()}-${localSeqRef.current}`,
        playerId: null,
        seatId: null,
        name: nameRef.current || '你',
        avatar: '😎',
        text: content,
        time: Date.now(),
      },
    ].slice(-CHAT_MAX_MESSAGES));
    return false;
  }

  function getGameState() {
    return gameStoreRef.current.state;
  }

  function subscribeGameState(listener) {
    const store = gameStoreRef.current;
    store.listeners.add(listener);
    return () => store.listeners.delete(listener);
  }

  // 发送对局操作（insert_card / recall_card / resolve_now 等）；连接不在线时返回 false
  function sendAction(message) {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  return {
    messages,
    members,
    rooms,
    error,
    myPlayerId,
    status,
    game,
    send,
    sendAction,
    getGameState,
    subscribeGameState,
  };
}