import type { DeliveryCheckoutPreview } from '../../../lib/flash-api';
import { formatMoney } from '../../../lib/money';
import { Icon } from './fp-icons';
import styles from './order-design.module.css';

/** T5 (gWo3J): the delivery check under the address; the amounts live in the checkout totals. */
export default function DeliveryQuoteSummary({ quote, busy, waiting, contactMissing }: {
  quote: DeliveryCheckoutPreview | null; busy: boolean; waiting: boolean;
  /** The address is there, but the quote also needs the name and the phone. */ contactMissing: boolean;
}) {
  return <section aria-label="Envío" className={styles.deliveryCheck} aria-busy={busy}>
    <div aria-live="polite" aria-atomic="true">
      {quote ? <>
        <p className={styles.deliveryOk}><Icon name="check" size={18} />Entregamos en esta dirección</p>
        <p>{quote.deliveryMode === 'JOINED_EXISTING'
          ? 'Se suma a tu envío anterior sin otro cargo. Sale cuando todos los productos estén listos.'
          : `Llega en ${quote.eta.minMinutes}–${quote.eta.maxMinutes} min desde que se confirma tu pedido.`}</p>
        <p>{/^zona\b/i.test(quote.zone.name) ? quote.zone.name : `Zona: ${quote.zone.name}`}. Mínimo de productos: {formatMoney(quote.minimumOrder, quote.currency)}</p>
      </> : <p role="status">{busy ? 'Calculando el envío…' : contactMissing ? 'Completa tu nombre y celular para calcular el envío.' : waiting ? 'Elige tu dirección para calcular el envío.' : 'El envío se calcula antes de confirmar.'}</p>}
    </div>
  </section>;
}
