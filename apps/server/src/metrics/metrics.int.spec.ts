import { afterAll, beforeAll, expect, it } from 'vitest';
import { TestApi } from '../testing/test-api.js';

let api: TestApi;
beforeAll(async () => {
  api = await TestApi.start();
  await api.clear();
});
afterAll(() => api.stop());

it('counts redirects by status, without the code or the address of the visitor', async () => {
  await api.send('GET', '/r/secret-code', undefined, { 'x-forwarded-for': '9.8.7.6' });
  const text = await (await api.send('GET', '/metrics')).text();
  expect(text).toMatch(/http_request_seconds_count\{kind="redirect",status="404"\} 1/);
  expect(text).toMatch(/link_cache_lookups_total\{result="miss"\} 1/);
  expect(text).not.toMatch(/secret-code|9\.8\.7\.6/);
});
