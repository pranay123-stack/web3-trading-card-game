import type { CardDefinition, Element, Faction, Rarity } from './types.js';

/**
 * Deterministic generative card art.
 *
 * Every card gets a unique sigil derived only from its id, so the same card
 * always looks the same, the whole set looks like it came from one hand, and no
 * binary assets need to be shipped, hosted or paid for. The output is a
 * self-contained SVG string — usable as an `<img src>` data URI in the client
 * and as the `image` field in ERC-1155 metadata.
 *
 * This is not a placeholder. It is the set's actual visual identity: faction
 * palette, element motif, and a rarity-driven frame.
 */

export interface Palette {
  readonly deep: string;
  readonly mid: string;
  readonly bright: string;
  readonly accent: string;
  readonly ink: string;
}

export const FACTION_PALETTE: Readonly<Record<Faction, Palette>> = {
  NEUTRAL: {
    deep: '#1b1f2a',
    mid: '#2f3648',
    bright: '#8b93a7',
    accent: '#d6c9a8',
    ink: '#f2efe6',
  },
  EMBERFORGE: {
    deep: '#2a0d07',
    mid: '#6b1b0b',
    bright: '#e0521c',
    accent: '#ffb347',
    ink: '#fff1df',
  },
  VERDANT: {
    deep: '#0b2113',
    mid: '#1c4a29',
    bright: '#3f9b52',
    accent: '#c7e88a',
    ink: '#effbe6',
  },
  TIDEBORN: {
    deep: '#071c2e',
    mid: '#0f3f5e',
    bright: '#2b8fb8',
    accent: '#8fe3f2',
    ink: '#e6f8ff',
  },
  IRONCLAD: {
    deep: '#1a1c1f',
    mid: '#3a3f47',
    bright: '#7d8794',
    accent: '#c8b171',
    ink: '#f1f3f5',
  },
  UMBRAL: { deep: '#170a24', mid: '#361a4d', bright: '#6f3fa0', accent: '#c08ae8', ink: '#f2e6ff' },
};

export const RARITY_FRAME: Readonly<
  Record<Rarity, { rings: number; glow: number; stroke: string }>
> = {
  COMMON: { rings: 1, glow: 0, stroke: '#9aa3b2' },
  UNCOMMON: { rings: 2, glow: 0.15, stroke: '#63c08a' },
  RARE: { rings: 3, glow: 0.3, stroke: '#4f9fe0' },
  EPIC: { rings: 4, glow: 0.45, stroke: '#a870e8' },
  LEGENDARY: { rings: 5, glow: 0.65, stroke: '#f0b64a' },
};

/** A tiny deterministic PRNG, seeded from the card id. */
function seeded(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polygon(cx: number, cy: number, radius: number, sides: number, rotation: number): string {
  const points: string[] = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i / sides) * Math.PI * 2;
    points.push(
      `${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`,
    );
  }
  return points.join(' ');
}

/** Element-specific foreground motif, drawn over the sigil. */
function motif(element: Element, palette: Palette, rand: () => number): string {
  const c = palette.accent;
  switch (element) {
    case 'FIRE': {
      // Rising chevrons.
      let out = '';
      for (let i = 0; i < 5; i += 1) {
        const y = 400 - i * 58;
        const w = 90 - i * 12;
        out += `<path d="M${256 - w} ${y} L256 ${y - 46} L${256 + w} ${y}" fill="none" stroke="${c}" stroke-width="${4 - i * 0.5}" opacity="${0.75 - i * 0.11}" stroke-linecap="round"/>`;
      }
      return out;
    }
    case 'NATURE': {
      let out = '';
      for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * Math.PI * 2;
        const x = 256 + Math.cos(angle) * 128;
        const y = 256 + Math.sin(angle) * 128;
        out += `<path d="M256 256 Q${(256 + x) / 2 + Math.cos(angle + 1.2) * 40} ${(256 + y) / 2 + Math.sin(angle + 1.2) * 40} ${x} ${y}" fill="none" stroke="${c}" stroke-width="3" opacity="0.6" stroke-linecap="round"/>`;
      }
      return out;
    }
    case 'WATER': {
      let out = '';
      for (let i = 0; i < 5; i += 1) {
        const y = 190 + i * 40;
        out += `<path d="M76 ${y} q45 -22 90 0 t90 0 t90 0 t90 0" fill="none" stroke="${c}" stroke-width="3" opacity="${0.55 - i * 0.07}"/>`;
      }
      return out;
    }
    case 'METAL': {
      let out = '';
      for (let i = 0; i < 12; i += 1) {
        const angle = (i / 12) * Math.PI * 2;
        out += `<rect x="248" y="96" width="16" height="34" rx="3" fill="${c}" opacity="0.55" transform="rotate(${((angle * 180) / Math.PI).toFixed(1)} 256 256)"/>`;
      }
      return `${out}<circle cx="256" cy="256" r="46" fill="none" stroke="${c}" stroke-width="6" opacity="0.7"/>`;
    }
    case 'SHADOW': {
      let out = '';
      for (let i = 0; i < 18; i += 1) {
        const angle = rand() * Math.PI * 2;
        const dist = 90 + rand() * 140;
        const x = 256 + Math.cos(angle) * dist;
        const y = 256 + Math.sin(angle) * dist;
        out += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} l0 ${(14 + rand() * 26).toFixed(1)}" stroke="${c}" stroke-width="2" opacity="${(0.2 + rand() * 0.4).toFixed(2)}" stroke-linecap="round"/>`;
      }
      return out;
    }
    case 'ARCANE': {
      let out = '';
      for (let i = 0; i < 3; i += 1) {
        out += `<polygon points="${polygon(256, 256, 120 - i * 26, 3, (i * Math.PI) / 3)}" fill="none" stroke="${c}" stroke-width="2.5" opacity="${0.6 - i * 0.13}"/>`;
      }
      return out;
    }
    case 'LIGHT': {
      let out = '';
      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2;
        const inner = 60;
        const outer = i % 2 === 0 ? 190 : 140;
        out += `<line x1="${(256 + Math.cos(angle) * inner).toFixed(1)}" y1="${(256 + Math.sin(angle) * inner).toFixed(1)}" x2="${(256 + Math.cos(angle) * outer).toFixed(1)}" y2="${(256 + Math.sin(angle) * outer).toFixed(1)}" stroke="${c}" stroke-width="2.5" opacity="0.5"/>`;
      }
      return out;
    }
  }
}

/**
 * Renders a card's artwork as a standalone SVG document.
 * @param card The card to draw.
 */
export function renderCardArt(card: CardDefinition): string {
  const palette = FACTION_PALETTE[card.faction];
  const frame = RARITY_FRAME[card.rarity];
  const rand = seeded(card.id);

  const sides = 3 + (card.id % 5);
  const rotation = rand() * Math.PI;

  // Deterministic star field.
  let stars = '';
  for (let i = 0; i < 46; i += 1) {
    const x = (rand() * 512).toFixed(1);
    const y = (rand() * 512).toFixed(1);
    const r = (0.6 + rand() * 1.9).toFixed(2);
    stars += `<circle cx="${x}" cy="${y}" r="${r}" fill="${palette.ink}" opacity="${(0.08 + rand() * 0.3).toFixed(2)}"/>`;
  }

  // Concentric sigil rings, one per rarity step.
  let rings = '';
  for (let i = 0; i < frame.rings; i += 1) {
    const radius = 205 - i * 17;
    rings += `<polygon points="${polygon(256, 256, radius, sides, rotation + i * 0.24)}" fill="none" stroke="${palette.bright}" stroke-width="${(2.4 - i * 0.3).toFixed(2)}" opacity="${(0.5 - i * 0.07).toFixed(2)}"/>`;
  }

  const glow =
    frame.glow > 0
      ? `<circle cx="256" cy="256" r="215" fill="url(#glow-${card.id})" opacity="${frame.glow}"/>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="${escapeXml(card.name)} artwork">
<defs>
<radialGradient id="bg-${card.id}" cx="50%" cy="38%" r="72%">
<stop offset="0%" stop-color="${palette.mid}"/>
<stop offset="100%" stop-color="${palette.deep}"/>
</radialGradient>
<radialGradient id="glow-${card.id}" cx="50%" cy="50%" r="50%">
<stop offset="0%" stop-color="${frame.stroke}" stop-opacity="0.55"/>
<stop offset="100%" stop-color="${frame.stroke}" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="512" height="512" fill="url(#bg-${card.id})"/>
${stars}
${glow}
<circle cx="256" cy="256" r="168" fill="${palette.deep}" opacity="0.45"/>
${rings}
${motif(card.element, palette, rand)}
<circle cx="256" cy="256" r="52" fill="${palette.deep}"/>
<circle cx="256" cy="256" r="52" fill="none" stroke="${frame.stroke}" stroke-width="3"/>
<text x="256" y="272" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="42" fill="${palette.ink}" opacity="0.92">${escapeXml(initials(card.name))}</text>
<rect x="10" y="10" width="492" height="492" rx="18" fill="none" stroke="${frame.stroke}" stroke-width="3" opacity="0.8"/>
</svg>`;
}

function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const second = words[1]?.[0] ?? '';
  return (first + second).toUpperCase();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** The artwork as a `data:` URI, for inline use without a network request. */
export function cardArtDataUri(card: CardDefinition): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(renderCardArt(card))}`;
}
