// Checks the alert rules with the tool that comes with Prometheus.
import { readFileSync } from 'node:fs';
import { runDocker } from './docker.mjs';

// The files go in as text, because paths look different in Windows and in WSL.
const files = ['alerts.yml', 'alerts.test.yml'];
const input = files
  .map((name) => readFileSync(new URL(`../infra/${name}`, import.meta.url), 'utf8'))
  .join('\n#next-file\n');
const script =
  'cd /tmp && awk \'/^#next-file/{f=1;next}{print > (f ? "alerts.test.yml" : "alerts.yml")}\'' +
  ' && promtool check rules alerts.yml && promtool test rules alerts.test.yml';
const args = ['run', '--rm', '-i', '--entrypoint', 'sh', 'prom/prometheus:v3.17.0', '-c', script];
const { ok } = await runDocker(args, { input });
process.exitCode = ok ? 0 : 1;
