import { thumbnailUrl, VIEWER_TTL_MS, ViewerCounter } from './live-viewers';

describe('ViewerCounter', () => {
  it('counts each tab once and drops it after the TTL', () => {
    let t = 1_000_000;
    const c = new ViewerCounter(() => t);
    c.touch('s1', 'aaaaaaaaaaaaaaaa');
    c.touch('s1', 'aaaaaaaaaaaaaaaa');
    expect(c.touch('s1', 'bbbbbbbbbbbbbbbb')).toBe(2);
    expect(c.count('s2')).toBe(0);
    t += VIEWER_TTL_MS - 1;
    c.touch('s1', 'bbbbbbbbbbbbbbbb');
    t += 2;
    expect(c.count('s1')).toBe(1);
    c.forget('s1');
    expect(c.count('s1')).toBe(0);
  });
});

describe('thumbnailUrl', () => {
  it('only builds YouTube stills', () => {
    expect(thumbnailUrl('YOUTUBE', 'dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
    expect(thumbnailUrl('FACEBOOK', 'x')).toBeNull();
    expect(thumbnailUrl('YOUTUBE', '../x')).toBeNull();
  });
});
