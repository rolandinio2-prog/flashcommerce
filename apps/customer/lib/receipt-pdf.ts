/**
 * Smallest PDF for a letter page: Helvetica texts, lines and one JPEG. Units are the CSS pixels of the
 * design (816 × 1056), so the file and the printed page share their measures.
 */
export const PDF_WIDTH = 816;
export const PDF_HEIGHT = 1056;

const REGULAR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

/** Only what the built-in font can draw; the rest shows as «?». */
const printable = (text: string) => [...text.normalize('NFC')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\s/g, ' ')]
  .map(c => ((c >= ' ' && c <= '~') || (c >= '\u00a1' && c <= '\u00ff') ? c : '?')).join('');

export function textWidth(text: string, size: number, bold = false): number {
  const widths = bold ? BOLD : REGULAR;
  let total = 0;
  for (const c of printable(text)) {
    // An accented letter is as wide as its base letter, except «í».
    const code = c.normalize('NFD').charCodeAt(0);
    total += c === 'º' || c === 'ª' ? 365 : c === 'í' ? 278 : widths[code - 32] ?? 556;
  }
  return (total * size) / 1000;
}

export function wrapText(text: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word;
    const joined = line ? `${line} ${rest}` : rest;
    if (textWidth(joined, size, bold) <= width) { line = joined; continue; }
    if (line) { lines.push(line); line = ''; }
    // A word longer than the line is cut.
    while (textWidth(rest, size, bold) > width) {
      let n = rest.length - 1;
      while (n > 1 && textWidth(rest.slice(0, n), size, bold) > width) n--;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines;
}

const escape = (text: string) => printable(text).replace(/[\\()]/g, '\\$&');
const n = (value: number) => String(Math.round(value * 0.75 * 100) / 100);

export class PdfDocument {
  private pages: string[][] = [[]];
  private image: { bytes: Uint8Array; width: number; height: number } | null = null;

  addPage() { this.pages.push([]); }
  private add(op: string) { this.pages[this.pages.length - 1].push(op); }

  /** `y` is the baseline. With `right`, `x` is where the text ends. */
  text(value: string, x: number, y: number, size: number, options: { bold?: boolean; right?: boolean; center?: boolean; white?: boolean } = {}) {
    const width = options.right || options.center ? textWidth(value, size, options.bold) : 0;
    const left = options.right ? x - width : options.center ? x - width / 2 : x;
    this.add(`BT ${options.white ? '1 g ' : '0 g '}/${options.bold ? 'B' : 'R'} ${n(size)} Tf ${n(left)} ${n(PDF_HEIGHT - y)} Td (${escape(value)}) Tj ET`);
  }
  line(x: number, y: number, width: number) { this.add(`0 G 0.75 w ${n(x)} ${n(PDF_HEIGHT - y)} m ${n(x + width)} ${n(PDF_HEIGHT - y)} l S`); }
  box(x: number, y: number, width: number, height: number, filled = false) {
    this.add(`0 g 0 G 0.75 w ${n(x)} ${n(PDF_HEIGHT - y - height)} ${n(width)} ${n(height)} re ${filled ? 'f' : 'S'}`);
  }
  jpeg(bytes: Uint8Array, pixels: { width: number; height: number }, x: number, y: number, size: number) {
    this.image = { bytes, ...pixels };
    const scale = size / Math.max(pixels.width, pixels.height);
    const w = pixels.width * scale, h = pixels.height * scale;
    this.add(`q ${n(w)} 0 0 ${n(h)} ${n(x + (size - w) / 2)} ${n(PDF_HEIGHT - y - (size + h) / 2)} cm /L Do Q`);
  }

  toBytes(): Uint8Array<ArrayBuffer> {
    const latin = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let size = 0;
    const push = (bytes: Uint8Array) => { parts.push(bytes); size += bytes.length; };
    const object = (id: number, head: string, body?: Uint8Array) => {
      offsets[id] = size;
      push(latin(`${id} 0 obj\n${head}\n`));
      if (body) { push(latin('stream\n')); push(body); push(latin('\nendstream\n')); }
      push(latin('endobj\n'));
    };
    push(latin('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'));
    const first = 6;
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] >>`);
    object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const image = this.image;
    if (image) object(5, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>`, image.bytes);
    else object(5, 'null');
    this.pages.forEach((ops, i) => {
      const content = latin(ops.join('\n'));
      object(first + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PDF_WIDTH)} ${n(PDF_HEIGHT)}] /Resources << /Font << /R 3 0 R /B 4 0 R >>${image ? ' /XObject << /L 5 0 R >>' : ''} >> /Contents ${first + i * 2 + 1} 0 R >>`);
      object(first + i * 2 + 1, `<< /Length ${content.length} >>`, content);
    });
    const start = size;
    push(latin(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`));
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }
}
