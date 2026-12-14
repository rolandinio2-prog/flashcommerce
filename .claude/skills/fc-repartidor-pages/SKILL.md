---
name: fc-repartidor-pages
description: Cómo crear o cambiar pantallas de la App Repartidor de FastPay (ingreso, entregas, nuevo envío, en camino, cobro en efectivo, código de entrega, ruta, avisos, mi cuenta, ganancias, cuenta para depósitos) en apps/driver. Úsala para cualquier pantalla de la página «App repartidor» de design/app/fastpay-app.pen.
---

# Pantallas de la App Repartidor

Lee antes `flashcommerce-contexto` y `flashcommerce-design-system`. Antes de programar, lee `apps/driver/AGENTS.md` (Next 16).

## Estructura

```
apps/driver/app/
  page.tsx                          elige negocio: env NEXT_PUBLIC_FLASH_TENANT_CODE, o DriverTenantGate en el móvil
  layout.tsx, globals.css           tokens, DriverPoppins y TODAS las clases fp-*
  components/driver-session-client.tsx   sesión del repartidor (ingreso, primer ingreso)
  components/driver-workspace.tsx        vistas y lista de entregas
  components/driver-earnings.tsx, driver-payout-account.tsx, driver-tracking-map.tsx
  components/native-bridge-installer.tsx Capacitor (avisos push, ubicación)
apps/driver/lib/  flash-api.ts (cliente propio), driver-tracking-state.ts, money.ts, native-bridge.ts
```

## No hay rutas: hay vistas

La app es **una página**. Cada pantalla del diseño es un valor de `view` en `driver-workspace.tsx`:

```ts
const [view,setView]=useState<'list'|'detail'|'route'|'account'|'cash'|'pod'|'notices'|'deposit'|'earnings'>('list');
```

Para agregar una pantalla:
1. Suma el valor a la unión de `view`.
2. Rinde su rama.
3. Si va en la barra inferior, agrégala a `<nav className="fp-bottom-nav" aria-label="Navegación principal">` en `driver-workspace.tsx` (Entregas, Ruta, Avisos y Cuenta; en Pencil es `Tab Bar Repartidor` czjne). Las vistas de tarea (`cash`, `pod`, `detail`, `deposit`, `earnings`) ocultan esa barra: añade ahí la vista nueva si también es de tarea.
4. Una pantalla grande va en su propio archivo en `components/`, como `driver-earnings.tsx`.

Las urgencias se muestran como `alertdialog` a pantalla completa (patrón «Nuevo envío asignado»): `role="alertdialog" aria-modal="true" aria-labelledby`, más una acción principal `fp-primary fp-next` y una secundaria `fp-later`.

## Estilos

- No hay CSS Modules: se usan clases globales `fp-*` en `app/globals.css` (`fp-panel`, `fp-delivery`, `fp-primary`, `fp-next`, `fp-later`…). Reutilízalas, y las clases nuevas van en el mismo archivo con prefijo `fp-`.
- Tokens con los mismos nombres. Corre `node .claude/skills/fastpay-pencil/scripts/check-css-tokens.mjs`.
- Se usa en la calle, con una sola mano:
  - acción principal abajo;
  - áreas táctiles de 44 px o más;
  - texto de 12 px o más, y montos grandes con `tabular-nums`.

## Gating

- El repartidor solo existe si la tienda tiene el producto `DELIVERY`, o delivery propio (V6). La API solo le asigna envíos de su negocio. La app no consulta `/ops/access`.
- «Cobro en efectivo» aparece solo en entregas con `cashOnDelivery` (lo indica la entrega, no la app).
- Ganancias y depósitos (LQ4) dependen de que la cuenta para depósitos esté registrada. Muestra el estado que devuelve la API («con corrección», «efectivo pendiente»).

## Diseños

`design/app/fastpay-app.pen`, página «App repartidor» (390 px):
- Ingreso `p23eXJ` y Primer ingreso `RbSLy`;
- Entregas `XTuUb`, sin entregas `S3jZaC` y con envío nuevo `w9glkh`;
- Nuevo envío asignado `itenH`, En camino `zMuec` y Listo para salir `KYVJ2`;
- Cobro en efectivo `xyXI1` y Código de entrega `nHFYB`;
- Ruta `cQlaX` y Avisos `Qt6q8`;
- Mi cuenta `E6NYpE` y `w7JT6L`;
- Mis ganancias `amX0o` y `GoYFW`;
- Cuenta para depósitos `jqH7F` y `DJ4dq`.

Revisar a 360 y 390. Las acciones usan `disabled` y `aria-busy`, con la etiqueta «Procesando…».
