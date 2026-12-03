import "server-only";

// A small in-memory cache for public lists that every visitor gets the same
// way (zones, verified past closures). The app runs in Hong Kong and the
// database in Mumbai, so each database read costs several round trips
// between them. With this cache, each server instance reads a list once per
// `ms` and answers everyone else from memory.
//
// Only use it for data that is the same for every caller: Row Level Security
// is not applied again to a cached answer.
//
//   const rows = await cachedFor("zones", 60_000, async () => listZones(await getDb()));

// Keys can include query values (a zone, a cursor), so the cache can't grow
// without limit: when it is full it starts again from empty.
export const MAX_ENTRIES = 100;

const store = new Map<string, { at: number; value: Promise<unknown> }>();

export function cachedFor<T>(key: string, ms: number, make: () => Promise<T>, now: number = Date.now()): Promise<T> {
  const hit = store.get(key);
  if (hit && now - hit.at < ms) return hit.value as Promise<T>;

  if (store.size >= MAX_ENTRIES) store.clear();
  // The promise is kept, not the result, so visitors who arrive while the
  // first read is still running wait for it instead of reading again.
  const value = make();
  store.set(key, { at: now, value });
  // A failed read is never kept: the next visitor tries the database again.
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  return value;
}

export function clearMemoryCache(): void {
  store.clear();
}
