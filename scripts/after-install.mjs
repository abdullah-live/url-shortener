// Runs automatically after `npm install`. On Windows, npm creates a wrong shortcut to the project's
// Node.js, because the `node` package downloads node.exe later. So "prepare" in package.json first
// creates the shortcut again. That cannot happen in here: this script is started through it.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// Use the Git hooks in .githooks.
if (existsSync('.git')) {
  spawnSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'inherit' });
}
