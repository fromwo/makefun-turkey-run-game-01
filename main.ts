// main.ts — entry point for makefun-turkey-run-game-01.
// Node 22+ (type stripping): run with `node main.ts`.
// Validates game/ has zero external references, copies game/ + screenshots/
// into the output directory (default /output, or $MAKEFUN_OUTPUT_DIR),
// and writes a deterministic /output/dossier.json with sha256 per file.
//
// NOTE: vendor/makefun-game.ts is NOT bundled here. This machine has no
// competition kit, and the kit must never be downloaded or faked, so
// vendor_missing is recorded as true in the dossier.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const COMPETITION = 'turkey-run-game-01';
const ROOT = resolve(import.meta.dirname);
const GAME_DIR = join(ROOT, 'game');
const SHOTS_DIR = join(ROOT, 'screenshots');
const OUTPUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const EXTERNAL_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'absolute http(s) URL', re: /https?:\/\// },
  { name: 'protocol-relative URL', re: /(?:src|href)\s*=\s*["']\/\// },
  { name: 'external script/link', re: /<(?:script|link)[^>]*(?:src|href)\s*=\s*["']https?:/ },
  { name: 'css @import', re: /@import/i },
  { name: 'css external url()', re: /url\(\s*["']?https?:/ },
  { name: 'fetch() call', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
  { name: 'WebSocket', re: /\bWebSocket\b/ },
  { name: 'dynamic import()', re: /\bimport\s*\(/ },
];

interface FileEntry {
  path: string;
  sha256: string;
  bytes: number;
}

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

async function validateNoExternalRefs(): Promise<void> {
  const files = await listFiles(GAME_DIR);
  for (const f of files) {
    const text = await readFile(f, 'utf8');
    for (const pat of EXTERNAL_PATTERNS) {
      if (pat.re.test(text)) {
        throw new Error(`External reference in ${relative(ROOT, f)}: ${pat.name}`);
      }
    }
  }
}

async function hashTree(dir: string, prefix: string): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  for (const f of await listFiles(dir)) {
    const buf = await readFile(f);
    entries.push({
      path: `${prefix}/${relative(dir, f)}`.replaceAll('\\', '/'),
      sha256: sha256Hex(buf),
      bytes: buf.length,
    });
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return entries;
}

async function main(): Promise<void> {
  if (!existsSync(GAME_DIR)) throw new Error(`game/ directory missing: ${GAME_DIR}`);
  if (!existsSync(join(GAME_DIR, 'index.html'))) throw new Error('game/index.html missing');
  if (!existsSync(SHOTS_DIR)) throw new Error(`screenshots/ directory missing: ${SHOTS_DIR}`);
  const shots = await listFiles(SHOTS_DIR);
  if (shots.length === 0) throw new Error('screenshots/ is empty — add real rendered screenshots first');

  await validateNoExternalRefs();

  const gameFiles = await hashTree(GAME_DIR, 'game');
  const shotFiles = await hashTree(SHOTS_DIR, 'screenshots');
  const allFiles = [...gameFiles, ...shotFiles];

  await mkdir(OUTPUT_DIR, { recursive: true });
  await cp(GAME_DIR, join(OUTPUT_DIR, 'game'), { recursive: true });
  await cp(SHOTS_DIR, join(OUTPUT_DIR, 'screenshots'), { recursive: true });

  // Verify the copied bytes file-by-file (by exact path, not by listing the
  // whole output tree: the output directory may be shared with other work,
  // so a directory listing could pick up foreign files that are not ours).
  for (const entry of allFiles) {
    const copied = await readFile(join(OUTPUT_DIR, entry.path));
    if (sha256Hex(copied) !== entry.sha256 || copied.length !== entry.bytes) {
      throw new Error(`Copied file mismatch: ${entry.path}`);
    }
  }

  const dossier = {
    competition: COMPETITION,
    title: 'Turkey Run — Escape Thanksgiving Dinner!',
    description:
      'A turkey escape runner: outrun the farmer, jump ovens and fences, slide under flying cleavers, collect corn, and cover 1000 m to escape Thanksgiving dinner. Title screen, live HUD (score / distance / lives / farmer gap), caught and escaped endings with restart.',
    vendor_missing: true,
    vendor_note:
      'vendor/makefun-game.ts is absent: no competition kit is available on this machine and the kit was not downloaded or fabricated.',
    deterministic: true,
    how_to_run: 'Open game/index.html in a desktop browser, or run `node main.ts` to copy the game and screenshots to the output directory.',
    controls:
      'Keyboard: Up/Space/W jump, Down/S slide, P pause, Enter start. Mouse/touch: on-screen JUMP / SLIDE buttons, click canvas to jump.',
    goal_meters: 1000,
    lives: 3,
    files: allFiles,
    file_count: allFiles.length,
    output_verified: true,
  };

  const dossierText = JSON.stringify(dossier, null, 2) + '\n';
  await writeFile(join(OUTPUT_DIR, 'dossier.json'), dossierText, 'utf8');

  const dossierHash = sha256Hex(Buffer.from(dossierText, 'utf8'));
  console.log(`competition: ${COMPETITION}`);
  console.log(`output: ${OUTPUT_DIR}`);
  console.log(`files copied: ${allFiles.length} (${gameFiles.length} game + ${shotFiles.length} screenshots)`);
  console.log(`vendor_missing: true`);
  console.log(`dossier sha256: ${dossierHash}`);
  console.log('OK: game has no external references; output is deterministic.');
}

main().catch((err: unknown) => {
  console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
