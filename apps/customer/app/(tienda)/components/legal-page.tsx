import type { ReactNode } from "react";

import { LEGAL } from "../../../lib/legal";
import { Icon } from "./fp-icons";
import s from "./legal-page.module.css";

export interface LegalSection { title: string; body: ReactNode[] }

/** «Política de privacidad» and «Términos» (Pencil S5c9i, design/auth/PLAN.md). */
export default function LegalPage({ title, sections, other }: {
  title: string; sections: LegalSection[]; other: { href: string; label: string };
}) {
  return (
    <main className={s.page}>
      <article className={s.content}>
        <a href="/tiendas" className={s.back} aria-label="Ir a las tiendas"><Icon name="back" size={20} /></a>
        <header className={s.head}>
          <h1>{title}</h1>
          {LEGAL.draft
            ? <p className={s.draft}>Borrador en revisión. Todavía no está vigente.</p>
            : <p className={s.since}>Vigente desde el {LEGAL.since}</p>}
        </header>
        {sections.map((section) => (
          <section key={section.title} className={s.section}>
            <h2>{section.title}</h2>
            {section.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </section>
        ))}
        <p className={s.other}><a href={other.href}>{other.label}</a></p>
      </article>
    </main>
  );
}
