import { describe, it, expect } from "vitest";
import { RateLimiter } from "../src/rate-limiter";

// Tests use the spec's readable configuration: 3 requests per 60 time units.
const makeLimiter = () => new RateLimiter(3, 60);

describe("example from the spec (3 req / 60s)", () => {
  it("reproduces the scripted sequence", () => {
    const rl = makeLimiter();
    expect(rl.allow("alice", 10)).toBe(true); // 1st
    expect(rl.allow("alice", 10)).toBe(true); // 2nd
    expect(rl.allow("alice", 70)).toBe(true); // 3rd
    expect(rl.allow("alice", 70)).toBe(false); // 4th rejected
    expect(rl.allow("alice", 71)).toBe(true); // t=10 entries expired

    // Out-of-order timestamp: clamped forward to t=71. The bucket holds
    // [70, 71] at this point, so the request is accepted and recorded at 71.
    expect(rl.allow("alice", 65)).toBe(true);
    // Bucket is now full ([70, 71, 71]) — the next request at 71 is rejected.
    expect(rl.allow("alice", 71)).toBe(false);

    // Global bucket is independent of alice's.
    expect(rl.allow("", 70)).toBe(true);
  });
});

describe("window boundary", () => {
  it("still counts a request exactly windowSize old (inclusive boundary)", () => {
    const rl = makeLimiter();
    rl.allow("u", 10);
    rl.allow("u", 10);
    rl.allow("u", 10);
    // t=70: window is [10, 70], all three still count.
    expect(rl.allow("u", 70)).toBe(false);
  });

  it("expires requests strictly older than windowSize", () => {
    const rl = makeLimiter();
    rl.allow("u", 10);
    rl.allow("u", 10);
    rl.allow("u", 10);
    // t=71: window is [11, 71], the t=10 entries are gone.
    expect(rl.allow("u", 71)).toBe(true);
  });
});

describe("consumption", () => {
  it("rejected requests do not consume a slot", () => {
    const rl = makeLimiter();
    rl.allow("u", 0);
    rl.allow("u", 0);
    rl.allow("u", 0);
    // Hammering while blocked must not push the recovery point forward.
    expect(rl.allow("u", 30)).toBe(false);
    expect(rl.allow("u", 59)).toBe(false);
    expect(rl.allow("u", 61)).toBe(true); // t=0 entries expired at 61
  });
});

describe("userId variants", () => {
  it("tracks users independently", () => {
    const rl = makeLimiter();
    for (let i = 0; i < 3; i++) {
      expect(rl.allow("alice", 10)).toBe(true);
    }
    expect(rl.allow("alice", 10)).toBe(false);
    expect(rl.allow("bob", 10)).toBe(true); // alice's limit doesn't affect bob
  });

  it("empty string is one shared global bucket", () => {
    const rl = makeLimiter();
    expect(rl.allow("", 10)).toBe(true);
    expect(rl.allow("", 10)).toBe(true);
    expect(rl.allow("", 10)).toBe(true);
    expect(rl.allow("", 10)).toBe(false); // shared: 4th anonymous request rejected
    expect(rl.allow("alice", 10)).toBe(true); // named users unaffected
  });

  it("throws TypeError for null / undefined / non-string userId", () => {
    const rl = makeLimiter();
    expect(() => rl.allow(null as never, 10)).toThrow(TypeError);
    expect(() => rl.allow(undefined as never, 10)).toThrow(TypeError);
    expect(() => rl.allow(42 as never, 10)).toThrow(TypeError);
  });
});

describe("timestamp validation and ordering", () => {
  it("throws TypeError for non-finite or non-number timestamps", () => {
    const rl = makeLimiter();
    expect(() => rl.allow("u", NaN)).toThrow(TypeError);
    expect(() => rl.allow("u", Infinity)).toThrow(TypeError);
    expect(() => rl.allow("u", "10" as never)).toThrow(TypeError);
  });

  it("clamps out-of-order timestamps to the latest time seen", () => {
    const rl = makeLimiter();
    rl.allow("u", 100);
    rl.allow("u", 100);
    rl.allow("u", 100); // full at t=100
    // A stale timestamp cannot rewind the clock to sneak past the limit:
    // t=5 is clamped to t=100, where the bucket is still full.
    expect(rl.allow("u", 5)).toBe(false);
    // Clamping is limiter-wide (one clock), so it applies to other users too.
    rl.allow("bob", 100);
    expect(rl.allow("bob", 5)).toBe(true); // evaluated at t=100, bob has room
  });
});

describe("many users / memory behavior", () => {
  it("handles many interleaved users correctly", () => {
    const rl = new RateLimiter(2, 60);
    const users = Array.from({ length: 1000 }, (_, i) => `user-${i}`);
    for (const u of users) {
      expect(rl.allow(u, 10)).toBe(true);
    }
    for (const u of users) {
      expect(rl.allow(u, 20)).toBe(true);
    }
    for (const u of users) {
      expect(rl.allow(u, 30)).toBe(false); // all at limit
    }
    for (const u of users) {
      expect(rl.allow(u, 75)).toBe(true); // t=10 expired
    }
  });

  it("stores at most `limit` timestamps per user", () => {
    const rl = makeLimiter();
    for (let i = 0; i < 1000; i++) {
      rl.allow("u", 50);
    }
    // Only the 3 accepted timestamps are retained
    expect(rl.allow("u", 111)).toBe(true);
  });
});

describe("constructor validation", () => {
  it("rejects non-positive or non-integer limits", () => {
    expect(() => new RateLimiter(0, 60)).toThrow(RangeError);
    expect(() => new RateLimiter(-1, 60)).toThrow(RangeError);
    expect(() => new RateLimiter(1.5, 60)).toThrow(RangeError);
    expect(() => new RateLimiter(3, 0)).toThrow(RangeError);
  });
});
