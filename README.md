# Rate Limiter with History

A rate limiter in TypeScript. Default configuration is 100
requests per 60 000 time units, both are constructor parameters

## Running it

```sh
npm install
npm test          # run the vitest suite
npm run typecheck # tsc --noEmit
```

Usage:

```ts
import { RateLimiter } from "./src/rate-limiter";

const rl = new RateLimiter(); // 100 req / 60 000 ms
rl.allow("alice", Date.now()); // -> true | false
```

## Data structure and why

`Map<string, number[]>` one entry per user, holding the sorted array of
timestamps of accepted requests inside the current window.

The empty-string "global" bucket needs no special code path: `""` is simply a
key in the same `Map`, distinct from every real user id.

Why a timestamp log: The log gives an exact sliding window, and its memory cost is
capped because a bucket can never exceed `limit` entries.

Each accepted timestamp is pushed once and shifted once, so eviction is
resolved O(1) per call; a `Map` lookup is O(1). `Array.shift()` is O(n) per
invocation in the worst case, but with n ≤ 100 it is O(1).


## ~10 000 active users

Memory is O(users × limit): each user stores at most 100 numbers plus one
Map entry. Estimate: 10,000 × 100 × 8 B ≈ 8 MB of raw numbers, realistically
a few tens of MB.

What matters for long-running production use:

- Stale entries: `allow()` evicts lazily, only when the same user shows
  up again. For production I would add a function `prune(timestamp)` that drops
  every user who is out of the window, and call it on a timer. 
- A max-users cap would help limit memory usage.
- Single process only: State lives in one process's memory, so multiple
  instances behind a load balancer would each enforce their own limit. For
  distributed enforcement I'd move the window into Redis.
- `allow()` is synchronous and the runtime is single-threaded, so 
  there are no data races; If this were used in a multi-threaded runtime 
  or a distributed setup, the "check and record" pair would need to be atomic.


## Unclear, contradictory, or requiring an assumption

1. Is `t − 60` inside or outside the window? The spec
   doesn't say, but the example does: requests at `t=10` still count at
   `t=70` yet not at `t=71`. So the window is the
   inclusive interval, and eviction removes only timestamps
   strictly older than `t − 60`.
2. `allow("alice", 65)` after `t=71` Options were: (a) throw, (b) process 
   as is, (c) use latest time seen. I chose C: time only moves forward, 
   and a backwards timestamp is evaluated as if it happened "now". 
3. Do rejected requests consume the limit? I chose not to record rejected
   requests, the limit is on requests served, and this also caps per-user
   memory at `limit` entries.
4. Timestamp unit: the implementation is unit-agnostic, I made both 
   constructor parameters and documented the default as milliseconds.
5. `null` vs other invalid ids. The spec names `null`/missing, so I extended
   the same handling to any non-string, since a number or
   object id reaching the limiter is the same category of caller bug.
6. What counts as an invalid timestamp? Using `NaN`, `±Infinity`
   and non-numbers throw `TypeError`, but negative numbers are allowed
