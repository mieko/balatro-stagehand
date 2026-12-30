// Only the three public downloads are available to a player.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildMod } from '../tools/build-mod.mjs';

const root = await mkdtemp(join(tmpdir(), 'balatro-types-'));
try {
  const { directory } = await buildMod({ directory: join(root, 'mod') });
  for (const file of ['client.mjs', 'client.d.mts', 'stagehand.d.mts']) {
    await copyFile(join(directory, file), join(root, file));
  }
  await copyFile(new URL('./agent.mts', import.meta.url), join(root, 'agent.mts'));
  await writeFile(
    join(root, 'player.mjs'),
    `
import { connect } from './client.mjs';
const game = await connect();
const state = await game.state();
if (state.hand?.length) await game.playHand(state.hand.slice(0, 2));
// @ts-expect-error The JS import must resolve the typed game API.
await game.sortHand('unknown');
`,
  );
  execFileSync(
    'tsc',
    [
      '--strict',
      '--noEmit',
      '--module',
      'esnext',
      '--target',
      'esnext',
      '--allowJs',
      '--checkJs',
      'agent.mts',
      'player.mjs',
    ],
    { cwd: root, stdio: 'inherit' },
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
