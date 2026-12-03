'use client';

import { useEffect, useRef, useState } from 'react';

export type CategoryTab = { id: string; label: string };

/**
 * Audit mockup v2: the store's categories stay pinned at the top while scrolling; the one in view is
 * marked and a tap jumps to it.
 */
export default function CategoryTabs({ tabs }: { tabs: CategoryTab[] }) {
  const [active, setActive] = useState<string | null>(tabs[0]?.id ?? null);
  const bar = useRef<HTMLDivElement>(null);
  const key = tabs.map((t) => t.id).join('|');

  useEffect(() => {
    const sections = tabs.map((t) => document.getElementById(t.id)).filter((el): el is HTMLElement => Boolean(el));
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-72px 0px -60% 0px' },
    );
    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-observe only when the set of categories changes
  }, [key]);

  // Keep the active tab visible inside the bar.
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active ?? '')}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [active]);

  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Categorías" className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
      <style>{`[id^="menu-category-"],#menu-sauces{scroll-margin-top:64px}`}</style>
      <div ref={bar} className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-tab={t.id}
            aria-current={active === t.id ? 'true' : undefined}
            onClick={() => {
              setActive(t.id);
              document.getElementById(t.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${active === t.id ? 'bg-zinc-950 text-white' : 'bg-zinc-100 text-zinc-800'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
