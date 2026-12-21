import React from 'react';

interface SangeetifiLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export const SangeetifiLogo: React.FC<SangeetifiLogoProps> = ({
  size = 36,
  showWordmark = true,
  className = '',
}) => (
  <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0 rounded-[23%] shadow-[0_6px_22px_rgba(250,204,21,0.28)]"
    >
      <defs>
        <linearGradient id="sgLogoBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1A1A20" />
          <stop offset="100%" stopColor="#0C0C0E" />
        </linearGradient>
        <linearGradient id="sgLogoGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFE047" />
          <stop offset="50%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="url(#sgLogoBg)" />
      <rect
        x="10"
        y="10"
        width="492"
        height="492"
        rx="106"
        stroke="url(#sgLogoGold)"
        strokeOpacity="0.35"
        strokeWidth="8"
      />
      <circle cx="256" cy="256" r="186" stroke="#FACC15" strokeOpacity="0.16" strokeWidth="5" />
      <path
        d="M 104 256 A 152 152 0 0 1 256 104"
        stroke="url(#sgLogoGold)"
        strokeOpacity="0.5"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M 408 256 A 152 152 0 0 1 256 408"
        stroke="url(#sgLogoGold)"
        strokeOpacity="0.5"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <rect x="92" y="218" width="22" height="76" rx="11" fill="url(#sgLogoGold)" fillOpacity="0.88" />
      <rect x="128" y="186" width="22" height="140" rx="11" fill="url(#sgLogoGold)" fillOpacity="0.52" />
      <rect x="362" y="186" width="22" height="140" rx="11" fill="url(#sgLogoGold)" fillOpacity="0.52" />
      <rect x="398" y="218" width="22" height="76" rx="11" fill="url(#sgLogoGold)" fillOpacity="0.88" />
      <path
        d="M 326 168 C 326 138 294 126 256 126 C 210 126 178 150 178 186 C 178 224 214 238 258 250 C 304 262 340 278 340 322 C 340 362 304 388 252 388 C 208 388 176 370 170 340"
        stroke="url(#sgLogoGold)"
        strokeWidth="46"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="256" cy="256" r="16" fill="#111113" />
      <circle cx="256" cy="256" r="9" fill="#FFE047" />
    </svg>
    {showWordmark && (
      <span className="font-display text-xl font-extrabold tracking-tight text-white">
        Sangeet<span className="bg-gradient-to-r from-[#FFE047] via-[#FACC15] to-[#F59E0B] bg-clip-text text-transparent">ifi</span>
      </span>
    )}
  </div>
);
