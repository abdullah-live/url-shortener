// Runs the integration tests in Docker, then removes their containers.
import { runDocker } from './docker.mjs';

const compose = (...args) => runDocker(['compose', '-f', 'compose.test.yaml', ...args]);

const result = await compose('run', '--build', '--rm', 'tests');
await compose('down', '--volumes');
process.exitCode = result.ok ? 0 : 1;
