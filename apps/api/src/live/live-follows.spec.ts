import {
  boliviaHour,
  liveReminderMessage,
  liveStartedMessage,
} from './live-follows.service';

const live = {
  id: 'abc',
  title: 'Liquidación de invierno',
  store: 'Boutique Lisbeth',
  tenantCode: 'ROPA0001',
  branchCode: 'CENTRAL',
};

describe('live notices', () => {
  it('says the store is live and opens the live page', () => {
    expect(liveStartedMessage(live)).toMatchObject({
      title: 'Boutique Lisbeth está en vivo',
      body: 'Liquidación de invierno. Entra y compra mientras miras.',
      data: { kind: 'LIVE_STARTED', url: '/live/ROPA0001/CENTRAL' },
      tag: 'live-abc',
    });
  });
  it('reminds 15 minutes before with the Bolivia time', () => {
    const m = liveReminderMessage(
      {
        ...live,
        scheduledFor: '2026-12-14T23:00:00Z',
      },
      new Date('2026-12-14T22:45:20Z'),
    );
    expect(m.title).toBe('En 15 minutos: Liquidación de invierno');
    expect(m.body).toBe('Boutique Lisbeth empieza su vivo a las 19:00.');
    expect(
      liveReminderMessage(
        { ...live, scheduledFor: '2026-12-14T23:00:00Z' },
        new Date('2026-12-14T22:52:00Z'),
      ).title,
    ).toBe('En 8 minutos: Liquidación de invierno');
    expect(boliviaHour('2026-12-15T00:30:00Z')).toBe('20:30');
  });
});
