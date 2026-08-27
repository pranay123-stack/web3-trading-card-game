import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COLLECTIBLE_CARDS,
  MAX_SUPPLY_BY_RARITY,
  renderCardArt,
  validateCardSet,
} from '../src/index.js';

/**
 * Generates every derived artefact from the card set, so the set definition in
 * TypeScript stays the single source of truth:
 *
 *   - `apps/web/public/cards/<slug>.svg`     artwork, served statically
 *   - `apps/web/public/metadata/<id>.json`   ERC-1155 metadata
 *   - `packages/contracts/card-supply.json`  the supply table the deployer reads
 *
 * Run it after any card change; CI checks the output is current.
 */
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

const artDir = join(repoRoot, 'apps/web/public/cards');
const metadataDir = join(repoRoot, 'apps/web/public/metadata');
const supplyFile = join(repoRoot, 'packages/contracts/card-supply.json');

const issues = validateCardSet().filter((i) => i.severity === 'error');
if (issues.length > 0) {
  console.error('Refusing to generate assets: the card set has errors.');
  for (const issue of issues) console.error(`  ${issue.code}: ${issue.message}`);
  process.exit(1);
}

/**
 * The base the metadata's `image` field points at.
 *
 * Defaults to a relative path so a local checkout works with no configuration.
 * Set `METADATA_IMAGE_BASE` to an IPFS gateway or CDN before pinning for a
 * public deployment.
 */
const imageBase = process.env.METADATA_IMAGE_BASE ?? '/cards';

rmSync(artDir, { recursive: true, force: true });
rmSync(metadataDir, { recursive: true, force: true });
mkdirSync(artDir, { recursive: true });
mkdirSync(metadataDir, { recursive: true });

const ids: number[] = [];
const caps: number[] = [];

for (const card of COLLECTIBLE_CARDS) {
  writeFileSync(join(artDir, `${card.slug}.svg`), renderCardArt(card), 'utf8');

  const attributes: { trait_type: string; value: string | number }[] = [
    { trait_type: 'Rarity', value: card.rarity },
    { trait_type: 'Card Type', value: card.type },
    { trait_type: 'Faction', value: card.faction },
    { trait_type: 'Element', value: card.element },
    { trait_type: 'Set', value: card.set },
    { trait_type: 'Energy Cost', value: card.cost },
  ];
  if (card.attack !== undefined) attributes.push({ trait_type: 'Attack', value: card.attack });
  if (card.health !== undefined) attributes.push({ trait_type: 'Health', value: card.health });
  for (const keyword of card.keywords) {
    attributes.push({ trait_type: 'Keyword', value: keyword });
  }

  const metadata = {
    name: card.name,
    description: `${card.description}\n\n${card.flavor}`,
    image: `${imageBase}/${card.slug}.svg`,
    external_url: `https://aetherforge.example/cards/${card.slug}`,
    attributes,
    properties: {
      cardId: card.id,
      slug: card.slug,
      abilities: card.abilities.map((a) => ({
        name: a.name,
        text: a.description,
        trigger: a.trigger,
      })),
      maxSupply: MAX_SUPPLY_BY_RARITY[card.rarity],
    },
  };
  writeFileSync(
    join(metadataDir, `${card.id}.json`),
    `${JSON.stringify(metadata, null, 2)}\n`,
    'utf8',
  );

  ids.push(card.id);
  caps.push(MAX_SUPPLY_BY_RARITY[card.rarity]);
}

writeFileSync(
  supplyFile,
  `${JSON.stringify({ maxCardId: Math.max(...ids), ids, caps }, null, 2)}\n`,
  'utf8',
);

console.log(`Generated ${COLLECTIBLE_CARDS.length} artworks -> ${artDir}`);
console.log(`Generated ${COLLECTIBLE_CARDS.length} metadata files -> ${metadataDir}`);
console.log(`Wrote supply table -> ${supplyFile}`);
