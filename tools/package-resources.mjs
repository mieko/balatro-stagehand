import { cp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function packageResources(root, directory) {
  const { buildClient } = await import(
    pathToFileURL(join(root, 'stagehand/tools/bundle.mjs')).href
  );
  await buildClient({
    entry: join(root, 'client/balatro.mjs'),
    output: join(directory, 'client.mjs'),
  });

  await cp(join(root, 'stagehand/LICENSE'), join(directory, 'LICENSE-Stagehand'));

  const docs = join(directory, 'docs');
  await mkdir(docs, { recursive: true });

  for (const name of ['api.md', 'game.md', 'security.md', 'install.md']) {
    await cp(join(root, 'docs', name), join(docs, name));
  }
}
