import { embedUrl, parseVideoUrl } from './live-video';

describe('live video links (R5a)', () => {
  it('parses YouTube watch, live, short and youtu.be links', () => {
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/live/dQw4w9WgXcQ?feature=share',
      'https://m.youtube.com/shorts/dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
    ])
      expect(parseVideoUrl(link)).toMatchObject({
        provider: 'YOUTUBE',
        ref: 'dQw4w9WgXcQ',
      });
    expect(embedUrl('YOUTUBE', 'dQw4w9WgXcQ')).toContain(
      'youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
  });

  it('accepts Facebook and TikTok (TikTok cannot be embedded)', () => {
    expect(
      parseVideoUrl('https://www.facebook.com/lisbeth/videos/123456789')
        ?.provider,
    ).toBe('FACEBOOK');
    expect(
      parseVideoUrl('https://www.tiktok.com/@boutique.lisbeth/live'),
    ).toMatchObject({ provider: 'TIKTOK', ref: 'boutique.lisbeth' });
    expect(embedUrl('TIKTOK', 'boutique.lisbeth')).toBeNull();
  });

  it('refuses other hosts, http and malformed links', () => {
    expect(
      parseVideoUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    ).toBeNull();
    expect(
      parseVideoUrl('https://youtube.com.evil.io/watch?v=dQw4w9WgXcQ'),
    ).toBeNull();
    expect(parseVideoUrl('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseVideoUrl('javascript:alert(1)')).toBeNull();
    expect(parseVideoUrl('https://vimeo.com/123')).toBeNull();
  });
});
