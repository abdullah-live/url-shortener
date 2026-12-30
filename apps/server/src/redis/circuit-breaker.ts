export class CircuitOpenError extends Error {}

/**
 * Stops calling a service that keeps failing, and tries again after a pause.
 * If the first call after the pause fails too, the next pause starts at once.
 */
export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly maxFailures: number,
    private readonly pauseMs: number,
  ) {}

  async run<T>(action: () => Promise<T>): Promise<T> {
    if (Date.now() < this.openUntil) throw new CircuitOpenError('Paused after several failures');
    try {
      const result = await action();
      this.failures = 0;
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.failures >= this.maxFailures) this.openUntil = Date.now() + this.pauseMs;
      throw error;
    }
  }
}
