import { createHmac } from 'node:crypto';

import {
  parseRange,
  playback,
  sniffVideo,
  verifyCloudflareSignature,
  videoProvider,
} from './video-provider';

describe('R5c video provider', () => {
  it('is disabled unless configured', () => {
    expect(videoProvider({})).toBeNull();
    expect(videoProvider({ FLASH_VIDEO_PROVIDER: 'simulated' })).toBe(
      'SIMULATED',
    );
    expect(videoProvider({ FLASH_VIDEO_PROVIDER: 'cloudflare' })).toBeNull();
    expect(
      videoProvider({
        FLASH_VIDEO_PROVIDER: 'cloudflare',
        CF_STREAM_ACCOUNT_ID: 'a',
        CF_STREAM_API_TOKEN: 't',
        CF_STREAM_CUSTOMER_CODE: 'abc123',
      }),
    ).toBe('CLOUDFLARE');
  });

  it('plays simulated files from the API and Stream videos in its player', () => {
    expect(playback('SIMULATED', 'v1', null).src).toBe(
      '/api/v1/catalog/videos/v1/file',
    );
    const cf = playback('CLOUDFLARE', 'v1', 'uid9', {
      CF_STREAM_ACCOUNT_ID: 'a',
      CF_STREAM_API_TOKEN: 't',
      CF_STREAM_CUSTOMER_CODE: 'abc',
    });
    expect(cf.kind).toBe('iframe');
    expect(
      cf.src.startsWith(
        'https://customer-abc.cloudflarestream.com/uid9/iframe',
      ),
    ).toBe(true);
  });

  it('recognises MP4, MOV and WEBM headers', () => {
    const mp4 = Buffer.from('\0\0\0\x18ftypisom0000', 'latin1');
    const mov = Buffer.from('\0\0\0\x14ftypqt  0000', 'latin1');
    expect(sniffVideo(mp4)).toBe('video/mp4');
    expect(sniffVideo(mov)).toBe('video/quicktime');
    expect(sniffVideo(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]))).toBe(
      'video/webm',
    );
    expect(sniffVideo(Buffer.from('GIF89a'))).toBeNull();
  });

  it('parses byte ranges', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=0-500', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe('invalid');
    expect(parseRange('items=0-1', 100)).toBe('invalid');
  });

  it('verifies Cloudflare webhook signatures', () => {
    const body = '{"uid":"x","readyToStream":true}';
    const sig = createHmac('sha256', 's3cret')
      .update(`1000.${body}`)
      .digest('hex');
    expect(
      verifyCloudflareSignature(`time=1000,sig1=${sig}`, body, 's3cret', 1100),
    ).toBe(true);
    expect(
      verifyCloudflareSignature(
        `time=1000,sig1=${sig}`,
        body + ' ',
        's3cret',
        1100,
      ),
    ).toBe(false);
    expect(
      verifyCloudflareSignature(`time=1000,sig1=${sig}`, body, 's3cret', 2000),
    ).toBe(false);
    expect(verifyCloudflareSignature(undefined, body, 's3cret', 1100)).toBe(
      false,
    );
  });
});
