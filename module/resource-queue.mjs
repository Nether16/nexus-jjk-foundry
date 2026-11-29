const pending = new Map();

/** Serializa alterações das mesmas reservas, inclusive entre ficha e chat. */
export function queueResourceUpdates(keys, callback) {
  const unique = [...new Set(keys)];
  const previous = unique.map(key => pending.get(key) ?? Promise.resolve());
  const result = Promise.all(previous.map(change => change.catch(() => undefined))).then(callback);
  for (const key of unique) pending.set(key, result);
  return result.finally(() => {
    for (const key of unique) if (pending.get(key) === result) pending.delete(key);
  });
}
