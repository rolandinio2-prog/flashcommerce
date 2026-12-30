'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import s from './store-page.module.css';

export type CategoryTab = { id: string; label: string };

/** T4 (d69kxx, xgr63): in a small catalog the categories filter the only grid, with «Todo» first. */
export function CategoryFilter({ options, value, onChange }: { options: CategoryTab[]; value: string | null; onChange: (id: string | null) => void }) {
  if (options.length < 2) return null;
  return (
    <div className={`${s.tabs} ${s.filter}`}>
      <div className={s.tabsRow}>
        <div role="group" aria-label="Filtrar por categoría" className={s.tabsInner}>
          {[{ id: null, label: 'Todo' }, ...options].map((o) => (
            <button key={o.id ?? 'todo'} type="button" className={s.tab} aria-pressed={value === o.id}
              onClick={(e) => { onChange(o.id); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Design v3 "Category Tabs": underlined tabs pinned at the top while scrolling; the one in view is
 * marked and a tap jumps to it. `action` stays still at the end of the bar while the categories scroll.
 */
export default function CategoryTabs({ tabs, action, heading }: { tabs: CategoryTab[]; action?: ReactNode; heading?: ReactNode }) {
  const [active, setActive] = useState<string | null>(tabs[0]?.id ?? null);
  const bar = useRef<HTMLElement>(null);
  const key = tabs.map((t) => t.id).join('|');

  useEffect(() => {
    const sections = tabs.map((t) => document.getElementById(t.id)).filter((el): el is HTMLElement => Boolean(el));
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;
    let observer: IntersectionObserver | undefined;
    const watch = () => {
      observer?.disconnect();
      // The sections' scroll margin already says how much of the screen the pinned bars cover.
      const top = Math.round(parseFloat(getComputedStyle(sections[0]).scrollMarginTop) || 64) + 8;
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          if (visible[0]) setActive(visible[0].target.id);
        },
        { rootMargin: `-${top}px 0px -60% 0px` },
      );
      sections.forEach((el) => observer?.observe(el));
    };
    watch();
    window.addEventListener('resize', watch);
    return () => { observer?.disconnect(); window.removeEventListener('resize', watch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-observe only when the set of categories changes
  }, [key]);

  // Keep the active tab visible inside the bar. Only the bar scrolls: the page may have left it behind.
  useEffect(() => {
    const el = bar.current;
    const tab = el?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active ?? '')}"]`);
    if (!el || !tab) return;
    const outer = el.getBoundingClientRect();
    const inner = tab.getBoundingClientRect();
    el.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2);
    el.scrollTop += inner.top + inner.height / 2 - (outer.top + outer.height / 2);
  }, [active]);

  if (tabs.length < 2 && !action && !heading) return null;
  return (
    <div className={s.tabs}>
      <style>{`[id^="menu-category-"],#menu-sauces{scroll-margin-top:64px}`}</style>
      <div className={s.tabsRow}>
        {heading}
        <nav ref={bar} aria-label="Categorías" className={s.tabsInner}>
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
        </nav>
        {action}
      </div>
    </div>
  );
}
