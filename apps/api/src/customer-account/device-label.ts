/** Short name of a device for «Dónde está abierta tu cuenta». Never an identifier. */
export function deviceLabel(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : null;
  // The FastPay apps are web views: Android marks them with «; wv» and iOS leaves «Safari/» out.
  const app =
    /; wv\)/.test(ua) ||
    (/iPhone|iPad/.test(ua) && !!ua && !/Safari\//.test(ua));
  const browser = app
    ? 'App'
    : /EdgA?\/|EdgiOS\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /SamsungBrowser\//.test(ua)
          ? 'Samsung Internet'
          : /Firefox\/|FxiOS\//.test(ua)
            ? 'Firefox'
            : /Chrome\/|CriOS\//.test(ua)
              ? 'Chrome'
              : /Safari\//.test(ua)
                ? 'Safari'
                : 'Navegador';
  return system ? `${browser} en ${system}` : 'Dispositivo desconocido';
}
