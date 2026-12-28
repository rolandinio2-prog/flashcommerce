/**
 * Saves the payment QR on this device. The FastPay app is a WebView without downloads: there the image goes
 * through the phone's share sheet («Guardar imagen», the bank's app) with the Filesystem and Share plugins,
 * which older app versions do not have. An iPhone browser also shares it, because its downloads never reach
 * the photos; everything else downloads the file.
 */
export type SavedQr = 'DOWNLOADED' | 'SHARED' | 'CLOSED' | 'UNSUPPORTED';

type NativePlugins = {
  Filesystem?: { writeFile(options: { path: string; data: string; directory: 'CACHE' }): Promise<{ uri: string }> };
  Share?: { share(options: { title: string; files: string[] }): Promise<unknown> };
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean; Plugins?: NativePlugins };

const closed = (error: unknown) => (error instanceof DOMException && error.name === 'AbortError') || (error instanceof Error && /cancel/i.test(error.message));

export async function saveQrImage(dataUrl: string, name: string): Promise<SavedQr> {
  const [head, base64] = dataUrl.split(',');
  const capacitor = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (capacitor?.isNativePlatform?.()) {
    const { Filesystem, Share } = capacitor.Plugins ?? {};
    if (!Filesystem || !Share || !capacitor.isPluginAvailable?.('Filesystem') || !capacitor.isPluginAvailable('Share')) return 'UNSUPPORTED';
    const { uri } = await Filesystem.writeFile({ path: name, data: base64, directory: 'CACHE' });
    try { await Share.share({ title: 'QR de pago', files: [uri] }); return 'SHARED'; } catch (error) { if (closed(error)) return 'CLOSED'; throw error; }
  }
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/png';
  const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type });
  // An iPad says it is a Mac, but a Mac has no touch screen.
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (apple && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'SHARED'; } catch (error) { if (closed(error)) return 'CLOSED'; /* Otherwise download it. */ }
  }
  const href = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return 'DOWNLOADED';
}
