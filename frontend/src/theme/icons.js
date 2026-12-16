/*
 * 比特牌局统一图标系统（自 main 分支旧版 icons.js 恢复）
 * 24 网格 / 1.7 描边 / 圆角线帽 / 圆角连接，共 43 枚（含右移/交换/断点/死循环/复制 5 张新牌）。
 * 用法：先在应用根部渲染 <IconSprite />，再用 <Icon name="attack" />（<use href="#i-attack">）。
 */
export const PW_ICON_SYMBOLS = {
  logo: '<path d="M8 4H4v16h4M16 4h4v16h-4M9 8v8M15 8v8M7 12h2M15 12h2"/>',
  reset: '<path d="M19 8V3l-2 2a8 8 0 1 0 2 11M19 3h-5M12 8v8M8 12h8"/>',
  flip: '<rect x="3" y="4" width="6" height="7" rx="3"/><path d="M15 5v6M13 6l2-2M5 14v6M3 15l2-2"/><rect x="15" y="13" width="6" height="7" rx="3"/><path d="m11 8 2 2-2 2M13 14l-2 2 2 2"/>',
  attack: '<path d="M3 5h11v12H3zM6 9l2 2-2 2M9 13h2M17 8l4 4-4 4M14 12h7"/>',
  counter: '<path d="M6 4a8 8 0 0 1 13 5M19 4v5h-5M5 20a8 8 0 0 1-1-12M5 12l-2 3 3 2M12 8v8M9 11l3-3 3 3"/>',
  variable: '<path d="M5 5h14v14H5zM8 8l4 4-4 4M13 16h4"/>',
  function: '<path d="M14 4c-3 0-4 2-4.4 5L8.5 17c-.4 2-1.5 3-3.5 3M4 11h10M15 14l5 5M20 14l-5 5"/>',
  algorithm: '<rect x="8" y="3" width="8" height="5" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M12 8v4M6.5 16v-4h11v4"/>',
  error: '<path d="M8 8h8v9a4 4 0 0 1-8 0zM9 4l1 2M15 4l-1 2M4 10h4M16 10h4M4 15h4M16 15h4M10 12h.01M14 12h.01M10 15h4"/>',
  compiler: '<path d="M8 4H4v16h4M16 4h4v16h-4M10 8l5 4-5 4z"/>',
  folder: '<path d="M3 7h7l2-3h4l2 3h3v13H3zM7 11h10M7 15h6"/>',
  binary: '<rect x="3" y="4" width="6" height="7" rx="3"/><path d="M15 5v6M13 6l2-2M5 14v6M3 15l2-2"/><rect x="15" y="13" width="6" height="7" rx="3"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="6" cy="19" r="2"/><path d="M6 7v10M8 10h4a6 6 0 0 0 6-2"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M12 15h5M3 7h18"/>',
  deck: '<rect x="6" y="5" width="13" height="16" rx="2"/><path d="m6 5-2 2v13M10 9h5M10 13h5M10 17h3"/>',
  round: '<path d="M20 7h-6V1M4 17h6v6M20 7a8 8 0 0 0-14-2M4 17a8 8 0 0 0 14 2M6 5l-2 2-2-2M18 19l2-2 2 2"/>',
  players: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5v1"/>',
  timer: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  skip: '<path d="m5 5 9 7-9 7zM18 5v14"/>',
  speed: '<path d="m4 5 7 7-7 7M12 5l7 7-7 7"/>',
  log: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18M7 12h7M7 16h4M17 12v4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 0 1 5 1c0 2-2.5 2-2.5 4M12 18h.01"/>',
  sound: '<path d="M4 10v4h4l5 4V6l-5 4zM16 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
  mute: '<path d="M4 10v4h4l5 4V6l-5 4zM17 9l5 6M22 9l-5 6"/>',
  theme: '<path d="M12 3a9 9 0 1 0 9 9c-5 2-11-4-9-9zM5 5l1-2M3 10H1M19 3l1-2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  left: '<path d="m15 5-7 7 7 7M8 12h12"/>',
  right: '<path d="m9 5 7 7-7 7M4 12h12"/>',
  hoard: '<path d="M17 3a7 7 0 1 0 4 12A8 8 0 0 1 17 3zM5 14h7v7H5zM8 17h2"/>',
  death: '<path d="M8 8h8v9a4 4 0 0 1-8 0zM9 4l1 2M15 4l-1 2M4 10h4M16 10h4M4 15h4M16 15h4M10 12l4 4M14 12l-4 4"/>',
  victory: '<path d="M7 3h10v5a5 5 0 0 1-10 0zM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 13v5M8 21h8M9 18h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2M8 16l4 2 4-2"/>',
  bot: '<rect x="4" y="6" width="16" height="14" rx="3"/><path d="M12 2v4M8 11h.01M16 11h.01M8 16h8M2 11v5M22 11v5"/>',
  spark: '<path d="m12 2 2 7 7 3-7 2-2 8-2-8-7-2 7-3z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  code: '<path d="m8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18"/>',
  shr: '<rect x="3" y="5" width="7" height="14" rx="2"/><path d="M11 12h9M16 8l4 4-4 4"/>',
  swap: '<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>',
  break: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>',
  loop: '<path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M5 16H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1"/>'
};

export const PW_ICON_IDS = Object.keys(PW_ICON_SYMBOLS);
