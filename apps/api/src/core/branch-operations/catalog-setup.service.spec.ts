import { slugify, sniffImage } from './catalog-setup.service';

describe('catalog setup helpers (R4c)', () => {
  it('builds URL-safe slugs without accents', () => {
    expect(slugify('Ropa de Niños')).toBe('ropa-de-ninos');
    expect(slugify('  Camisas & Blusas!! ')).toBe('camisas-blusas');
    expect(slugify('***')).toBe('categoria');
  });

  it('detects the real image type from its first bytes', () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(
      'image/jpeg',
    );
    expect(
      sniffImage(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
      ),
    ).toBe('image/png');
    expect(
      sniffImage(
        Buffer.concat([
          Buffer.from('RIFF'),
          Buffer.alloc(4),
          Buffer.from('WEBPVP8 '),
        ]),
      ),
    ).toBe('image/webp');
    expect(
      sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBeNull();
    expect(sniffImage(Buffer.from('GIF89a'))).toBeNull();
  });
});
