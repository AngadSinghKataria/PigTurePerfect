import React from 'react';
import type { PigVariant } from '@/data/tools';

interface PigMascotProps {
  variant: PigVariant;
  size?: number;
  className?: string;
  label?: string;
}

export const PigMascot: React.FC<PigMascotProps> = ({
  variant,
  size = 148,
  className = '',
  label,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`pig-float shrink-0 select-none ${className}`}
      role="img"
      aria-label={label ?? `PigTure Perfect ${variant} cartoon pig mascot`}
    >
      {/* Ambient badge aura */}
      <circle cx="100" cy="108" r="76" fill="#FFE4F0" stroke="#3B1F16" strokeWidth="3.5" strokeDasharray="7 6" />

      {/* Sparkles */}
      <g className="pig-sparkle">
        <path d="M26 42 L29 50 L37 53 L29 56 L26 64 L23 56 L15 53 L23 50 Z" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2" strokeLinejoin="round" />
      </g>
      <g className="pig-sparkle" style={{ animationDelay: '0.7s' }}>
        <path d="M174 34 L176.5 40 L182.5 42.5 L176.5 45 L174 51 L171.5 45 L165.5 42.5 L171.5 40 Z" fill="#38BDF8" stroke="#3B1F16" strokeWidth="2" strokeLinejoin="round" />
      </g>

      {/* Curly wagging tail */}
      <g className="pig-tail">
        <path
          d="M156 140 C172 136, 178 122, 169 118 C161 114, 159 127, 170 128 C178 129, 183 120, 180 112"
          stroke="#FF85B3"
          strokeWidth="8"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M156 140 C172 136, 178 122, 169 118 C161 114, 159 127, 170 128 C178 129, 183 120, 180 112"
          stroke="#3B1F16"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      </g>

      {/* Chubby body */}
      <ellipse cx="100" cy="146" rx="52" ry="34" fill="#FFB8D9" stroke="#3B1F16" strokeWidth="4" />
      {/* Belly highlight */}
      <ellipse cx="100" cy="150" rx="34" ry="20" fill="#FFD6E9" />

      {/* Hooves */}
      <ellipse cx="70" cy="173" rx="14" ry="9" fill="#FF85B3" stroke="#3B1F16" strokeWidth="3.5" />
      <ellipse cx="130" cy="173" rx="14" ry="9" fill="#FF85B3" stroke="#3B1F16" strokeWidth="3.5" />

      {/* Wiggly Left & Right Ears */}
      <g className="pig-ear-left">
        <path d="M52 72 C32 42, 62 30, 82 54 Z" fill="#FF85B3" stroke="#3B1F16" strokeWidth="4" strokeLinejoin="round" />
        <path d="M55 66 C45 50, 62 42, 74 56 Z" fill="#FF5470" opacity="0.45" />
      </g>
      <g className="pig-ear-right">
        <path d="M148 72 C168 42, 138 30, 118 54 Z" fill="#FF85B3" stroke="#3B1F16" strokeWidth="4" strokeLinejoin="round" />
        <path d="M145 66 C155 50, 138 42, 126 56 Z" fill="#FF5470" opacity="0.45" />
      </g>

      {/* Round Pig Head */}
      <circle cx="100" cy="94" r="49" fill="#FFB8D9" stroke="#3B1F16" strokeWidth="4" />

      {/* Rosy cheeks */}
      <ellipse cx="66" cy="103" rx="10" ry="6.5" fill="#FF5470" opacity="0.38" />
      <ellipse cx="134" cy="103" rx="10" ry="6.5" fill="#FF5470" opacity="0.38" />

      {/* Eyes */}
      <circle cx="80" cy="84" r="6.5" fill="#3B1F16" />
      <circle cx="120" cy="84" r="6.5" fill="#3B1F16" />
      <circle cx="82.5" cy="81.5" r="2.3" fill="#FFFFFF" />
      <circle cx="122.5" cy="81.5" r="2.3" fill="#FFFFFF" />

      {/* Twitching Snout */}
      <g className="pig-snout">
        <ellipse cx="100" cy="106" rx="22" ry="15.5" fill="#FF85B3" stroke="#3B1F16" strokeWidth="3.5" />
        <ellipse cx="92" cy="106" rx="4.2" ry="6.2" fill="#3B1F16" />
        <ellipse cx="108" cy="106" rx="4.2" ry="6.2" fill="#3B1F16" />
      </g>

      {/* Happy smile */}
      <path d="M90 125 Q100 133 110 125" stroke="#3B1F16" strokeWidth="3" strokeLinecap="round" fill="none" />

      {/* Variant-specific props, hats, glasses & accessories */}
      {renderVariantProps(variant)}
    </svg>
  );
};

function renderVariantProps(variant: PigVariant) {
  switch (variant) {
    case 'artist':
      return (
        <g>
          {/* Red French Beret */}
          <ellipse cx="96" cy="48" rx="38" ry="14" transform="rotate(-12 96 48)" fill="#FF5470" stroke="#3B1F16" strokeWidth="3.5" />
          <path d="M93 34 C93 26, 102 25, 102 33" stroke="#3B1F16" strokeWidth="3.5" strokeLinecap="round" />
          {/* Paint palette */}
          <ellipse cx="44" cy="146" rx="20" ry="14" transform="rotate(-14 44 146)" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="36" cy="142" r="3.5" fill="#FF5470" />
          <circle cx="46" cy="139" r="3.5" fill="#FFD23F" />
          <circle cx="54" cy="146" r="3.5" fill="#38BDF8" />
          <circle cx="43" cy="151" r="3.5" fill="#57CC99" />
          {/* Paintbrush */}
          <line x1="146" y1="126" x2="176" y2="96" stroke="#D97706" strokeWidth="6" strokeLinecap="round" />
          <line x1="146" y1="126" x2="176" y2="96" stroke="#3B1F16" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M174 98 C184 86, 192 92, 182 104 Z" fill="#38BDF8" stroke="#3B1F16" strokeWidth="2.5" />
        </g>
      );

    case 'studio':
      return (
        <g>
          {/* Floating translucent layers being juggled */}
          <rect x="26" y="34" width="38" height="24" rx="5" transform="rotate(-16 45 46)" fill="#38BDF8" fillOpacity="0.88" stroke="#3B1F16" strokeWidth="3" />
          <rect x="78" y="18" width="44" height="24" rx="5" fill="#FFD23F" fillOpacity="0.92" stroke="#3B1F16" strokeWidth="3" />
          <rect x="136" y="34" width="38" height="24" rx="5" transform="rotate(14 155 46)" fill="#57CC99" fillOpacity="0.9" stroke="#3B1F16" strokeWidth="3" />
          <path d="M62 152 L138 152" stroke="#3B1F16" strokeWidth="3" strokeDasharray="5 5" />
        </g>
      );

    case 'resize':
      return (
        <g>
          {/* Measuring tape draped over head/shoulders */}
          <path d="M56 128 C78 148, 122 148, 144 128" stroke="#FFD23F" strokeWidth="11" strokeLinecap="round" fill="none" />
          <path d="M56 128 C78 148, 122 148, 144 128" stroke="#3B1F16" strokeWidth="3" strokeDasharray="6 6" fill="none" />
          {/* Golden Ruler */}
          <rect x="148" y="72" width="18" height="78" rx="4" transform="rotate(12 157 111)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          <line x1="150" y1="88" x2="159" y2="90" stroke="#3B1F16" strokeWidth="2.5" />
          <line x1="147" y1="104" x2="157" y2="106" stroke="#3B1F16" strokeWidth="2.5" />
          <line x1="144" y1="120" x2="154" y2="122" stroke="#3B1F16" strokeWidth="2.5" />
        </g>
      );

    case 'crop':
      return (
        <g>
          {/* Crop corner brackets */}
          <path d="M36 52 L36 34 L54 34" stroke="#57CC99" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M164 52 L164 34 L146 34" stroke="#57CC99" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          {/* Comic scissors */}
          <circle cx="156" cy="144" r="9" fill="#FF5470" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="174" cy="154" r="9" fill="#FF5470" stroke="#3B1F16" strokeWidth="3" />
          <line x1="154" y1="135" x2="178" y2="112" stroke="#E2E8F0" strokeWidth="6" strokeLinecap="round" />
          <line x1="154" y1="135" x2="178" y2="112" stroke="#3B1F16" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="166" y1="146" x2="150" y2="110" stroke="#E2E8F0" strokeWidth="6" strokeLinecap="round" />
          <line x1="166" y1="146" x2="150" y2="110" stroke="#3B1F16" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );

    case 'perspective':
      return (
        <g>
          {/* 3D wireframe trapezoid balanced on top */}
          <polygon points="72,22 132,16 144,44 62,48" fill="#FFD23F" fillOpacity="0.88" stroke="#3B1F16" strokeWidth="3" strokeLinejoin="round" />
          <circle cx="72" cy="22" r="4.5" fill="#FF5470" stroke="#3B1F16" strokeWidth="2" />
          <circle cx="132" cy="16" r="4.5" fill="#FF5470" stroke="#3B1F16" strokeWidth="2" />
          <circle cx="144" cy="44" r="4.5" fill="#FF5470" stroke="#3B1F16" strokeWidth="2" />
          <circle cx="62" cy="48" r="4.5" fill="#FF5470" stroke="#3B1F16" strokeWidth="2" />
        </g>
      );

    case 'convert':
      return (
        <g>
          {/* Scientist goggles */}
          <circle cx="80" cy="84" r="14" fill="#38BDF8" fillOpacity="0.35" stroke="#3B1F16" strokeWidth="3.5" />
          <circle cx="120" cy="84" r="14" fill="#38BDF8" fillOpacity="0.35" stroke="#3B1F16" strokeWidth="3.5" />
          <line x1="94" y1="84" x2="106" y2="84" stroke="#3B1F16" strokeWidth="3.5" />
          {/* Bubbling beaker */}
          <path d="M150 116 L168 116 L178 156 C179 160, 176 164, 172 164 L146 164 C142 164, 139 160, 140 156 Z" fill="#57CC99" stroke="#3B1F16" strokeWidth="3" strokeLinejoin="round" />
          <circle cx="158" cy="106" r="4.5" fill="#38BDF8" stroke="#3B1F16" strokeWidth="2" />
          <circle cx="166" cy="96" r="3.5" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2" />
        </g>
      );

    case 'compress':
      return (
        <g>
          {/* Strongman striped headband */}
          <rect x="54" y="57" width="92" height="13" rx="6" fill="#FF5470" stroke="#3B1F16" strokeWidth="3" />
          <line x1="88" y1="57" x2="88" y2="70" stroke="#FFD23F" strokeWidth="5" />
          <line x1="112" y1="57" x2="112" y2="70" stroke="#FFD23F" strokeWidth="5" />
          {/* Squished file badge */}
          <rect x="78" y="138" width="44" height="26" rx="7" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          <text x="100" y="155" textAnchor="middle" fontSize="11" fontWeight="800" fill="#3B1F16">KB!</text>
        </g>
      );

    case 'remove-bg':
      return (
        <g>
          {/* Magician Top Hat */}
          <ellipse cx="100" cy="50" rx="44" ry="9" fill="#3B1F16" />
          <rect x="72" y="14" width="56" height="36" rx="6" fill="#3B1F16" />
          <rect x="72" y="39" width="56" height="9" fill="#FF5470" />
          {/* Magic Wand */}
          <line x1="146" y1="148" x2="178" y2="110" stroke="#3B1F16" strokeWidth="6" strokeLinecap="round" />
          <line x1="170" y1="120" x2="178" y2="110" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
          <circle cx="182" cy="102" r="5" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2" />
        </g>
      );

    case 'add-watermark':
      return (
        <g>
          {/* Royal Crown */}
          <polygon points="68,52 74,24 88,38 100,20 112,38 126,24 132,52" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3.5" strokeLinejoin="round" />
          <circle cx="100" cy="40" r="4" fill="#FF5470" />
          {/* Royal Wax Seal */}
          <circle cx="164" cy="148" r="16" fill="#FF5470" stroke="#3B1F16" strokeWidth="3" />
          <text x="164" y="153" textAnchor="middle" fontSize="14" fontWeight="800" fill="#FFF9F2">©</text>
        </g>
      );

    case 'remove-watermark':
      return (
        <g>
          {/* Detective Hat */}
          <path d="M56 54 Q100 18 144 54 Z" fill="#D97706" stroke="#3B1F16" strokeWidth="3.5" strokeLinejoin="round" />
          <ellipse cx="100" cy="54" rx="48" ry="8" fill="#B45309" stroke="#3B1F16" strokeWidth="3" />
          {/* Magnifying glass */}
          <circle cx="158" cy="126" r="17" fill="#E0F2FE" stroke="#3B1F16" strokeWidth="4" />
          <line x1="170" y1="138" x2="184" y2="156" stroke="#3B1F16" strokeWidth="6" strokeLinecap="round" />
        </g>
      );

    case 'healing':
      return (
        <g>
          {/* Doctor Headband + Reflector Mirror */}
          <path d="M54 62 Q100 48 146 62" stroke="#3B1F16" strokeWidth="5" fill="none" />
          <circle cx="100" cy="52" r="13" fill="#E2E8F0" stroke="#3B1F16" strokeWidth="3.5" />
          <circle cx="100" cy="52" r="5" fill="#FFFFFF" stroke="#3B1F16" strokeWidth="2" />
          {/* Pink Bandage */}
          <rect x="142" y="132" width="38" height="16" rx="8" transform="rotate(-24 161 140)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          <rect x="155" y="134" width="12" height="12" rx="2" transform="rotate(-24 161 140)" fill="#FFF9F2" />
        </g>
      );

    case 'blur-faces':
      return (
        <g>
          {/* Cool Spy Pixel Shades */}
          <rect x="61" y="74" width="35" height="20" rx="5" fill="#18181B" stroke="#3B1F16" strokeWidth="3" />
          <rect x="104" y="74" width="35" height="20" rx="5" fill="#18181B" stroke="#3B1F16" strokeWidth="3" />
          <line x1="96" y1="82" x2="104" y2="82" stroke="#3B1F16" strokeWidth="4" />
          <line x1="68" y1="80" x2="76" y2="80" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="111" y1="80" x2="119" y2="80" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          {/* Trench collar */}
          <path d="M62 136 L88 150 L100 138 L112 150 L138 136" fill="#CBD5E1" stroke="#3B1F16" strokeWidth="3" strokeLinejoin="round" />
        </g>
      );

    case 'color-raw':
      return (
        <g>
          {/* Rainbow arc behind head */}
          <path d="M36 46 Q100 6 164 46" stroke="#FF5470" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d="M44 52 Q100 16 156 52" stroke="#FFD23F" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d="M52 58 Q100 26 148 58" stroke="#38BDF8" strokeWidth="6" strokeLinecap="round" fill="none" />
          {/* Prism Color Glasses */}
          <rect x="63" y="75" width="32" height="18" rx="6" fill="#FF5470" fillOpacity="0.45" stroke="#3B1F16" strokeWidth="3" />
          <rect x="105" y="75" width="32" height="18" rx="6" fill="#38BDF8" fillOpacity="0.45" stroke="#3B1F16" strokeWidth="3" />
          <line x1="95" y1="84" x2="105" y2="84" stroke="#3B1F16" strokeWidth="3" />
        </g>
      );

    case 'brushes':
      return (
        <g>
          {/* Backwards Street Cap */}
          <path d="M60 54 Q100 24 140 54 Z" fill="#A78BFA" stroke="#3B1F16" strokeWidth="3.5" />
          <rect x="128" y="46" width="28" height="9" rx="4" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          {/* Spray Can */}
          <rect x="150" y="114" width="24" height="42" rx="5" fill="#57CC99" stroke="#3B1F16" strokeWidth="3" />
          <rect x="156" y="106" width="12" height="9" rx="2" fill="#FFFFFF" stroke="#3B1F16" strokeWidth="2.5" />
          <circle cx="182" cy="100" r="3" fill="#FF5470" />
          <circle cx="188" cy="108" r="2.5" fill="#FFD23F" />
        </g>
      );

    case 'text-fonts':
      return (
        <g>
          {/* Round Reading Glasses */}
          <circle cx="80" cy="84" r="13" fill="#FFFFFF" fillOpacity="0.3" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="120" cy="84" r="13" fill="#FFFFFF" fillOpacity="0.3" stroke="#3B1F16" strokeWidth="3" />
          <line x1="93" y1="84" x2="107" y2="84" stroke="#3B1F16" strokeWidth="3" />
          {/* Oversized Typography Card */}
          <rect x="138" y="118" width="44" height="38" rx="8" transform="rotate(8 160 137)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          <text x="160" y="144" textAnchor="middle" fontSize="20" fontWeight="800" fill="#3B1F16">Aa</text>
        </g>
      );

    case 'slice-export':
      return (
        <g>
          {/* Ninja-Chef Red Headband */}
          <rect x="53" y="56" width="94" height="12" rx="6" fill="#FF5470" stroke="#3B1F16" strokeWidth="3" />
          <path d="M144 62 L166 54 L162 66 Z" fill="#FF5470" stroke="#3B1F16" strokeWidth="2.5" strokeLinejoin="round" />
          {/* Sliced Grid Tile */}
          <rect x="144" y="118" width="34" height="34" rx="5" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="3" />
          <line x1="161" y1="118" x2="161" y2="152" stroke="#FF5470" strokeWidth="2.5" strokeDasharray="3 3" />
          <line x1="144" y1="135" x2="178" y2="135" stroke="#FF5470" strokeWidth="2.5" strokeDasharray="3 3" />
        </g>
      );

    case 'video-gif':
      return (
        <g>
          {/* Director Clapperboard */}
          <rect x="136" y="118" width="44" height="34" rx="5" fill="#18181B" stroke="#3B1F16" strokeWidth="3" />
          <rect x="136" y="110" width="44" height="11" rx="3" transform="rotate(-12 136 118)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <polygon points="154,129 154,143 167,136" fill="#FF5470" />
          {/* Director Cap */}
          <path d="M62 52 Q100 28 138 52 Z" fill="#38BDF8" stroke="#3B1F16" strokeWidth="3.5" />
          <rect x="56" y="47" width="88" height="8" rx="4" fill="#3B1F16" />
        </g>
      );

    case 'svg-optimizer':
      return (
        <g>
          {/* Tidy bandana cap */}
          <path d="M58 55 Q100 22 142 55 Z" fill="#A78BFA" stroke="#3B1F16" strokeWidth="3.5" />
          <circle cx="100" cy="41" r="5" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          {/* Feather duster on left */}
          <line x1="34" y1="158" x2="54" y2="128" stroke="#D97706" strokeWidth="5" strokeLinecap="round" />
          <circle cx="32" cy="122" r="10" fill="#57CC99" stroke="#3B1F16" strokeWidth="2.5" />
          <circle cx="44" cy="116" r="10" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <circle cx="52" cy="126" r="9" fill="#38BDF8" stroke="#3B1F16" strokeWidth="2.5" />
          {/* Crisp golden vector pen nib on right */}
          <path d="M156 106 L180 124 L166 154 L144 138 Z" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" strokeLinejoin="round" />
          <circle cx="161" cy="131" r="4" fill="#3B1F16" />
          <line x1="168" y1="120" x2="180" y2="124" stroke="#3B1F16" strokeWidth="2.5" />
        </g>
      );

    case 'srcset-blurhash':
      return (
        <g>
          {/* Dev Headphones */}
          <path d="M52 86 C52 38, 148 38, 148 86" stroke="#3B1F16" strokeWidth="6" fill="none" strokeLinecap="round" />
          <rect x="42" y="74" width="14" height="26" rx="7" fill="#38BDF8" stroke="#3B1F16" strokeWidth="3" />
          <rect x="144" y="74" width="14" height="26" rx="7" fill="#38BDF8" stroke="#3B1F16" strokeWidth="3" />
          {/* Stacked S / M / L Responsive Screens */}
          <rect x="132" y="114" width="48" height="32" rx="5" fill="#38BDF8" stroke="#3B1F16" strokeWidth="3" />
          <rect x="140" y="122" width="32" height="28" rx="4" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <rect x="150" y="132" width="18" height="24" rx="4" fill="#FF5470" stroke="#3B1F16" strokeWidth="2.5" />
          <circle cx="159" cy="151" r="2" fill="#FFF9F2" />
        </g>
      );

    case 'id-exam-photo':
      return (
        <g>
          {/* Photo-booth camera viewfinder frame on top */}
          <rect x="74" y="20" width="52" height="28" rx="8" fill="#38BDF8" stroke="#3B1F16" strokeWidth="3.5" />
          <circle cx="100" cy="34" r="9" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="100" cy="34" r="4" fill="#3B1F16" />
          <rect x="112" y="25" width="7" height="5" rx="1.5" fill="#FFD23F" />
          {/* Tiny Passport Booklet held on right */}
          <rect x="142" y="116" width="34" height="44" rx="5" transform="rotate(8 159 138)" fill="#1D4ED8" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="159" cy="134" r="8" fill="none" stroke="#FFD23F" strokeWidth="2" />
          <line x1="151" y1="134" x2="167" y2="134" stroke="#FFD23F" strokeWidth="1.5" />
          <line x1="159" y1="126" x2="159" y2="142" stroke="#FFD23F" strokeWidth="1.5" />
          <line x1="150" y1="149" x2="167" y2="151" stroke="#FFD23F" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );

    case 'marketplace-checker':
      return (
        <g>
          {/* Green Shopkeeper Visor */}
          <path d="M56 56 Q100 32 144 56 Z" fill="#57CC99" stroke="#3B1F16" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M50 56 Q100 66 150 56" stroke="#3B1F16" strokeWidth="5" strokeLinecap="round" fill="none" />
          <path d="M54 55 Q100 63 146 55" stroke="#15803D" strokeWidth="3" strokeLinecap="round" fill="none" />
          {/* Checklist Clipboard */}
          <rect x="140" y="112" width="38" height="48" rx="6" transform="rotate(6 159 136)" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="3" />
          <rect x="150" y="108" width="18" height="9" rx="3" transform="rotate(6 159 112)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <path d="M148 128 L153 133 L162 123" stroke="#15803D" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M147 143 L152 148 L161 138" stroke="#15803D" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <line x1="165" y1="130" x2="173" y2="131" stroke="#3B1F16" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="164" y1="145" x2="172" y2="146" stroke="#3B1F16" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );

    case 'seamless-tile':
      return (
        <g>
          {/* Checkered Tiler Bandana */}
          <path d="M56 58 Q100 34 144 58 L138 69 Q100 52 62 69 Z" fill="#57CC99" stroke="#3B1F16" strokeWidth="3" strokeLinejoin="round" />
          <rect x="78" y="49" width="11" height="10" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="1.8" />
          <rect x="100" y="48" width="11" height="10" fill="#FFD23F" stroke="#3B1F16" strokeWidth="1.8" />
          <rect x="122" y="51" width="10" height="9" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="1.8" />
          {/* Interlocking Seamless Puzzle Tile */}
          <rect x="140" y="116" width="38" height="38" rx="6" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="159" cy="116" r="6" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <circle cx="178" cy="135" r="6" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <rect x="148" y="124" width="10" height="10" fill="#57CC99" stroke="#3B1F16" strokeWidth="2" />
          <rect x="160" y="136" width="10" height="10" fill="#FF5470" stroke="#3B1F16" strokeWidth="2" />
        </g>
      );

    case 'dataset-prep':
      return (
        <g>
          {/* Scholar Mortarboard Cap */}
          <polygon points="100,18 148,38 100,56 52,38" fill="#3B1F16" stroke="#3B1F16" strokeWidth="3" strokeLinejoin="round" />
          <rect x="72" y="44" width="56" height="12" rx="4" fill="#A78BFA" stroke="#3B1F16" strokeWidth="3" />
          <line x1="146" y1="38" x2="154" y2="62" stroke="#FFD23F" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="154" cy="64" r="4.5" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2" />
          {/* Stacked Labeled Dataset Cards */}
          <rect x="136" y="116" width="38" height="32" rx="5" transform="rotate(8 155 132)" fill="#E0F2FE" stroke="#3B1F16" strokeWidth="3" />
          <rect x="142" y="124" width="38" height="32" rx="5" fill="#FFF9F2" stroke="#3B1F16" strokeWidth="3" />
          <rect x="148" y="130" width="26" height="12" rx="2" fill="#A78BFA" stroke="#3B1F16" strokeWidth="2" />
          <line x1="149" y1="149" x2="173" y2="149" stroke="#3B1F16" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );

    case 'metadata-scrubber':
      return (
        <g>
          {/* Detective Cap with privacy shield badge */}
          <path d="M58 54 Q100 22 142 54 Z" fill="#57CC99" stroke="#3B1F16" strokeWidth="3.5" strokeLinejoin="round" />
          <ellipse cx="100" cy="54" rx="46" ry="8" fill="#34D399" stroke="#3B1F16" strokeWidth="3" />
          {/* Magnifying glass inspecting a crossed-out GPS pin */}
          <circle cx="44" cy="130" r="18" fill="#E0F2FE" stroke="#3B1F16" strokeWidth="3.5" />
          <path d="M44 119 C39 119, 36 123, 36 127 C36 133, 44 140, 44 140 C44 140, 52 133, 52 127 C52 123, 49 119, 44 119 Z" fill="#FF5470" stroke="#3B1F16" strokeWidth="2" />
          <line x1="33" y1="141" x2="55" y2="119" stroke="#3B1F16" strokeWidth="3" strokeLinecap="round" />
          <line x1="56" y1="143" x2="66" y2="156" stroke="#3B1F16" strokeWidth="5.5" strokeLinecap="round" />
          {/* Pink bubbly sponge */}
          <rect x="142" y="124" width="38" height="24" rx="8" transform="rotate(-14 161 136)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="152" cy="133" r="2.2" fill="#D97706" />
          <circle cx="164" cy="139" r="2.5" fill="#D97706" />
          <circle cx="172" cy="129" r="2" fill="#D97706" />
          <circle cx="178" cy="112" r="4.5" fill="#FFFFFF" stroke="#3B1F16" strokeWidth="2" />
          <circle cx="168" cy="104" r="3" fill="#BAE6FD" stroke="#3B1F16" strokeWidth="1.8" />
        </g>
      );

    case 'document-scanner':
      return (
        <g>
          {/* Student headband visor */}
          <rect x="54" y="54" width="92" height="11" rx="5.5" fill="#38BDF8" stroke="#3B1F16" strokeWidth="3" />
          <circle cx="100" cy="59.5" r="5" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2" />
          {/* Crisp white scanned clipboard */}
          <rect x="138" y="104" width="42" height="54" rx="6" transform="rotate(8 159 131)" fill="#FFFFFF" stroke="#3B1F16" strokeWidth="3" />
          <rect x="150" y="99" width="18" height="9" rx="3" transform="rotate(8 159 103)" fill="#FFD23F" stroke="#3B1F16" strokeWidth="2.5" />
          <line x1="147" y1="120" x2="171" y2="123" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
          <line x1="145" y1="131" x2="169" y2="134" stroke="#FF5470" strokeWidth="3" strokeLinecap="round" />
          <line x1="143" y1="142" x2="165" y2="145" stroke="#57CC99" strokeWidth="3" strokeLinecap="round" />
          {/* Dry-erase marker in left hoof */}
          <rect x="28" y="126" width="34" height="11" rx="4" transform="rotate(-32 45 131)" fill="#38BDF8" stroke="#3B1F16" strokeWidth="2.8" />
          <rect x="53" y="114" width="9" height="11" rx="2" transform="rotate(-32 57 119)" fill="#3B1F16" />
        </g>
      );
  }
}
