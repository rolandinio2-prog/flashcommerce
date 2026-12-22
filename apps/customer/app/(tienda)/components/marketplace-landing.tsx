import { AUCTION_STEPS, InfoCard, LIVE_STEPS } from './how-it-works';
import { MarketBar, MarketFooter, SELL_URL } from './marketplace-shared';
import s from './marketplace.module.css';

/* M5 presentation pages (design/marketplace/fastpay-marketplace.pen):
   «Cómo comprar en vivo y en subastas» Dxg7F / bsfna and «Vende en vivo y con subastas» IEZUA / NyVhy.
   Desvío: no example videos exist yet, so the hero shows only the text until there is one. */

function Landing({ eyebrow, title, intro, actions, sections, closing, closingAction }: {
  eyebrow: string;
  title: string;
  intro: string;
  actions: React.ReactNode;
  sections: { title: string; cards: { icon: Parameters<typeof InfoCard>[0]['icon']; title: string; text: string }[] }[];
  closing: string;
  closingAction: React.ReactNode;
}) {
  return (
    <div className={s.page}>
      <MarketBar back="/tiendas" />
      <main>
        <section className={s.landingHero} aria-labelledby="landing-title">
          <div className={s.content}>
            <p className={s.landingEyebrow}>{eyebrow}</p>
            <h1 id="landing-title" className={s.landingTitle}>{title}</h1>
            <p className={s.landingIntro}>{intro}</p>
            <div className={s.landingActions}>{actions}</div>
          </div>
        </section>
        {sections.map((sec, i) => (
          <section key={sec.title} className={s.landingSection} aria-labelledby={`landing-sec-${i}`}>
            <div className={s.content}>
              <h2 id={`landing-sec-${i}`} className={s.sectionTitle}>{sec.title}</h2>
              <ul className={s.infoCards}>{sec.cards.map((c) => <InfoCard key={c.title} {...c} />)}</ul>
            </div>
          </section>
        ))}
        <section className={s.landingClosing} aria-labelledby="landing-closing">
          <div className={s.content}>
            <div className={s.landingBand}>
              <h2 id="landing-closing" className={s.landingBandTitle}>{closing}</h2>
              {closingAction}
            </div>
          </div>
        </section>
      </main>
      <MarketFooter />
    </div>
  );
}

export function HowToBuyPage() {
  return (
    <Landing
      eyebrow="Para compradores"
      title="Cómo comprar en vivo y en subastas"
      intro="Mira a la tienda mostrar sus productos en directo, pide con «Lo quiero» o puja por un producto. Pagas con QR desde tu banco."
      actions={<><a href="/tiendas" className={s.landingPrimary}>Ver tiendas</a><a href="/tiendas/vivos" className={s.landingSecondary}>Ver vivos</a></>}
      sections={[
        { title: 'Comprar en un vivo', cards: LIVE_STEPS.map((st) => ({ icon: st.icon, title: st.title, text: st.detail })) },
        { title: 'Comprar en una subasta', cards: AUCTION_STEPS.map((st) => ({ icon: st.icon, title: st.title, text: st.detail })) },
      ]}
      closing="¿Listo para comprar?"
      closingAction={<a href="/tiendas" className={s.landingBandButton}>Ver tiendas</a>}
    />
  );
}

export function SellLivePage() {
  return (
    <Landing
      eyebrow="Para tiendas"
      title="Vende en vivo y con subastas"
      intro="Muestra tus productos en directo en YouTube o Facebook y recibe pedidos con «Lo quiero». Publica subastas y cobra con QR."
      actions={<a href={SELL_URL} className={s.landingPrimary}>Crear mi tienda</a>}
      sections={[
        { title: 'Lo que puedes hacer', cards: [
          { icon: 'live', title: 'Vende en vivo', text: 'Transmite en YouTube o Facebook. Tus clientes ven el vivo en FastPay y piden con «Lo quiero».' },
          { icon: 'gavel', title: 'Publica subastas', text: 'Elige el producto, la puja mínima y el tiempo. Gana la puja más alta.' },
          { icon: 'sparkles', title: 'Personaliza tu tienda', text: 'Colores, banner y promociones de tu marca.' },
          { icon: 'qr', title: 'Cobra con QR', text: 'El dinero llega a tu cuenta cada día.' },
        ] },
        { title: 'Cómo empezar', cards: [
          { icon: 'store', title: '1. Crea tu tienda', text: 'Regístrate, elige tu plan y carga tus productos.' },
          { icon: 'grid', title: '2. Elige un plan con En vivo', text: 'Al crear tu tienda ves qué planes incluyen En vivo y cuánto cuestan.' },
          { icon: 'live', title: '3. Empieza tu vivo', text: 'Pega el enlace de tu transmisión en Operación y tus clientes ya pueden pedir.' },
        ] },
      ]}
      closing="¿Listo para vender en vivo?"
      closingAction={<a href={SELL_URL} className={s.landingBandButton}>Crear mi tienda</a>}
    />
  );
}
