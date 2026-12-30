// Checks the running system from the outside, through Caddy. Start it first with Docker Compose.
import http from 'node:http';
import net from 'node:net';

const port = Number(process.env.HTTP_PORT ?? 8080);

// Connects to 127.0.0.1 directly, because not every system knows *.localhost names.
function get(host, path) {
  return new Promise((resolve, reject) => {
    const options = { host: '127.0.0.1', port, path, headers: { host }, timeout: 5000 };
    const request = http.get(options, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (part) => (body += part));
      response.on('end', () => resolve({ status: response.statusCode, body }));
    });
    request.on('timeout', () => request.destroy(new Error('no answer after 5 seconds')));
    request.on('error', reject);
  });
}

/** Sends a request whose body is not valid. A normal client cannot do this. */
function sendBrokenBody(host, path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.setTimeout(5000, () => socket.destroy(new Error('no answer after 5 seconds')));
    socket.on('error', reject);
    socket.on('close', resolve);
    socket.resume();
    const headers = `Host: ${host}\r\nTransfer-Encoding: chunked\r\nConnection: close`;
    socket.write(`POST ${path} HTTP/1.1\r\n${headers}\r\n\r\nZZZ\r\n`);
  });
}

const isAngular = ({ status, body }) => status === 200 && body.includes('<app-root');

const checks = {
  'start page opens': async () => isAngular(await get('app.localhost', '/')),
  'API, PostgreSQL and Redis are up': async () => {
    const { status, body } = await get('app.localhost', '/api/status');
    if (status !== 200) return false;
    return Object.values(JSON.parse(body)).join() === 'up,up,up';
  },
  'unknown API path gives 404': async () =>
    (await get('app.localhost', '/api/unknown')).status === 404,
  'private address asks for sign-in': async () =>
    (await get('app.localhost', '/api/me')).status === 401,
  // Internal paths must show the Angular page, not the answer of the API.
  'health check is not public': async () => isAngular(await get('app.localhost', '/health/ready')),
  'metrics are not public': async () => {
    const short = await get('go.localhost', '/metrics');
    return isAngular(await get('app.localhost', '/metrics')) && short.status === 404;
  },
  // The page is white if a deep address loads its script from the wrong folder.
  'pages load their script on deep addresses': async () => {
    const address = 'http://app.localhost/health/ready';
    const { body } = await get('app.localhost', '/health/ready');
    const base = new URL(body.match(/<base href="([^"]+)"/)?.[1] ?? '', address);
    const script = new URL(body.match(/<script src="([^"]+)"/)[1], base);
    const answer = await get('app.localhost', script.pathname);
    return answer.status === 200 && !isAngular(answer);
  },
  'short-link host answers 404': async () => (await get('go.localhost', '/abc1234')).status === 404,
  'short-link host cannot reach the API': async () => {
    const paths = ['/api/status', '/../api/status', '/%2e%2e/api/status', '//api/status'];
    const answers = await Promise.all(paths.map((path) => get('go.localhost', path)));
    return answers.every(({ status, body }) => status === 404 && !body.includes('database'));
  },
  // Caddy must not think that the API is down because one visitor sent nonsense.
  'broken requests do not stop the API': async () => {
    for (let i = 0; i < 4; i++) await sendBrokenBody('app.localhost', '/api/unknown');
    const answers = await Promise.all([1, 2, 3, 4].map(() => get('app.localhost', '/api/status')));
    return answers.every(({ status }) => status === 200);
  },
};

let failed = 0;
for (const [name, check] of Object.entries(checks)) {
  let problem = '';
  const ok = await check().catch((error) => {
    problem = ` (${error.message || error.code})`;
    return false;
  });
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${problem}`);
}
process.exitCode = failed ? 1 : 0;
