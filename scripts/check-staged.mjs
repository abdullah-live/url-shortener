// Runs before every commit. It checks what is really being committed (the staged
// version of each file), not the version that is currently open in the editor.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

const staged = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
  .split('\0')
  .filter(Boolean);
if (staged.length === 0) process.exit(0);

const isPrivate = (path) => {
  const name = path.split('/').at(-1);
  const isEnvFile = (name === '.env' || name.startsWith('.env.')) && name !== '.env.example';
  return isEnvFile || /^(notes|backups)/.test(path) || name.endsWith('.dump');
};
const blocked = staged.filter(isPrivate);
if (blocked.length > 0) {
  console.error(`Commit stopped. These files must stay private:\n  ${blocked.join('\n  ')}`);
  process.exit(1);
}

const folder = mkdtempSync(join(tmpdir(), 'staged-'));
try {
  const prefix = `${folder.replaceAll('\\', '/')}/`;
  execFileSync('git', ['checkout-index', `--prefix=${prefix}`, '-z', '--stdin'], {
    input: staged.join('\0') + '\0',
  });
  const manifest = createRequire(import.meta.url).resolve('secretlint/package.json');
  const cli = join(dirname(manifest), 'bin', 'secretlint.js');
  const config = join(process.cwd(), '.secretlintrc.json');
  // An empty ignore list: every staged file is scanned. The file must exist, because
  // the scanner reports success without scanning when it is missing.
  const ignoreList = join(folder, '.no-ignore');
  writeFileSync(ignoreList, '');
  const result = spawnSync(
    process.execPath,
    [cli, '--secretlintrc', config, '--secretlintignore', ignoreList, '--no-gitignore', '**/*'],
    { cwd: folder, stdio: 'inherit' },
  );
  if (result.status !== 0) {
    console.error('Commit stopped. Remove the secret listed above, then try again.');
    process.exitCode = 1;
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
