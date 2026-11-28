import type { KeyValue } from "@/src/server/cache/redis";

// An in-memory stand-in for Redis with the same three commands, for tests.
// `failing` makes every command throw, like a Redis that went away.
export function fakeKv(clock: () => number = Date.now) {
  const store = new Map<string, { value: string; expiresAt: number }>();
  const state = { failing: false, calls: 0 };
  const live = (key: string) => {
    const entry = store.get(key);
    if (entry && entry.expiresAt <= clock()) store.delete(key);
    return store.get(key);
  };
  const guard = () => {
    state.calls++;
    if (state.failing) throw new Error("redis down");
  };
  const kv: KeyValue = {
    async get(key) {
      guard();
      return live(key)?.value ?? null;
    },
    async set(key, value, ttlSeconds) {
      guard();
      store.set(key, { value, expiresAt: clock() + ttlSeconds * 1000 });
    },
    async incrWithTtl(key, ttlSeconds) {
      guard();
      const entry = live(key);
      const next = Number(entry?.value ?? 0) + 1;
      store.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? clock() + ttlSeconds * 1000 });
      return next;
    },
  };
  return { kv, store, state };
}
