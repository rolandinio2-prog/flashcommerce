'use client';

import { useEffect, useRef, useState } from 'react';

import s from './store-page.module.css';

export type CategoryTab = { id: string; label: string };

/**
 * Design v3 "Category Tabs": underlined tabs pinned at the top while scrolling; the one in view is
 * marked and a tap jumps to it. `stickyTop` is how much of a computer screen the pinned bars cover.
 */
export default function CategoryTabs({ tabs, stickyTop = 72 }: { tabs: CategoryTab[]; stickyTop?: number }) {
  const [active, setActive] = useState<string | null>(tabs[0]?.id ?? null);
  const bar = useRef<HTMLDivElement>(null);
  const key = tabs.map((t) => t.id).join('|');

  useEffect(() => {
    const sections = tabs.map((t) => document.getElementById(t.id)).filter((el): el is HTMLElement => Boolean(el));
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;
    const top = window.matchMedia('(min-width: 1024px)').matches ? stickyTop : 72;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: `-${top}px 0px -60% 0px` },
    );
    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-observe only when the set of categories changes
  }, [key, stickyTop]);

  // Keep the active tab visible inside the bar.
  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active ?? '')}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [active]);

  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Categorías" className={s.tabs}>
      <style>{`[id^="menu-category-"],#menu-sauces{scroll-margin-top:64px}`}</style>
      <div ref={bar} className={s.tabsInner}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-tab={t.id}
            className={s.tab}
            aria-current={active === t.id ? 'true' : undefined}
            onClick={() => {
              setActive(t.id);
              const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
              document.getElementById(t.id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
