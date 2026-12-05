// Starts Vitest from the canonical (real-case) project path.
// On Windows, a terminal opened at a lower-case drive path (e.g. "d:\..." in VS Code)
// makes Vitest load itself twice and report "failed to find the current suite".
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const projectDir = fs.realpathSync.native(path.resolve(import.meta.dirname, '..'));
const vitestEntry = path.join(projectDir, 'node_modules', 'vitest', 'vitest.mjs');

const result = spawnSync(process.execPath, [vitestEntry, ...process.argv.slice(2)], {
  cwd: projectDir,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
