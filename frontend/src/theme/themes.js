/*
 * 主题注册表：三套主题与旧版 main 分支保持一致。
 * - classic：经典牌桌（新版 React 默认外观）
 * - code：代码终端
 * - glass：液态玻璃
 * 切换顺序沿用旧版：code → glass → classic → code
 */
export const THEMES = ['classic', 'glass', 'code'];
export const DEFAULT_THEME = 'classic';
export const THEME_LABELS = {
  classic: '经典牌桌',
  glass: '液态玻璃',
  code: '代码终端',
};
export const NEXT_THEME = {
  classic: 'code',
  code: 'glass',
  glass: 'classic',
};

export function normalizeTheme(value) {
  return THEMES.includes(value) ? value : DEFAULT_THEME;
}

export function loadTheme() {
  try {
    return normalizeTheme(localStorage.getItem('bw_theme'));
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(theme) {
  const t = normalizeTheme(theme);
  const body = document.body;
  THEMES.forEach(name => body.classList.remove(`theme-${name}`));
  body.classList.add(`theme-${t}`);
  body.dataset.theme = t;
  return t;
}

export function saveTheme(theme) {
  try {
    localStorage.setItem('bw_theme', normalizeTheme(theme));
  } catch {
    /* 隐私模式下可能写不了，忽略 */
  }
}