import { parseVerification, sameName } from './payout-verification.service';

const front = '11111111-1111-4111-8111-111111111111';
const back = '22222222-2222-4222-8222-222222222222';

describe('A3 payout verification', () => {
  it('accepts a person with CI, issued place and both photos', () => {
    expect(
      parseVerification({
        holderKind: 'PERSON',
        holderName: ' Lisbeth  Rojas ',
        documentNumber: '7845 123',
        documentIssuedIn: 'Santa Cruz',
        frontDocumentId: front,
        backDocumentId: back,
      }),
    ).toEqual({
      holderKind: 'PERSON',
      holderName: 'Lisbeth Rojas',
      documentNumber: '7845123',
      documentIssuedIn: 'Santa Cruz',
      legalRepName: null,
      frontDocumentId: front,
      backDocumentId: back,
    });
  });

  it('asks a person for the back photo and the issued place', () => {
    const base = {
      holderKind: 'PERSON',
      holderName: 'Lisbeth Rojas',
      documentNumber: '7845123',
      frontDocumentId: front,
    };
    expect(() =>
      parseVerification({ ...base, documentIssuedIn: 'Santa Cruz' }),
    ).toThrow('Sube la foto del reverso de tu CI.');
    expect(() => parseVerification({ ...base, backDocumentId: back })).toThrow(
      'Elige dónde se expidió tu CI.',
    );
  });

  it('asks a company for the NIT photo and the representative ID', () => {
    const base = {
      holderKind: 'COMPANY',
      holderName: 'TecnoCel S.R.L.',
      documentNumber: '1023456029',
      frontDocumentId: front,
    };
    expect(() => parseVerification(base)).toThrow(
      'Sube la foto del CI del representante.',
    );
    expect(parseVerification({ ...base, backDocumentId: back })).toMatchObject({
      holderKind: 'COMPANY',
      documentIssuedIn: null,
      backDocumentId: back,
      legalRepName: null,
    });
  });

  it('compares holder names without accents, case or spaces', () => {
    expect(sameName('Lisbeth  Rojas', 'LISBETH ROJAS')).toBe(true);
    expect(sameName('José Pérez', 'jose perez')).toBe(true);
    expect(sameName('Lisbeth Rojas', 'Rosa Vaca')).toBe(false);
  });
});
