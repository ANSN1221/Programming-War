import { PW_ICON_SYMBOLS } from './icons.js';

/*
 * 38 枚线框图标的运行时 sprite。
 * 在应用根部渲染一次 <IconSprite />，之后任何地方都可以用 <Icon name="..." />。
 */
export function IconSprite() {
  return (
    <svg
      className="svg-sprite"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {Object.entries(PW_ICON_SYMBOLS).map(([id, paths]) => (
          <symbol
            key={id}
            id={`i-${id}`}
            viewBox="0 0 24 24"
            dangerouslySetInnerHTML={{ __html: paths }}
          />
        ))}
      </defs>
    </svg>
  );
}

export function Icon({ name, className = '' }) {
  const id = Object.prototype.hasOwnProperty.call(PW_ICON_SYMBOLS, name) ? name : 'code';
  return (
    <svg
      className={`icon ${className}`.trim()}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <use href={`#i-${id}`} />
    </svg>
  );
}