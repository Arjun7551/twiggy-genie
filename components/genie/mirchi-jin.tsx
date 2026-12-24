import React from "react";

export type MirchiJinMood = "welcome" | "thinking" | "clarify" | "celebrate";
export type MirchiJinSize = "sm" | "md" | "lg" | "xl";

const SIZE_MAP: Record<MirchiJinSize, number> = {
  sm: 36,
  md: 64,
  lg: 136,
  xl: 184,
};

export function MirchiJin({
  mood = "welcome",
  size = "md",
  className = "",
  label,
  animate = false,
}: {
  mood?: MirchiJinMood;
  size?: MirchiJinSize;
  className?: string;
  label?: string;
  animate?: boolean;
}) {
  const px = SIZE_MAP[size];
  const uid = `mj-${size}-${mood}`;

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 160 160"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${animate ? "genie-float " : ""}${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        {/* Warm studio aura */}
        <radialGradient id={`${uid}-aura`} cx="50%" cy="46%" r="50%">
          <stop offset="0%" stopColor="#FFE8B0" stopOpacity="0.8" />
          <stop offset="55%" stopColor="#E6A23C" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#E6A23C" stopOpacity="0" />
        </radialGradient>

        {/* Glossy 3D red chilli body gradient */}
        <radialGradient id={`${uid}-chilli`} cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#FF7A63" />
          <stop offset="35%" stopColor="#EE3F2B" />
          <stop offset="78%" stopColor="#C92218" />
          <stop offset="100%" stopColor="#8F140D" />
        </radialGradient>

        {/* Saffron/golden turban 3D gradient */}
        <radialGradient id={`${uid}-turban`} cx="38%" cy="28%" r="65%">
          <stop offset="0%" stopColor="#FFE082" />
          <stop offset="45%" stopColor="#E6A23C" />
          <stop offset="100%" stopColor="#AD6810" />
        </radialGradient>

        {/* Sage chilli stem/leaf crest gradient */}
        <linearGradient id={`${uid}-leaf`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#D9E7D5" />
          <stop offset="55%" stopColor="#65A879" />
          <stop offset="100%" stopColor="#173C35" />
        </linearGradient>

        {/* Magical energy tail gradient */}
        <linearGradient id={`${uid}-tail`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#FF7A63" stopOpacity="0.9" />
          <stop offset="45%" stopColor="#E6A23C" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#FFF7DC" stopOpacity="0.15" />
        </linearGradient>

        {/* Soft studio shadow */}
        <filter id={`${uid}-shadow`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#8F140D" floodOpacity="0.28" />
        </filter>
      </defs>

      {/* Studio backlight aura */}
      <circle cx="80" cy="76" r="68" fill={`url(#${uid}-aura)`} />

      {/* Magical glowing energy swirl behind tail */}
      <path
        d="M52 118C42 128 54 142 82 138C108 134 114 118 98 112"
        stroke="#FFE082"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
      <path
        d="M58 124C50 132 62 145 86 141"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeOpacity="0.8"
      />

      {/* Glowing stars & sparkles */}
      {(mood === "welcome" || mood === "celebrate") && (
        <g>
          <path d="M27 52L30 44L33 52L41 55L33 58L30 66L27 58L19 55L27 52Z" fill="#FFD166" />
          <path d="M128 42L130.5 35L133 42L140 44.5L133 47L130.5 54L128 47L121 44.5L128 42Z" fill="#FFD166" />
          <circle cx="132" cy="86" r="3" fill="#FFE082" />
          <circle cx="24" cy="90" r="2.5" fill="#E6A23C" />
        </g>
      )}

      {/* Main 3D-shaded red chilli genie body & tapering magical tail */}
      <g filter={`url(#${uid}-shadow)`}>
        <path
          d="M54 54C52 38 66 32 81 32C97 32 108 42 106 59C104 75 98 92 94 106C91 118 98 128 112 132C96 140 76 138 67 125C61 116 61 102 58 88C56 76 55 64 54 54Z"
          fill={`url(#${uid}-chilli)`}
        />

        {/* Lower tail golden energy blend */}
        <path
          d="M66 112C68 124 78 135 98 134C88 140 73 137 66 125C63 120 63 115 66 112Z"
          fill={`url(#${uid}-tail)`}
        />

        {/* Glossy studio specular highlight on chilli curve */}
        <path
          d="M62 56C63 45 69 40 77 39C72 45 70 55 71 68C72 78 73 88 70 96C66 84 61 68 62 56Z"
          fill="#FFFFFF"
          fillOpacity="0.28"
        />

        {/* Sage-green waist sash */}
        <path
          d="M57 90C70 96 86 96 97 89C98 94 96 98 95 100C83 105 69 105 59 99C57 96 57 93 57 90Z"
          fill={`url(#${uid}-leaf)`}
        />
      </g>

      {/* Expressive arms + white genie gloves + golden bangles */}
      {mood === "celebrate" ? (
        <g>
          <path d="M56 74C42 66 34 56 36 46" stroke="#D92B1C" strokeWidth="9" strokeLinecap="round" />
          <path d="M103 74C117 66 125 56 123 46" stroke="#D92B1C" strokeWidth="9" strokeLinecap="round" />
          <circle cx="38" cy="52" r="4.5" fill="#E6A23C" />
          <circle cx="121" cy="52" r="4.5" fill="#E6A23C" />
          <circle cx="35" cy="44" r="7.5" fill="#FFFFFF" stroke="#E5DDD0" strokeWidth="1.2" />
          <circle cx="124" cy="44" r="7.5" fill="#FFFFFF" stroke="#E5DDD0" strokeWidth="1.2" />
        </g>
      ) : (
        <g>
          <path d="M56 76C44 74 37 67 37 59" stroke="#D92B1C" strokeWidth="8.5" strokeLinecap="round" />
          <path d="M103 76C115 74 122 67 122 59" stroke="#D92B1C" strokeWidth="8.5" strokeLinecap="round" />
          <circle cx="39" cy="63" r="4" fill="#E6A23C" />
          <circle cx="120" cy="63" r="4" fill="#E6A23C" />
          <circle cx="36" cy="56" r="7" fill="#FFFFFF" stroke="#E5DDD0" strokeWidth="1.2" />
          <circle cx="123" cy="56" r="7" fill="#FFFFFF" stroke="#E5DDD0" strokeWidth="1.2" />
        </g>
      )}

      {/* Golden-saffron 3D genie turban */}
      <g filter={`url(#${uid}-shadow)`}>
        <path
          d="M47 42C46 25 60 15 80 15C100 15 114 25 113 42C102 36 91 34 80 34C69 34 58 36 47 42Z"
          fill={`url(#${uid}-turban)`}
        />
        {/* Turban draped folds */}
        <path
          d="M52 33C64 26 96 26 108 33"
          stroke="#FFE082"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeOpacity="0.65"
        />
        <path
          d="M55 25C68 20 92 20 105 25"
          stroke="#AD6810"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeOpacity="0.45"
        />
        {/* Terracotta jewel brooch */}
        <ellipse cx="80" cy="28" rx="6.5" ry="7.5" fill="#E56B55" stroke="#FFE082" strokeWidth="2" />
        <ellipse cx="78.5" cy="25.5" rx="2" ry="2.5" fill="#FFFFFF" fillOpacity="0.65" />

        {/* Sage-green chilli stem / leaf crest */}
        <path
          d="M80 16C79 7 87 3 95 6C91 12 86 15 80 16Z"
          fill={`url(#${uid}-leaf)`}
        />
      </g>

      {/* Expressive eyes & mouth */}
      {mood === "thinking" ? (
        <g>
          <ellipse cx="70" cy="54" rx="5.5" ry="6.5" fill="#FFFFFF" />
          <ellipse cx="90" cy="54" rx="5.5" ry="6.5" fill="#FFFFFF" />
          <circle cx="71.5" cy="53" r="3.2" fill="#173C35" />
          <circle cx="91.5" cy="53" r="3.2" fill="#173C35" />
          <circle cx="72.5" cy="51.5" r="1.2" fill="#FFFFFF" />
          <circle cx="92.5" cy="51.5" r="1.2" fill="#FFFFFF" />
          <path d="M64 44L74 45.5" stroke="#3D0906" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M85 45.5L96 42.5" stroke="#3D0906" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="81" cy="68" r="3" fill="#3D0906" />
        </g>
      ) : mood === "clarify" ? (
        <g>
          <ellipse cx="70" cy="54" rx="5.5" ry="6.5" fill="#FFFFFF" />
          <ellipse cx="90" cy="54" rx="5.5" ry="6.5" fill="#FFFFFF" />
          <circle cx="70.5" cy="54.5" r="3.2" fill="#173C35" />
          <circle cx="90.5" cy="54.5" r="3.2" fill="#173C35" />
          <circle cx="71.5" cy="53" r="1.2" fill="#FFFFFF" />
          <circle cx="91.5" cy="53" r="1.2" fill="#FFFFFF" />
          <path d="M64 45L74 44" stroke="#3D0906" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M85 43L95 40.5" stroke="#3D0906" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M74 68C77 66 83 66 86 68" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      ) : (
        <g>
          {/* Large expressive eyes with catchlights */}
          <ellipse cx="70" cy="54" rx="5.8" ry="6.8" fill="#FFFFFF" />
          <ellipse cx="90" cy="54" rx="5.8" ry="6.8" fill="#FFFFFF" />
          <circle cx="70.5" cy="54.5" r="3.4" fill="#173C35" />
          <circle cx="90.5" cy="54.5" r="3.4" fill="#173C35" />
          <circle cx="71.8" cy="52.8" r="1.3" fill="#FFFFFF" />
          <circle cx="91.8" cy="52.8" r="1.3" fill="#FFFFFF" />
          {/* Confident eyebrows */}
          <path d="M64 44.5C67 42.5 72 42.5 75 44.5" stroke="#3D0906" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M85 44.5C88 42.5 93 42.5 96 44.5" stroke="#3D0906" strokeWidth="2.4" strokeLinecap="round" />
          {/* Cheerful open smile */}
          <path d="M69 65C73 74 87 74 91 65Z" fill="#3D0906" />
          <path d="M71 65.5C74 68.5 86 68.5 89 65.5Z" fill="#FFFFFF" />
        </g>
      )}
    </svg>
  );
}
