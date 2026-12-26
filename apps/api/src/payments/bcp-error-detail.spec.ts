import { bcpErrorDetail } from './bcp-qr.provider';

describe('bcpErrorDetail', () => {
  it('reads the known message fields', () => {
    expect(
      bcpErrorDetail(
        JSON.stringify({ state: '01', message: 'Campo branchOffice inválido' }),
      ),
    ).toBe(': state=01; message=Campo branchOffice inválido');
  });

  it('reads nested errors and masks long digit runs', () => {
    expect(
      bcpErrorDetail(
        JSON.stringify({ errors: [{ detail: 'Telefono 72121289 no valido' }] }),
      ),
    ).toBe(': detail=Telefono ••• no valido');
  });

  it('ignores other fields such as tokens', () => {
    expect(
      bcpErrorDetail(
        JSON.stringify({ publicToken: 'abc', data: { qrId: 'x' } }),
      ),
    ).toBe('');
  });

  it('returns nothing for a body that is not JSON', () => {
    expect(bcpErrorDetail('<html>Bad Request</html>')).toBe('');
  });

  it('cuts long text', () => {
    expect(
      bcpErrorDetail(JSON.stringify({ message: 'a'.repeat(500) })).length,
    ).toBe(202);
  });
});
