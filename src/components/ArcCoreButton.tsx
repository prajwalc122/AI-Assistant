import type { VoiceState } from '../types';

interface ArcCoreButtonProps {
  state: VoiceState;
  disabled?: boolean;
  onClick: () => void;
}

const WAVE_DELAYS = [0, 0.14, 0.28, 0.18, 0.06];

export function ArcCoreButton({ state, disabled = false, onClick }: ArcCoreButtonProps) {
  const isListening = state === 'listening';
  const isThinking = state === 'thinking';
  const isSpeaking = state === 'speaking';
  const isActive = isListening || isThinking || isSpeaking;

  const primaryColor = isListening ? '#ffb547' : 'var(--accent)';

  const label = isListening
    ? 'Stop listening'
    : isSpeaking
      ? 'Stop speaking'
      : isThinking
        ? 'Thinking'
        : 'Start voice assistant';

  const outerSpinClass = isThinking
    ? 'arc-rotate-thinking'
    : isActive
      ? 'arc-rotate-active'
      : 'arc-rotate-idle';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || isThinking}
      aria-label={label}
      className="group relative flex h-60 w-60 items-center justify-center rounded-full transition-transform duration-200 hover:scale-[1.03] active:scale-[0.97] disabled:cursor-wait sm:h-68 sm:w-68"
    >
      {/* Ambient Ninja aura */}
      <div
        className={`pointer-events-none absolute inset-5 rounded-full blur-3xl transition-all duration-500 ${
          isActive ? 'opacity-50' : 'opacity-22'
        }`}
        style={{ backgroundColor: primaryColor }}
      />

      {/* Stealth voice ripples when listening or speaking */}
      {(isListening || isSpeaking) && (
        <>
          <span
            className="ninja-ripple pointer-events-none absolute inset-2 rounded-full border-2"
            style={{ borderColor: primaryColor }}
          />
          <span
            className="ninja-ripple-delay pointer-events-none absolute inset-2 rounded-full border"
            style={{ borderColor: primaryColor }}
          />
        </>
      )}

      {/* Shuriken-notched rotating rings */}
      <svg viewBox="0 0 220 220" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <circle
          cx="110"
          cy="110"
          r="99"
          fill="none"
          stroke={primaryColor}
          strokeOpacity="0.14"
          strokeWidth="1.2"
        />

        {/* 4-point stealth shuriken blades orbiting around the mask */}
        <g className={outerSpinClass}>
          {[0, 90, 180, 270].map((angle) => (
            <path
              key={angle}
              d="M110 4 L117 17 L110 13 L103 17 Z"
              fill={primaryColor}
              fillOpacity={isActive ? '0.92' : '0.45'}
              transform={`rotate(${angle} 110 110)`}
            />
          ))}
          <circle
            cx="110"
            cy="110"
            r="93"
            fill="none"
            stroke={primaryColor}
            strokeWidth={isListening || isSpeaking ? '2.8' : '2'}
            strokeLinecap="round"
            strokeDasharray="96 50 38 108 96 196"
          />
        </g>

        {/* Counter-rotating inner precision ring */}
        <g className="arc-rotate-rev">
          <circle
            cx="110"
            cy="110"
            r="79"
            fill="none"
            stroke={primaryColor}
            strokeOpacity={isActive ? '0.68' : '0.4'}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeDasharray="44 28 14 68 58 284"
          />
        </g>

        {/* Core circular shield behind the Ninja mask */}
        <circle
          cx="110"
          cy="110"
          r="66"
          fill="var(--surface-panel)"
          stroke={primaryColor}
          strokeOpacity={isActive ? '0.52' : '0.24'}
          strokeWidth="1.4"
        />

        <circle
          cx="110"
          cy="110"
          r="60"
          fill={primaryColor}
          fillOpacity={isActive ? '0.12' : '0.06'}
          className={isActive ? 'arc-breathe' : ''}
        />
      </svg>

      {/* Center Ninja Mask emblem with animated glowing eyes + subtle voice equalizer */}
      <div className={`relative z-10 flex flex-col items-center justify-center ${isActive ? '' : 'ninja-float'}`}>
        <div className="relative flex h-[78px] w-[102px] items-center justify-center sm:h-[86px] sm:w-[112px]">
          {/* Animated glow aligned precisely to the two Ninja eye cutouts (41%-58% y) */}
          <div
            className={`pointer-events-none absolute top-[41%] left-[13%] h-[18%] w-[26%] rounded-full blur-[6px] transition-colors duration-300 ${
              isThinking ? 'ninja-scan' : 'ninja-eye-pulse'
            }`}
            style={{
              backgroundColor: primaryColor,
              opacity: isActive ? 0.95 : 0.5,
            }}
          />
          <div
            className={`pointer-events-none absolute top-[41%] right-[13%] h-[18%] w-[26%] rounded-full blur-[6px] transition-colors duration-300 ${
              isThinking ? 'ninja-scan' : 'ninja-eye-pulse'
            }`}
            style={{
              backgroundColor: primaryColor,
              opacity: isActive ? 0.95 : 0.5,
            }}
          />

          {/* Exact user-uploaded Ninja mask silhouette, tinted cleanly for both Dark and Light themes */}
          <span
            role="img"
            aria-label="Ninja mask logo"
            className="relative z-10 block h-full w-full transition-colors duration-300"
            style={{
              backgroundColor: isListening
                ? '#ffb547'
                : isActive
                  ? 'var(--accent)'
                  : 'var(--text-primary)',
              WebkitMaskImage: 'url(/assets/ninja-mark.png)',
              maskImage: 'url(/assets/ninja-mark.png)',
              WebkitMaskSize: 'contain',
              maskSize: 'contain',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
              WebkitMaskPosition: 'center',
              maskPosition: 'center',
              filter: isActive ? `drop-shadow(0 0 12px ${primaryColor})` : 'none',
            }}
          />
        </div>

        {/* Compact reactive audio bars tucked under the mask when active */}
        {isActive && (
          <span className="mt-2 flex h-4 items-center gap-1">
            {WAVE_DELAYS.map((delay, idx) => (
              <span
                key={idx}
                className="wave-bar block w-1 rounded-full"
                style={{
                  height: idx === 2 ? '16px' : idx === 1 || idx === 3 ? '12px' : '8px',
                  backgroundColor: primaryColor,
                  animationDelay: `${delay}s`,
                  animationDuration: isThinking ? '1.1s' : '0.6s',
                }}
              />
            ))}
          </span>
        )}
      </div>
    </button>
  );
}
