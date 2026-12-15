import express from 'express';
import request from 'supertest';

import { clientIpKey, TRUSTED_PROXIES } from './client-ip';

describe('client ip', () => {
  const app = express();
  app.set('trust proxy', TRUSTED_PROXIES);
  app.get('/', (req, res) => {
    res.send(clientIpKey(req.ip));
  });
  const seen = async (forwarded?: string) => {
    const call = request(app).get('/');
    if (forwarded) call.set('X-Forwarded-For', forwarded);
    return (await call).text;
  };

  it('takes the address Cloudflare added, behind the tunnel and nginx', async () => {
    expect(await seen('200.87.10.5, 127.0.0.1')).toBe('200.87.10.5');
  });

  it('gives two visitors two keys', async () => {
    expect(await seen('200.87.10.5, 127.0.0.1')).not.toBe(
      await seen('181.115.1.9, 127.0.0.1'),
    );
  });

  it('ignores addresses written by the visitor', async () => {
    expect(await seen('1.2.3.4, 200.87.10.5, 127.0.0.1')).toBe('200.87.10.5');
    expect(await seen('10.0.0.1, 200.87.10.5, 127.0.0.1')).toBe('200.87.10.5');
  });

  it('works without a proxy', async () => {
    expect(await seen()).toMatch(/^(127\.0\.0\.1|0:0:0:0::\/64)$/);
  });

  it('counts an IPv6 connection by its /64', () => {
    expect(clientIpKey('2800:cd0:1:2:aaaa::1')).toBe('2800:cd0:1:2::/64');
    expect(clientIpKey('2800:0cd0:1:2:ffff:1:2:3')).toBe('2800:cd0:1:2::/64');
    expect(clientIpKey('2800:cd0:1:3::1')).toBe('2800:cd0:1:3::/64');
    expect(clientIpKey('2800::1')).toBe('2800:0:0:0::/64');
    expect(clientIpKey('::ffff:200.87.10.5')).toBe('200.87.10.5');
    expect(clientIpKey(undefined)).toBe('unknown');
  });
});
