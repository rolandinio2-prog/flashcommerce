/**
 * L2: who is watching a live right now. Each open live page sends a heartbeat with a random
 * per-tab id; a viewer counts while their last heartbeat is newer than VIEWER_TTL_MS.
 * Kept in memory: the API runs as one instance per environment, and a restart only resets
 * the count for a few seconds until the next heartbeats arrive.
 */
export const VIEWER_TTL_MS = 45_000;
const MAX_PER_SESSION = 50_000;
export const VIEWER_ID = /^[A-Za-z0-9-]{16,64}$/;

export class ViewerCounter {
  private readonly sessions = new Map<string, Map<string, number>>();

  constructor(private readonly now: () => number = Date.now) {}

  touch(sessionId: string, viewerId: string): number {
    let seen = this.sessions.get(sessionId);
    if (!seen) this.sessions.set(sessionId, (seen = new Map()));
    this.prune(seen);
    if (seen.has(viewerId) || seen.size < MAX_PER_SESSION)
      seen.set(viewerId, this.now());
    return seen.size;
  }

  count(sessionId: string): number {
    const seen = this.sessions.get(sessionId);
    if (!seen) return 0;
    this.prune(seen);
    if (!seen.size) this.sessions.delete(sessionId);
    return seen.size;
  }

  forget(sessionId: string) {
    this.sessions.delete(sessionId);
  }

  private prune(seen: Map<string, number>) {
    const oldest = this.now() - VIEWER_TTL_MS;
    for (const [id, at] of seen) if (at < oldest) seen.delete(id);
  }
}

/** Still frame of a YouTube video for cards and banners; null for other providers. */
export function thumbnailUrl(provider: string, ref: string | null) {
  return provider === 'YOUTUBE' && ref && /^[\w-]{6,20}$/.test(ref)
    ? `https://i.ytimg.com/vi/${ref}/hqdefault.jpg`
    : null;
}
