:::stats

- **about 4,450** requests per second on the catalogue, the median of three runs
- **285 vs 177** milliseconds at the 95th percentile, before and after
- **66%** fewer origin calls with the cache on, 12 fixed queries

:::

A read-through cache sat in front of the product catalogue for two weeks on a staging copy of the service, and every request was timed at the edge. This note sets out what moved, what did not and how the numbers were taken, so the same run can be repeated on another service.

## What changed

Before the change, every catalogue read went to the origin database. After it, the edge asked the cache first and filled a miss from the origin. The cache is warmed once per deploy.

:::aside Warm-up
A warm-up is one pass over the thousand most requested keys. It takes about four seconds.

:::

:::steps How a request is served

1. **Receive.** The edge accepts the request and picks a region.
2. **Check.** The cache is asked first, in a single round trip.
3. **Respond.** A hit returns at once; a miss is filled from the origin.

:::

## Results

Throughput on the catalogue rose from 3,100 to about 4,450 requests per second. At the 95th percentile, latency fell from 285 to 177 milliseconds, and origin calls dropped by 66%.

The gain is largest where reads dominate and smallest where a route writes. The cart, which writes on every request, barely moved.

:::pull
The gain is largest where reads dominate and smallest where a route writes.

:::

:::delta Requests per second, before and after the change

| Route      | Before | After | Change |
| ---------- | ------ | ----- | ------ |
| /catalogue | 3,100  | 4,450 | +44%   |
| /product   | 2,800  | 3,900 | +39%   |
| /search    | 1,200  | 1,350 | +13%   |
| /cart      | 950    | 960   | +1%    |

Note: Median of three runs per route after one warm-up.
Source: [load script](https://example.com/bench) on one 8-core machine.

:::

:::bars Latency at the 95th percentile, in milliseconds

| Setting   | p95 | Sample  |
| --------- | --- | ------- |
| Cache off | 285 | n = 940 |
| Cache on  | 177 | n = 940 |

:::

:::finding Key takeaways

- Reads got faster; writes did not, and were not meant to.
- Fewer origin calls is the larger win: the database was the bottleneck.
- The cache needs a warm-up per deploy, or the first minute looks like the old numbers.

:::

## Method

:::note Runs
Each route was loaded for five minutes after one warm-up, three times, and the median run is reported.

:::

The cache wrapper is a few lines. This is the whole read path:

```typescript
export async function cached(key: string, load: Loader) {
  const hit = await cache.get(key)
  if (hit) return hit
  const item = await load()
  await cache.set(key, item, { ttl: 300 })
  return item
}
```

Cache behaviour follows the [HTTP caching specification](https://www.rfc-editor.org/rfc/rfc9111), and the headers are described on [MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching). Tooling notes for the CMS side are in the [Payload documentation](https://payloadcms.com/docs).

## FAQ

**Does the cache serve stale data?**

For up to five minutes after a change, unless the entry is purged on write, which the catalogue does.

**What if the cache is down?**

Every read falls through to the origin, so the service is slower, not unavailable.
