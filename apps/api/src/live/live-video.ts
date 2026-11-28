/**
 * R5a: which live video a link points to. Only these hosts are accepted, and the embed URL is built
 * by us from the parsed id (the stored link is never put in an iframe as-is).
 */
export type VideoProvider = 'YOUTUBE' | 'FACEBOOK' | 'TIKTOK';
export interface ParsedVideo {
  provider: VideoProvider;
  ref: string;
  url: string;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function parseVideoUrl(input: string): ParsedVideo | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  if (
    host === 'youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com'
  ) {
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = /^\/(live|embed|shorts)\/([^/?#]+)/.exec(u.pathname);
      id = m ? m[2] : null;
    }
    return id && YT_ID.test(id)
      ? {
          provider: 'YOUTUBE',
          ref: id,
          url: `https://www.youtube.com/watch?v=${id}`,
        }
      : null;
  }
  if (host === 'facebook.com' || host === 'fb.watch') {
    // Facebook's embed plugin takes the canonical video/live URL.
    return {
      provider: 'FACEBOOK',
      ref: u.toString().slice(0, 200),
      url: u.toString(),
    };
  }
  if (host === 'tiktok.com') {
    // TikTok does not allow embedding live streams: the store links out to it.
    const m = /^\/@([A-Za-z0-9._]{2,24})(\/live)?\/?$/.exec(u.pathname);
    return m
      ? {
          provider: 'TIKTOK',
          ref: m[1],
          url: `https://www.tiktok.com/@${m[1]}/live`,
        }
      : null;
  }
  return null;
}

/** Iframe src for providers that allow embedding; null for TikTok (link out). */
export function embedUrl(provider: VideoProvider, ref: string): string | null {
  if (provider === 'YOUTUBE')
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ref)}?autoplay=1&playsinline=1`;
  if (provider === 'FACEBOOK')
    return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(ref)}&show_text=false&autoplay=true`;
  return null;
}
