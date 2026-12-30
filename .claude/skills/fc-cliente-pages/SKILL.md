---
name: fc-cliente-pages
description: Cómo crear o cambiar páginas de la App Cliente de FastPay (comprador) — marketplace, búsqueda, tienda, prenda y tallas, carrito, checkout, pago QR, seguimiento, mis pedidos, en vivo, subasta, seguir tienda y videos — en apps/customer/app/(tienda). Úsala para cualquier pantalla de «App clientes» de fastpay-app.pen o del marketplace en fastpay-marketplace.pen.
---

# Páginas de la App Cliente (comprador)

Lee antes `flashcommerce-contexto` y `flashcommerce-design-system`.

## Estructura

```
apps/customer/app/(tienda)/
  page.tsx                         / (inicio = marketplace)
  tiendas/page.tsx, buscar/, todas/, vivos/, pedidos/   marketplace
  tienda/[tenant]/[branch]/, tienda/[tenant]/           tienda (marca y sucursal)
  menu/[tenant]/[branch]/, menu/[tenant]/               tienda (ruta antigua, misma UI)
  live/[tenant]/[branch]/ (+ qr/)                       en vivo
  videos/[tenant]/[branch]/                             videos
  track/[trackingToken]/                                seguimiento (con su propio *-client y module.css)
  vender/, vender/confirmar/                            alta de tienda (vendedor)
  components/                                           TODO el código cliente del grupo
```

La lógica vive en hooks `use-*.ts`: `use-cart`, `use-order-submission`, `use-order-payment`, `use-delivery-quote`, `use-order-vault`… El estado compartido vive en contextos `*-context.tsx`: `catalog-context`, `checkout-context`, `order-tracking-context` y `orders-vault-context`. Úsalos y no dupliques estado.

## Plantilla de página (patrón real)

`page.tsx` es un **envoltorio de servidor fino**: metadata más un componente de `components/`.

```tsx
import { MarketplaceLives } from '../../components/marketplace-pages';

export const metadata = { title: 'En vivo y subastas | FastPay', robots: { index: false, follow: false } };

export default function Page() {
  return <MarketplaceLives />;
}
```

- Las rutas dinámicas reciben `params`. En Next 16 es una promesa: lee `node_modules/next/dist/docs` y copia una ruta vecina, por ejemplo `tienda/[tenant]/[branch]/page.tsx`.
- El componente va en `components/<area>-*.tsx` con `"use client"`, su `*.module.css` y un comentario con el lote y los IDs de Pencil.

## Patrón de carga y error (de `marketplace-pages.tsx`)

```tsx
{failed && !feed && <p role="alert" className={s.error}>No pudimos cargar los vivos. Revisa tu conexión y vuelve a intentarlo.</p>}
```

- Si hay datos viejos, se muestran; el error solo reemplaza la vista cuando no hay nada.
- Para el estado vacío, usa la pantalla dibujada («…, sin pedidos»), no un texto genérico.

## Gating en el comprador

- El comprador no tiene sesión del personal. Lo que puede hacer lo dice la API pública de la sucursal: servicios ofrecidos, estados de la sucursal, si cobra con QR y si tiene LIVE o videos.
  - Los modos de `checkout-mode-selector.tsx` solo aparecen si la sucursal los ofrece y los tiene `ENABLED`. Si están en `DRAINING`, se muestran como «no acepta nuevos pedidos».
  - En vivo, subasta y «seguir tienda» requieren el producto `LIVE` de la tienda.
  - Mesas y reservas requieren `DINE_IN` y `RESERVATIONS` (solo rubro Comida). La regla del rubro la resuelve el servidor: **no preguntes `business_category` en la UI**.
- El marketplace solo lista tiendas verificadas.
- «Mis pedidos» no tiene cuenta: usa la bóveda local (`use-order-vault`, `orders-vault-dialog`) y el código de recuperación (`recovery-login`, `recovery-code-input`).

## Diseños

- `design/app/fastpay-app.pen`, página «App clientes» (390 px):
  - Inicio `EV2df`, Tienda `R9etNd`, Carrito `hIQpG`, Checkout `Y8JFN`;
  - Pago QR `av21a` y `yAcV0`;
  - Seguimiento `JoCwX` y sus variantes (`PfRzd`, `sytUg`, `TFLOU`, `fuUGe`, `upP4o`, `f2hmP`);
  - En vivo `AeA89` y sus variantes;
  - Buscar `vz2My`, Mis pedidos `t1cYg`, Código de recuperación `YxYQf`;
  - Prenda `fiVZb` y `ygShx`.
- `design/marketplace/fastpay-marketplace.pen`:
  - M1 `s8VQM` y `Xt6TO`;
  - M2 `IPtaa` y `Z95o5L`;
  - T1 Tienda `jzwZf` y `k9wBu5`;
  - T3 Subasta `v0GVD` y `zMzv2`;
  - Todos los vivos `TBrxg` y `oIQ5U`;
  - Todas las tiendas `mcas7` y `CzXbP`;
  - Mis pedidos `alsdC`, `JrvCQ`, `z0oWK` y `cL6rA`.
- Tienda en computadora: `design/web/fastpay-web.pen`, W1 y W1b (estilos Vitrina, Mostrador y Libreta, que salen de `tenant_branding`).
- Modelos por rubro (Fogón, para comida): `design/modelos/fastpay-modelos.pen` y su `PLAN.md`. El servidor decide cuáles se ofrecen (`store-models.ts`).
- Tamaños de revisión: celular a 360 y 390; computadora a 1440, 1280 y 1024.

## Convenciones

- Es una app instalable (Capacitor):
  - respeta `--safe-top`;
  - el control de zoom (`customer-page-zoom-guard`, `data-customer-order-page`);
  - los enlaces profundos (`native-deep-links`);
  - campos con un tamaño de 16 px o más en táctil.
- El color de la tienda (por ejemplo `#7B2D8E` en los diseños) **no es un token**: sale de la configuración de cada tienda.
- Dinero con `lib/money.ts`. Cuentas regresivas del QR con `qr-countdown.tsx`.
