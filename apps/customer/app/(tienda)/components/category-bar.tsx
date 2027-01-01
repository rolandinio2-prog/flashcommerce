"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "./fp-icons";
import c from "./store-coleccion.module.css";

type Item = { id: string | null; name: string; photo?: string | null };

function CategoryPhoto({ src }: { src: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const img = useRef<HTMLImageElement>(null);
  // The page arrives with the photo in its HTML: one that failed before React was ready gave no onError. Asking again does.
  useEffect(() => {
    const el = img.current;
    if (el?.complete && !el.naturalWidth) el.src = src;
  }, [src]);
  // Decorative: the name is next to it. A photo that does not load leaves only the name.
  // eslint-disable-next-line @next/next/no-img-element -- tenant media served by the API
  return src === failed ? null : <img ref={img} src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />;
}

/** Categories with a photo to filter the catalog (design/modelos/fastpay-modelos.pen: LgVTP computer, dDhRs phone, rbo2c states). */
export function CategoryBar({ items, value, onChange }: { items: Item[]; value: string | null; onChange: (id: string | null) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ back: false, next: false });

  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const back = el.scrollLeft > 2;
    const next = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setMore((m) => (m.back === back && m.next === next ? m : { back, next }));
  }, []);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const cell of el.children) observer.observe(cell);
    return () => observer.disconnect();
  }, [measure, items.length]);

  const scrollTo = (left: number) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.current?.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  };
  // The chosen category stays in view, also when it was chosen in «Compra por categoría». Only sideways: the page does not move.
  useEffect(() => {
    const el = track.current;
    const cell = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !cell) return;
    const pad = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0;
    const box = el.getBoundingClientRect();
    const own = cell.getBoundingClientRect();
    if (own.left < box.left + pad) scrollTo(el.scrollLeft + own.left - box.left - pad);
    else if (own.right > box.right - pad) scrollTo(el.scrollLeft + own.right - box.right + pad);
  }, [value]);

  const step = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const left = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + direction * el.clientWidth * 0.6));
    // At the end this arrow goes away: the focus moves to the category at that end instead of getting lost.
    if (left <= 2 || left >= el.scrollWidth - el.clientWidth - 2) {
      (direction === 1 ? el.lastElementChild as HTMLElement : el.firstElementChild as HTMLElement).focus({ preventScroll: true });
    }
    scrollTo(left);
  };

  return (
    <div className={c.categories} data-back={more.back || undefined} data-next={more.next || undefined}>
      <div ref={track} role="group" aria-label="Filtrar por categoría" className={c.track} onScroll={measure}>
        {items.map((item) => (
          <button key={item.id ?? "todo"} type="button" aria-pressed={value === item.id} data-photo={item.photo ? "" : undefined} onClick={() => onChange(item.id)}>
            {item.photo && <CategoryPhoto src={item.photo} />}
            <span>{item.name}</span>
          </button>
        ))}
      </div>
      {more.back && <button type="button" className={`${c.arrow} ${c.arrowBack}`} aria-label="Ver categorías anteriores" onClick={() => step(-1)}><Icon name="chevron" size={20} /></button>}
      {more.next && <button type="button" className={c.arrow} aria-label="Ver más categorías" onClick={() => step(1)}><Icon name="chevron" size={20} /></button>}
    </div>
  );
}
