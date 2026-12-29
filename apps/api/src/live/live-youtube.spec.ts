/* eslint-disable @typescript-eslint/require-await -- the fakes mirror async Google and database calls */
import { randomBytes } from 'node:crypto';

import { decryptToken, encryptToken } from '../core/crypto/sealed-token';
import {
  LiveYoutubeService,
  signState,
  verifyState,
  youtubeConfig,
} from './live-youtube.service';

const key = randomBytes(32);
const staff = {
  tenantId: '11111111-1111-1111-1111-111111111111',
  branchId: '22222222-2222-2222-2222-222222222222',
  userId: '33333333-3333-3333-3333-333333333333',
  sessionId: '44444444-4444-4444-4444-444444444444',
};

describe('V4 YouTube helpers', () => {
  it('reads the config only when complete and valid', () => {
    const env = {
      YOUTUBE_CLIENT_ID: 'id.apps.googleusercontent.com',
      YOUTUBE_CLIENT_SECRET: 'secret',
      YOUTUBE_REDIRECT_URI:
        'https://staging.fastpay.com.bo/api/v1/ops/live/youtube/callback',
      YOUTUBE_TOKEN_KEY: key.toString('base64'),
    };
    expect(youtubeConfig(env)?.clientId).toBe(env.YOUTUBE_CLIENT_ID);
    expect(youtubeConfig({ ...env, YOUTUBE_TOKEN_KEY: 'short' })).toBeNull();
    expect(
      youtubeConfig({ ...env, YOUTUBE_REDIRECT_URI: 'http://x' }),
    ).toBeNull();
    expect(youtubeConfig({})).toBeNull();
  });

  it('encrypts refresh tokens so they only open with the key', () => {
    const sealed = encryptToken(key, '1//refresh-token');
    expect(sealed).not.toContain('refresh');
    expect(decryptToken(key, sealed)).toBe('1//refresh-token');
    expect(() => decryptToken(randomBytes(32), sealed)).toThrow();
  });

  it('accepts only its own unexpired state', () => {
    const now = Date.now();
    const s = signState(key, staff, now);
    expect(verifyState(key, s, staff, now)).toBe(true);
    expect(verifyState(randomBytes(32), s, staff, now)).toBe(false);
    expect(verifyState(key, s, staff, now + 11 * 60_000)).toBe(false);
    expect(
      verifyState(
        key,
        // The first signature character always carries signature bits; the last one may not.
        s.replace(/\.(.)/, (_m, c: string) => '.' + (c === 'A' ? 'B' : 'A')),
        staff,
        now,
      ),
    ).toBe(false);
    expect(verifyState(key, 'garbage', staff, now)).toBe(false);
  });

  it('refuses a state made in another session, user, branch or store', () => {
    const s = signState(key, staff);
    for (const field of ['sessionId', 'userId', 'branchId', 'tenantId'])
      expect(
        verifyState(key, s, {
          ...staff,
          [field]: '99999999-9999-9999-9999-999999999999',
        }),
      ).toBe(false);
  });
});

describe('V4 YouTube detection', () => {
  const env = process.env;
  beforeAll(() => {
    process.env = {
      ...env,
      YOUTUBE_CLIENT_ID: 'id',
      YOUTUBE_CLIENT_SECRET: 'secret',
      YOUTUBE_REDIRECT_URI: 'https://example.test/cb',
      YOUTUBE_TOKEN_KEY: key.toString('base64'),
    };
  });
  afterAll(() => (process.env = env));

  function make(rowsFor: (sql: string) => unknown[]) {
    const calls: string[] = [];
    const query = jest.fn(async (sql: string) => {
      calls.push(sql);
      const rows = rowsFor(sql);
      return { rows, rowCount: rows.length };
    });
    const db = {
      query,
      withTransaction: async (fn: (c: unknown) => unknown) => fn({ query }),
    };
    const follows = { notifyStart: jest.fn() };
    const svc = new LiveYoutubeService(db as never, follows as never);
    return { svc, calls, follows };
  }
  const conn = {
    tenant_id: staff.tenantId,
    branch_id: staff.branchId,
    refresh_token_enc: encryptToken(key, 'rt'),
    live_video_id: null as string | null,
    live_session_id: null as string | null,
    missed_checks: 0,
  };

  it('creates and starts a store live when the channel is on air', async () => {
    const { svc, calls, follows } = make((sql) =>
      sql.includes('insert into public.live_sessions')
        ? [{ id: 'new-session' }]
        : [],
    );
    svc.api = {
      refresh: async () => ({ ok: true, access_token: 'at' }),
      activeBroadcast: async () => ({
        videoId: 'abcDEF12345',
        title: 'Liquidación',
      }),
    } as never;
    await svc.check(conn);
    expect(
      calls.some((s) => s.includes('insert into public.live_sessions')),
    ).toBe(true);
    expect(follows.notifyStart).toHaveBeenCalledWith('new-session');
  });

  it('starts the scheduled live instead of creating another one', async () => {
    const { svc, calls } = make((sql) =>
      sql.includes("status='SCHEDULED'") ? [{ id: 'sched' }] : [],
    );
    svc.api = {
      refresh: async () => ({ ok: true, access_token: 'at' }),
      activeBroadcast: async () => ({ videoId: 'abcDEF12345', title: 'x' }),
    } as never;
    await svc.check(conn);
    expect(calls.some((s) => s.includes("set status='LIVE'"))).toBe(true);
    expect(
      calls.some((s) => s.includes('insert into public.live_sessions')),
    ).toBe(false);
  });

  it('leaves a different live on air untouched', async () => {
    const { svc, calls, follows } = make((sql) =>
      sql.includes("status='LIVE' for update")
        ? [{ id: 'other', video_ref: 'zzzzzzzzzzz' }]
        : [],
    );
    svc.api = {
      refresh: async () => ({ ok: true, access_token: 'at' }),
      activeBroadcast: async () => ({ videoId: 'abcDEF12345', title: 'x' }),
    } as never;
    await svc.check(conn);
    expect(calls.some((s) => s.includes("set status='LIVE'"))).toBe(false);
    expect(follows.notifyStart).not.toHaveBeenCalled();
  });

  it('ends the store live only after two checks without the YouTube live', async () => {
    const live = {
      ...conn,
      live_video_id: 'abcDEF12345',
      live_session_id: 'sess',
    };
    const { svc, calls } = make(() => []);
    svc.api = {
      refresh: async () => ({ ok: true, access_token: 'at' }),
      activeBroadcast: async () => null,
    } as never;
    await svc.check(live);
    expect(calls.some((s) => s.includes("set status='ENDED'"))).toBe(false);
    await svc.check({ ...live, missed_checks: 1 });
    expect(calls.some((s) => s.includes("set status='ENDED'"))).toBe(true);
  });

  it('asks to connect again when Google refuses the refresh token', async () => {
    const { svc, calls } = make(() => []);
    svc.api = {
      refresh: async () => ({ ok: false, error: 'invalid_grant' }),
      activeBroadcast: jest.fn(),
    } as never;
    await svc.check(conn);
    expect(calls.some((s) => s.includes("status='NEEDS_RECONNECT'"))).toBe(
      true,
    );
  });
});
