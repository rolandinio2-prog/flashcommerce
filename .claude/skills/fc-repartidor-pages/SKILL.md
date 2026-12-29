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
  components/driver-workspace.tsx        vistas, lista de entregas, avisos y Mi cuenta
  components/driver-delivery-screen.tsx  el envío: oferta, mapa con hoja y siguiente paso
  components/driver-steps.tsx            cobro, código y pedido entregado
  components/driver-icons.tsx            Icon
  components/driver-earnings.tsx, driver-payout-account.tsx, driver-tracking-map.tsx
  components/native-bridge-installer.tsx Capacitor (avisos push, ubicación)
apps/driver/lib/  flash-api.ts (cliente propio), driver-tracking-state.ts, money.ts, native-bridge.ts,
                  delivery-steps.ts (qué paso sigue, distancias, montos rápidos), use-online.ts (señal)
```

## No hay rutas: hay vistas

La app es **una página**. Cada pantalla del diseño es un valor de `view` en `driver-workspace.tsx`:

```ts
const [view,setView]=useState<'list'|'detail'|'account'|'cash'|'pod'|'done'|'notices'|'deposit'|'earnings'>('list');
```

Para agregar una pantalla:
1. Suma el valor a la unión de `view`.
2. Rinde su rama.
3. Si va en la barra inferior, agrégala a `<nav className="fp-bottom-nav" aria-label="Navegación principal">` en `driver-workspace.tsx` (Entregas, Ganancias, Avisos y Cuenta; en Pencil es `Tab Bar Repartidor 2`, IEtbh). La ocultan `cash`, `pod`, `done`, `deposit` y el envío sin aceptar.
4. Una pantalla grande va en su propio archivo en `components/`, como `driver-earnings.tsx`.

Con un solo envío, «Entregas» abre directamente su pantalla: el mapa arriba, una hoja con el destino y el cobro, y abajo un solo botón con el siguiente paso (`next` y `step` en `lib/delivery-steps.ts`). No hay pestaña «Ruta». Con varios envíos se muestra la lista.

Las urgencias se muestran como `alertdialog` a pantalla completa (patrón «Nuevo envío asignado»): `role="alertdialog" aria-modal="true" aria-labelledby`, más una acción principal `fp-primary fp-next` y una secundaria `fp-later`.

## Estilos

- No hay CSS Modules: se usan clases globales `fp-*` en `app/globals.css` (`fp-panel`, `fp-delivery`, `fp-primary`, `fp-next`, `fp-later`, `fp-sheet`, `fp-live-bar`…). Reutilízalas, y las clases nuevas van en el mismo archivo con prefijo `fp-`.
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
| Barra inferior | `IEtbh` | lote 7 |
| `list` | `MOaR7` (en turno), `gLJEl` (fuera de turno); pausa y ubicación en `B3M3fi`, `S0PiTO`, `j2fzi` | lote 7 |
| Envío nuevo (`OfferScreen`, también como `alertdialog`) | `tHkGi` | lote 7 |
| `detail` (`DeliveryScreen`) | `WJ8cs`, `HoyJI`, `m9df9`, `U16YSu`, `vhzhs` (sin señal) | lote 7 |
| `cash` (`CashStep`) | `dvnhx`, `af4e9` | lote 7 |
| `pod` (`CodeStep`) | `Zcgzf` | lote 7 |
| `done` (`DeliveredScreen`) | `aIhrz` | lote 7 |
| `earnings` | `JbZV3`, `KMg0S` | lote 7 |
| `notices` | `e9BZz` | lote 7 |
| `account` | `kRwl1` | lote 7 |
| Ingreso incorrecto | `FeMV6` | lote 7 |
| `deposit` (`driver-payout-account.tsx`) | `jqH7F`, `DJ4dq` | PR #147 |
| «Problema» | `GSrHU`, `vEpg4`, `PBd0X` | hecho (`driver-problem.tsx`); el aviso en Ops está en `design/web/PLAN.md`, T7b |

No existen en Pencil: «Primeros pasos» del repartidor, recuperar contraseña ni los estados de carga y varias entregas en curso. Sin diseño aprobado no se programa una pantalla nueva.

Revisar a 360 y 390. Las acciones usan `disabled` y `aria-busy`; la etiqueta de carga puede ser específica («Ingresando…», «Guardando…») o «Procesando…».

## Pendientes conocidos (no los resuelvas sin preguntar)

- **API:** `/driver/deliveries/active` no trae el tiempo hasta la tienda (la app muestra la distancia en línea recta) ni cuánto falta para que el pedido esté listo («Listo en 5 min»).
- **Datos que ya vienen de la API** (usa `apps/driver/lib/delivery-labels.ts`, no escribas nombres de negocio a mano):
  - `/driver/me` → `tenant.name`; `placeName` arma «Mr. Pollo, Sucursal Equipetrol» y `pickupName` no antepone el negocio en un pedido de courier, porque se recoge en el cliente;
  - `/driver/deliveries/active` → `assignment.assignedAt`, `pickedUpAt` y `arrivedAt`; `stepTime` arma «Asignado / Recogido / Llegaste hace N min»;
  - son opcionales en `flash-api.ts`: con una API anterior se muestra el código del negocio y el estado de la entrega.
  - `pickupAddress` es la dirección de la sucursal, y `null` en un pedido de courier.
  - La web y el teléfono piden el código del negocio una vez (`driver-tenant-gate.tsx`) y lo recuerdan. `NEXT_PUBLIC_FLASH_TENANT_CODE` solo se usa en un despliegue para un único negocio.
- **Diseño:**
  - el margen lateral es de 20 px en el teléfono (lote 7);
  - el trazo de los iconos es de 1,8 en toda la app (lucide usa 2).
- **Decisiones del usuario abiertas:**
  - «Cerrar sesión» en `RbSLy`.
- **Decisiones tomadas (2026-12-15):**
  - se mantiene «No le pidas su código de recuperación.» en `pod`;
  - se aprobaron «Por depositar», el mensaje de error de ganancias y «Reintentar»;
  - se acepta la píldora «GPS activo» de 36 px con borde `$linea` sobre el mapa.
- Anota cada paso a código en `design/app/PLAN.md` («Paso a código»).

## Despliegue y móvil

- La web (`driver.fastpay.com.bo`) se despliega sola con `cutover.py`, en un release solo con el servicio `driver`.
- La app del teléfono es un **export estático** (`FLASH_MOBILE=1`) empaquetado con Capacitor. Los cambios llegan al teléfono solo con un APK o una build de TestFlight nuevos. No uses nada que rompa el export: nada de rutas dinámicas de servidor ni `fetch` en el servidor.
