---
name: fc-platform-pages
description: Cómo crear o cambiar páginas de la consola de plataforma de FastPay (operador de FastPay: negocios, alta guiada, precios de planes, verificaciones, depósitos, conciliación) en apps/customer/app/(platform). Úsala para cualquier pantalla de /platform o «Plataforma, …» de los .pen.
---

# Páginas de Platform (consola del operador de FastPay)

Lee antes `flashcommerce-contexto` y `flashcommerce-design-system`.

## Estructura

```
apps/customer/app/(platform)/
  platform/page.tsx              envoltorio de servidor (metadata + <PlatformConsole/>)
  _components/platform-console.tsx   shell: sesión de operador, TopBar, View y router por query
  _components/platform-*.tsx     una vista por archivo: billing, onboarding, payouts, reconciliation, verifications
  _components/platform-ui.tsx    Field y otras piezas de formulario
  _components/platform-errors.ts mensajes de error
  _components/platform.module.css   tokens + estilos de la consola
  _lib/platform-api.ts           cliente de la API /platform
```

## La consola no usa rutas por página

Es **una ruta** (`/platform`) con vistas, definidas en `platform-console.tsx`:

```ts
type View = { page: "list" } | { page: "prices" } | { page: "payouts" } | { page: "verify" } | { page: "new" } | { page: "business"; id: string };
// URL: ?ver=precios | depositos | verificar | nuevo, ?negocio=<id>   (pushState)
```

Para agregar una vista nueva:
1. Suma la variante a `View`.
2. Agrega su lectura y escritura de query: el lector de `?ver=` y la función que arma `q` con `pushState`.
3. Si va en la navegación principal, agrégala al arreglo `nav` de `TopBar`.
4. Rinde la vista en el cuerpo, como `view.page === "payouts" && <PayoutsPage operator={operator} />`.
5. Crea `_components/platform-<vista>.tsx`, con `"use client"` y un comentario con el lote y los IDs de Pencil.
6. Agrega las llamadas a `_lib/platform-api.ts`, con tipos.

`page.tsx` no cambia salvo el título:

```tsx
import PlatformConsole from "../_components/platform-console";
export const metadata = { title: "Consola FlashCommerce Cloud", robots: { index: false, follow: false } };
export default function PlatformPage() { return <PlatformConsole />; }
```

## Gating

- Solo entra el operador de plataforma, con su sesión propia (no es la sesión del personal de la tienda). No uses `getOperationsCapabilities` aquí.
- La consola **edita** el gating de los negocios: productos (`tenant_products`), servicios ofrecidos (`PATCH /platform/tenants/:id/services`), planes y precios, suspensión y videos. Cada cambio queda auditado en la API.

## Diseños

- Archivo `design/platform/fastpay-platform.pen`:
  - P1: `OfimC`, `BeDUl`, `raG19`, `Vb905`, `i9Vnvf`;
  - P2: `Z3ykqc`, `dCM5B`;
  - P4: `lZdSz`, `o3WxYk`, `AA3lp`, `Jtjyf`, `tIa0B`, `oMknk`;
  - P5: `cgXBO`.
- Archivo `design/marketplace/fastpay-marketplace.pen`:
  - `T1q9yn` (Por verificar);
  - `GwDra` (Pedir corrección);
  - `k5rOIg` (Planes);
  - `J5mG3v` (Altas).
- Base 1440 × 900, que se revisa a 1280 y 1024. Es una consola de escritorio: un ancho de 360 px no es requisito.

## Convenciones vistas en el código

- Formularios con `Field` y su `label`, `htmlFor`, ayuda y error ligados con `aria-describedby`. Los grupos usan `aria-labelledby`.
- Para confirmar se usa un panel o diálogo propio, nunca `window.confirm`. El foco queda atrapado en el panel y vuelve al botón que lo abrió.
- Montos con `tabular-nums`.
- Los mensajes de error vienen de `platform-errors.ts` o de `e.message` de la API, que ya está en español.
