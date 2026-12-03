// DUSTLINE GP's hand-in program (Node 22, standard library only).
//
// The game itself is the static site in game/ — plain files a desktop browser opens offline.
// This program hands the entry in: it copies game/ and screenshots/ from beside this file to
// the output directory (/output in the grader, $MAKEFUN_OUTPUT_DIR outside it) and writes
// dossier.json there with buildDossier from the vendored make.fun library, under the same
// caps the scorer enforces, so a local run refuses exactly what the scorer would refuse.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: the dossier text is cut at 160 KiB; at most 4 screenshots of at most
// 256 KiB each; game/ holds at most 993 entries and 48 MiB, no path over 1,000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

/** Count the files under a directory, for the hand-in summary below. */
function countFiles(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) total += countFiles(join(dir, entry.name));
    else if (entry.isFile()) total += 1;
  }
  return total;
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  const shots = readdirSync(join(out, 'screenshots')).filter((name) => !name.startsWith('.')).length;
  console.log(
    `main.ts: handed in ${countFiles(join(out, 'game'))} game files and ${shots} screenshots; ` +
    `dossier.json is ${statSync(join(out, 'dossier.json')).size} bytes.`,
  );
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written — ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
