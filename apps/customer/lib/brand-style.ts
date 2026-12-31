import type { CSSProperties } from "react";

/** P3: the published brand color replaces FastPay red for actions; it always reads well on white (4.5:1). */
export function brandStyle(color: string | null | undefined): CSSProperties | undefined {
  if (!color || !/^#[0-9A-Fa-f]{6}$/.test(color)) return undefined;
  return {
    "--primario": color,
    "--primario-hover": `color-mix(in srgb, ${color} 85%, black)`,
    "--primario-pressed": `color-mix(in srgb, ${color} 72%, black)`,
    "--primario-suave": `color-mix(in srgb, ${color} 10%, white)`,
    "--primario-texto": `color-mix(in srgb, ${color} 85%, black)`,
  } as CSSProperties;
}
