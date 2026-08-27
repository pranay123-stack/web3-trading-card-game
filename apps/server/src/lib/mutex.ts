/**
 * A per-key async mutex.
 *
 * Match actions must be applied strictly one at a time: two actions arriving in
 * the same tick would each read the same state, each produce a successor, and
 * the second write would silently discard the first. Serialising per match id
 * makes that impossible.
 *
 * This is in-process. Matches are therefore pinned to the instance that created
 * them — see "Known limitations" in the README for what horizontal scaling
 * would need instead.
 */
export class KeyedMutex {
  private readonly chains = new Map<string, Promise<unknown>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(key) ?? Promise.resolve();
    // Swallow the predecessor's rejection: one failed action must not poison
    // every later action on the same match.
    const next = previous.catch(() => undefined).then(task);
    this.chains.set(
      key,
      next.catch(() => undefined),
    );

    try {
      return await next;
    } finally {
      // Only clear if nothing else queued behind us in the meantime.
      if (this.chains.get(key) === next || this.chains.get(key) === undefined) {
        const current = this.chains.get(key);
        if (current === next) this.chains.delete(key);
      }
    }
  }

  get size(): number {
    return this.chains.size;
  }
}
