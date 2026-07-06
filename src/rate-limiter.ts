
export class RateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private latestTimestamp = -Infinity;

  constructor(
    private readonly limit: number = 100,
    private readonly windowSize: number = 60_000,
  ) {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new RangeError(`limit must be a positive integer, got ${limit}`);
    }
    if (!Number.isFinite(windowSize) || windowSize <= 0) {
      throw new RangeError(`windowSize must be a positive number, got ${windowSize}`);
    }
  }

  allow(userId: string, timestamp: number): boolean {
    if (typeof userId !== "string") {
      throw new TypeError(`userId must be a string, got ${userId === null ? "null" : typeof userId}`);
    }
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) {
      throw new TypeError(`timestamp must be a finite number, got ${timestamp}`);
    }

    const now = Math.max(timestamp, this.latestTimestamp);
    this.latestTimestamp = now;

    let bucket = this.buckets.get(userId);
    if (bucket === undefined) {
      bucket = [];
      this.buckets.set(userId, bucket);
    }

    const windowStart = now - this.windowSize;
    while (bucket.length > 0 && (bucket[0] as number) < windowStart) {
      bucket.shift();
    }

    if (bucket.length >= this.limit) {
      return false;
    }
    bucket.push(now);
    return true;
  }

  /** Number of users currently tracked (for tests and monitoring). */
  get trackedUsers(): number {
    return this.buckets.size;
  }
}
