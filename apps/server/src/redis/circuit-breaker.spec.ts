import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CircuitBreaker, CircuitOpenError } from './circuit-breaker.js';

describe('CircuitBreaker', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const fail = vi.fn(() => Promise.reject(new Error('down')));
  const succeed = () => Promise.resolve('ok');

  async function failTimes(breaker: CircuitBreaker, times: number) {
    for (let i = 0; i < times; i++) await breaker.run(fail).catch(() => {});
  }

  it('stops calling after 5 failures in a row, then tries again after the pause', async () => {
    const breaker = new CircuitBreaker(5, 5000);
    fail.mockClear();
    await failTimes(breaker, 5);
    await expect(breaker.run(succeed)).rejects.toThrow(CircuitOpenError);
    expect(fail).toHaveBeenCalledTimes(5);

    vi.advanceTimersByTime(5000);
    expect(await breaker.run(succeed)).toBe('ok');
    await failTimes(breaker, 4);
    expect(await breaker.run(succeed)).toBe('ok');
  });

  it('pauses again if the first call after the pause fails', async () => {
    const breaker = new CircuitBreaker(5, 5000);
    await failTimes(breaker, 5);
    vi.advanceTimersByTime(5000);
    await failTimes(breaker, 1);
    await expect(breaker.run(succeed)).rejects.toThrow(CircuitOpenError);
  });
});
