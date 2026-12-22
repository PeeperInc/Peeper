// Created per signed-in player. Only keep list data in memory, never purchase or form state.
/**
 * @template T
 * @param {() => Promise<T>} fetchData
 * @param {number} ttl
 * @param {() => number} [now]
 */
export function resource(fetchData, ttl, now = Date.now) {
  /** @type {T | undefined} */
  let value;
  let validUntil = 0;
  /** @type {Promise<T> | undefined} */
  let pending;
  function peek() {
    return now() < validUntil ? value : undefined;
  }
  function load() {
    const cached = peek();
    if (cached !== undefined) return Promise.resolve(cached);
    if (!pending) {
      pending = fetchData().then(result => {
        value = result;
        validUntil = now() + ttl;
        return result;
      }).finally(() => { pending = undefined; });
    }
    return pending;
  }
  return { peek, load };
}
