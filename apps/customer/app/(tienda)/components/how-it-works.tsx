import { MpIcon } from './marketplace-shared';
import type { IconName } from './fp-icons';
import s from './marketplace.module.css';

/* M5 «Así funciona» (design/marketplace/fastpay-marketplace.pen: UhTm5, NCS3s, Dxg7F, bsfna).
   Every sentence was checked against what the system does (design/marketplace/PLAN.md, Lote M5).
   There are no example videos yet, so the video frame of the design is left out until there is one. */

export type Step = { icon: IconName; title: string; text: string };

/** Short steps for the home block; the buyer page uses the longer `detail`. */
export const LIVE_STEPS: (Step & { detail: string })[] = [
  { icon: 'live', title: 'Entra al vivo', text: 'La tienda muestra sus productos en directo.', detail: 'Las tiendas en vivo aparecen en el inicio y en «En vivo». Entra y mira los productos en directo.' },
  { icon: 'bag', title: 'Pide con «Lo quiero»', text: 'Pides el producto sin salir del vivo.', detail: 'Cuando te guste un producto, tócalo en la lista del vivo y pídelo sin salir de la transmisión.' },
  { icon: 'qr', title: 'Paga con QR', text: 'Pagas desde tu banco y la tienda te lo entrega.', detail: 'Pagas desde la app de tu banco y sigues tu pedido hasta que la tienda te lo entrega.' },
];

export const AUCTION_STEPS: (Step & { detail: string })[] = [
  { icon: 'gavel', title: 'Mira la subasta', text: 'Ves el producto, la puja actual y el tiempo que queda.', detail: 'Ves el producto, la puja actual, la puja mínima y el tiempo que queda.' },
  { icon: 'timer', title: 'Puja antes del final', text: 'Si alguien puja al final, el tiempo se alarga un poco.', detail: 'Si alguien puja en los últimos segundos, el tiempo se alarga un poco para que todos puedan responder.' },
  { icon: 'check', title: 'Si ganas, pagas con QR', text: 'Recoges en la tienda o coordinas la entrega.', detail: 'Solo paga quien gana. Pagas desde tu banco y recoges en la tienda o coordinas la entrega.' },
];

export const HOW_TO_BUY_URL = '/tiendas/como-comprar';
export const SELL_LIVE_URL = '/vender/en-vivo';

/** The home block shown when nothing is on air: three steps and a link to the buyer page. */
export function HowItWorks({ steps, label }: { steps: Step[]; label: string }) {
  return (
    <div className={s.howBox}>
      <ol className={s.howSteps} aria-label={label}>
        {steps.map((st) => (
          <li key={st.title} className={s.howStep}>
            <span className={s.rubroIcon}><MpIcon name={st.icon} /></span>
            <span><span className={s.howTitle}>{st.title}</span><span className={s.howText}>{st.text}</span></span>
          </li>
        ))}
      </ol>
      <a href={HOW_TO_BUY_URL} className={s.howLink}>Mira cómo funciona<MpIcon name="chevron" className={s.howLinkIcon} /></a>
    </div>
  );
}

/** A card of the presentation pages (Dxg7F, bsfna, IEZUA, NyVhy). */
export function InfoCard({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <li className={s.infoCard}>
      <span className={s.rubroIcon}><MpIcon name={icon} /></span>
      <h3 className={s.infoTitle}>{title}</h3>
      <p className={s.infoText}>{text}</p>
    </li>
  );
}
