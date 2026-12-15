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
3. Si va en la barra inferior, agrégala a `<nav className="fp-bottom-nav" aria-label="Navegación principal">` en `driver-workspace.tsx` (Entregas, Ruta, Avisos y Cuenta; en Pencil es `Tab Bar Repartidor` czjne). Solo `cash`, `pod` y `deposit` ocultan esa barra (`!['cash','pod','deposit'].includes(view)`). `detail` la muestra con «Entregas» como actual y `earnings` con «Cuenta», como en los diseños.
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

## Diseños: vista ↔ pantalla de Pencil

`design/app/fastpay-app.pen`, página «App repartidor» (390 px). Si `get_app_state` no lo lista, pide al usuario que lo abra; no busques el repartidor en otros .pen.

| Vista / componente | Pantalla Pencil | Alineada al diseño |
|---|---|---|
| Ingreso (`driver-session-client`) | `p23eXJ` | PR #138 |
| Primer ingreso, «Crea tu contraseña» (`passwordChangeRequired`) | `RbSLy` | PR #137 |
| `list` | `XTuUb` (una en curso), `S3jZaC` (sin entregas), `w9glkh` (envío nuevo) | PR #139 |
| `detail` | aceptada = tarjeta de `XTuUb`; recogido `KYVJ2`; en camino `zMuec` | PR #140 |
| `cash` | `xyXI1` | PR #141 |
| `pod` (comparte formulario con `cash`) | `nHFYB` | PR #142, #143 |
| `account` | `E6NYpE` (sin ganancias), `w7JT6L` (con ganancias) | PR #144 |
| `earnings` (`driver-earnings.tsx`) | `amX0o`, `GoYFW` | PR #145 |
| `deposit` (`driver-payout-account.tsx`) | `jqH7F`, `DJ4dq` | PR #147 |
| `route` (`driver-tracking-map.tsx`) | `cQlaX` | PR #148 |
| `notices` | `Qt6q8` | PR #149 |
| Nuevo envío asignado (`alertdialog fp-incoming`, con la cabecera de la app por la prop `header`) | `itenH` | PR #150 |

No existen en Pencil: «Primeros pasos» del repartidor, «entregado», recuperar contraseña ni los estados de error, carga y varias entregas en curso. Sin diseño aprobado no se programa una pantalla nueva.

Revisar a 360 y 390. Las acciones usan `disabled` y `aria-busy`; la etiqueta de carga puede ser específica («Ingresando…», «Guardando…») o «Procesando…».

## Pendientes conocidos (no los resuelvas sin preguntar)

- **API:** `/driver/deliveries/active` no trae el tiempo de viaje («unos 6 min») ni cuánto falta para que el pedido esté listo («Listo en 5 min»).
- **Datos que ya vienen de la API** (usa `apps/driver/lib/delivery-labels.ts`, no escribas nombres de negocio a mano):
  - `/driver/me` → `tenant.name`; `placeName` arma «Mr. Pollo, Sucursal Equipetrol» y `pickupName` no antepone el negocio en un pedido de courier, porque se recoge en el cliente;
  - `/driver/deliveries/active` → `assignment.assignedAt`, `pickedUpAt` y `arrivedAt`; `stepTime` arma «Asignado / Recogido / Llegaste hace N min»;
  - son opcionales en `flash-api.ts`: con una API anterior se muestra el código del negocio y el estado de la entrega.
  - El pin de la sucursal en el mapa es el mismo para todos los negocios («S»).
  - La web y el teléfono piden el código del negocio una vez (`driver-tenant-gate.tsx`) y lo recuerdan. `NEXT_PUBLIC_FLASH_TENANT_CODE` solo se usa en un despliegue para un único negocio.
- **Diseño:**
  - el margen lateral es de 16 px en todas las vistas y Pencil pide 20; cambiarlo afecta a toda la app;
  - «Avisos» ya usa el título de 26/700 de Qt6q8 (`fp-account-heading`, solo en esta vista); «Ruta» no muestra título (`sr-only`, como pide cQlaX);
  - el trazo de los iconos es de 1,8 en toda la app (lucide usa 2).
- **Decisiones del usuario abiertas:**
  - «Ventana estimada del pedido» en `detail`;
  - el título «Mis entregas» y «Actualizar entregas» en `list`;
  - «Cerrar sesión» en `RbSLy`.
- **Decisiones tomadas (2026-12-15):**
  - se mantiene «No le pidas su código de recuperación.» en `pod`;
  - se aprobaron «Por depositar», el mensaje de error de ganancias y «Reintentar»;
  - se acepta la píldora «GPS activo» de 36 px con borde `$linea` en Ruta y en Mis entregas.
- Anota cada paso a código en `design/app/PLAN.md` («Paso a código»).

## Despliegue y móvil

- La web (`driver.fastpay.com.bo`) se despliega sola con `cutover.py`, en un release solo con el servicio `driver`.
- La app del teléfono es un **export estático** (`FLASH_MOBILE=1`) empaquetado con Capacitor. Los cambios llegan al teléfono solo con un APK o una build de TestFlight nuevos. No uses nada que rompa el export: nada de rutas dinámicas de servidor ni `fetch` en el servidor.
