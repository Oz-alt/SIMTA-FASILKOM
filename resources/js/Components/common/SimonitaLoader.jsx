import React, { useId } from 'react';

const SIMONITA_LETTERS = [
  {
    key: 'S',
    viewBox: '0 0 54 64',
    widthRatio: 54 / 64,
    gradIndex: 1,
    d: 'M 42 17 C 42 11 35 10 27 10 C 17 10 12 14 12 20 C 12 27 18 30 27 32 C 36 34 42 37 42 44 C 42 50 37 54 27 54 C 19 54 12 52 12 46',
    delay: '0s',
  },
  {
    key: 'I1',
    viewBox: '0 0 24 64',
    widthRatio: 24 / 64,
    gradIndex: 3,
    d: 'M 12 10 V 54',
    delay: '0.08s',
  },
  {
    key: 'M',
    viewBox: '0 0 60 64',
    widthRatio: 60 / 64,
    gradIndex: 1,
    d: 'M 10 54 V 10 L 30 38 L 50 10 V 54',
    delay: '0.16s',
  },
  {
    key: 'O',
    viewBox: '0 0 60 64',
    widthRatio: 60 / 64,
    gradIndex: 'spin',
    isSpin: true,
    d: 'M 30 32 m 0 -22 a 22 22 0 1 1 0 44 a 22 22 0 1 1 0 -44',
    delay: '0s',
  },
  {
    key: 'N',
    viewBox: '0 0 54 64',
    widthRatio: 54 / 64,
    gradIndex: 3,
    d: 'M 10 54 V 10 L 44 54 V 10',
    delay: '0.24s',
  },
  {
    key: 'I2',
    viewBox: '0 0 24 64',
    widthRatio: 24 / 64,
    gradIndex: 2,
    d: 'M 12 10 V 54',
    delay: '0.32s',
  },
  {
    key: 'T',
    viewBox: '0 0 52 64',
    widthRatio: 52 / 64,
    gradIndex: 1,
    d: 'M 8 10 H 44 M 26 10 V 54',
    delay: '0.4s',
  },
  {
    key: 'A',
    viewBox: '0 0 56 64',
    widthRatio: 56 / 64,
    gradIndex: 2,
    d: 'M 9 54 L 28 10 L 47 54 M 15.5 39 H 40.5',
    delay: '0.48s',
  },
];

export default function SimonitaLoader({
  size = 'md',
  label = 'Memuat...',
  className = '',
  labelClassName = '',
}) {
  const rawId = useId();
  const safeId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, '');
  const grad1Id = `simta-grad-1-${safeId}`;
  const grad2Id = `simta-grad-2-${safeId}`;
  const grad3Id = `simta-grad-3-${safeId}`;
  const gradSpinId = `simta-grad-spin-${safeId}`;

  const sizeClass =
    size === 'sm'
      ? 'simta-wordmark-loader--sm'
      : size === 'lg'
        ? 'simta-wordmark-loader--lg'
        : 'simta-wordmark-loader--md';

  const resolveGradientUrl = (gradIndex) => {
    if (gradIndex === 'spin') return `url(#${gradSpinId})`;
    if (gradIndex === 2) return `url(#${grad2Id})`;
    if (gradIndex === 3) return `url(#${grad3Id})`;
    return `url(#${grad1Id})`;
  };

  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 select-none max-w-full ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={label || 'Memuat'}
    >
      <div className={`simta-wordmark-loader ${sizeClass}`} aria-hidden="true">
        <svg height="0" width="0" viewBox="0 0 64 64" className="simta-wordmark-defs">
          <defs>
            {/* Primary Navy -> Indigo -> Royal Blue (SIMONITA FASILKOM) */}
            <linearGradient gradientUnits="userSpaceOnUse" y2="58" x2="54" y1="6" x1="6" id={grad1Id}>
              <stop stopColor="#312E81" />
              <stop offset="0.5" stopColor="#2563EB" />
              <stop offset="1" stopColor="#06B6D4" />
            </linearGradient>

            {/* Spinning O: UNSRI Gold Amber -> Royal Indigo */}
            <linearGradient gradientUnits="userSpaceOnUse" y2="56" x2="56" y1="8" x1="8" id={gradSpinId}>
              <stop stopColor="#F59E0B" />
              <stop offset="0.55" stopColor="#FBBF24" />
              <stop offset="1" stopColor="#4F46E5" />
              <animateTransform
                repeatCount="indefinite"
                keySplines=".42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1"
                keyTimes="0; 0.125; 0.25; 0.375; 0.5; 0.625; 0.75; 0.875; 1"
                dur="8s"
                values="0 30 32;-270 30 32;-270 30 32;-540 30 32;-540 30 32;-810 30 32;-810 30 32;-1080 30 32;-1080 30 32"
                type="rotate"
                attributeName="gradientTransform"
              />
            </linearGradient>

            {/* Cyan -> Emerald -> Cobalt Accent */}
            <linearGradient gradientUnits="userSpaceOnUse" y2="58" x2="54" y1="6" x1="6" id={grad2Id}>
              <stop stopColor="#0891B2" />
              <stop offset="0.5" stopColor="#0EA5E9" />
              <stop offset="1" stopColor="#10B981" />
            </linearGradient>

            {/* Deep Indigo -> Blue Accent */}
            <linearGradient gradientUnits="userSpaceOnUse" y2="58" x2="54" y1="6" x1="6" id={grad3Id}>
              <stop stopColor="#4F46E5" />
              <stop offset="0.55" stopColor="#3B82F6" />
              <stop offset="1" stopColor="#06B6D4" />
            </linearGradient>
          </defs>
        </svg>

        {SIMONITA_LETTERS.map((letter) => (
          <svg
            key={letter.key}
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox={letter.viewBox}
            style={{
              height: '1em',
              width: `${letter.widthRatio}em`,
              flexShrink: 0,
            }}
            className="simta-wordmark-svg"
          >
            <path
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeWidth={letter.isSpin ? 9.5 : 8.5}
              stroke={resolveGradientUrl(letter.gradIndex)}
              d={letter.d}
              pathLength="360"
              style={!letter.isSpin && letter.delay !== '0s' ? { animationDelay: letter.delay } : undefined}
              className={letter.isSpin ? 'simta-wordmark-spin' : 'simta-wordmark-dash'}
            />
          </svg>
        ))}
      </div>

      {label ? (
        <p className={`text-xs sm:text-sm font-semibold text-slate-700 tracking-wide text-center ${labelClassName}`.trim()}>
          {label}
        </p>
      ) : null}
    </div>
  );
}

