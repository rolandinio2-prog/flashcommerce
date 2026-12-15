# Análisis de páginas: diseño (Pencil) frente a código

Fase 1 del agente «fc-page-builder». Fecha: 2026-12-14, rama `feat/marketplace-links` (con cambios sin commit en el marketplace).
Solo análisis: no se tocó código ni diseño.

## 0. Diferencias entre el encargo y lo que existe en el repo

Antes de las tablas, cinco puntos donde el repo no coincide con el contexto del encargo. Hay que decidirlos antes de la Fase 2, porque las skills no deben inventar convenciones.

1. **No hay 4 apps separadas, sino 2 apps Next.js (más sus envoltorios móviles) y una API.**
   - `apps/customer` (Next 16.3, React 19.2) contiene tres de las «apps», separadas por grupos de rutas:
     - Platform: `app/(platform)`;
     - App Tienda: `app/(backoffice)` y `app/(delivery)`;
     - App Cliente: `app/(tienda)`.
   - `apps/driver` (Next 16.3) es la App Repartidor.
   - `apps/mobile-customer` y `apps/mobile-driver` son Capacitor 8 y envuelven el build web (`www/`); no tienen pantallas propias.
   - `apps/api` es NestJS 11 con `pg` directo y Supabase (Postgres y Realtime).
2. **No existe la tabla `tenant_services` ni los códigos `core.catalog`, `sales.takeaway`, etc.** El gating real tiene cuatro capas:
   - **Servicios ofrecidos**: `tenants.offered_services` (migración `20261222000100`) admite `TAKEAWAY`, `DELIVERY`, `SHIPPING`, `DINE_IN` y `RESERVATIONS`. `null` significa «lo habitual del rubro». `DINE_IN` y `RESERVATIONS` solo valen para el rubro `COMIDA`. Reglas: [service-policy.ts](../apps/api/src/core/branch-operations/service-policy.ts) en la API y [offered-services.ts](../apps/customer/lib/offered-services.ts) en la web.
   - **Productos contratados**: `tenant_products.product` admite `COMMERCE`, `DELIVERY` y `LIVE`.
   - **Estado por sucursal**: `branch_service_settings.states` admite `ORDERING`, `DELIVERY`, `TAKEAWAY`, `PICKUP`, `DINE_IN` y `RESERVATIONS`, cada uno `ENABLED`, `DRAINING` o `DISABLED`. Se usa para pausar sin perder pedidos.
   - **Permisos del rol**: `payments.read`, `tables.read`, `reservations.read`, `courier.read`, `live.manage`, `videos.manage`, `delivery.monitor`, etc. Están en [operations-policy.ts](../apps/api/src/core/operations/operations-policy.ts).

   El front lo recibe todo junto en `GET /api/v1/ops/access` (`OperationsCapabilities`: `permissions`, `products`, `services`, `subscription`). Un ejemplo canónico del gating es [ops-strip.tsx:74-79](../apps/customer/app/(backoffice)/ops/components/ops-strip.tsx#L74-L79).
   - La regla «nunca ramificar por tipo de negocio» se cumple casi siempre: la única excepción es `isFoodCategory`, que el servidor ya resuelve en `services`.
3. **Los planes no son Básico/Pro/Empresa.** Según [design/signup/PLAN.md](../design/signup/PLAN.md) son tres:
   - **Tienda**: COMMERCE;
   - **Tienda + Envíos**: COMMERCE + DELIVERY;
   - **Completo**: COMMERCE + DELIVERY + LIVE.

   Los precios viven en `platform_plans` y la suscripción en `tenant_subscriptions`.
4. **Códigos del encargo sin equivalente hoy:**
   - `sales.scheduled` corresponde en parte a `PICKUP` (retiro programado), que es estado de sucursal y no un servicio contratable;
   - `pay.cash` y `pay.qr_bank` son el pago QR siempre y `cashOnDelivery` en la sucursal;
   - `backoffice.pos` es la Caja, controlada por el permiso `payments.read`;
   - `backoffice.accounting`, `backoffice.reports`, `org.multibranch` y `notify.push` no existen.

   **Decisión pendiente:** ¿las skills documentan el modelo real (recomendado) o hay que implementar antes el catálogo `tenant_services`? En este informe, la columna «servicio requerido» usa el modelo real.
5. **Ya existe infraestructura de diseño que la Fase 2 debe reutilizar y no duplicar:**
   - la skill `.claude/skills/fastpay-pencil`, que incluye `tokens.json` y `scripts/check-css-tokens.mjs`;
   - el agente `.claude/agents/design-validator.md`;
   - los planes por lote en `design/*/PLAN.md` y el traspaso en `design/app/HANDOFF.md`.

## 1. Stack y convenciones detectadas

| Tema | Lo que hay |
|---|---|
| Framework | Next.js 16.3 (App Router; `AGENTS.md` obliga a leer `node_modules/next/dist/docs` porque la versión rompe APIs), React 19.2, TypeScript. Tailwind 4 está instalado, pero las pantallas usan **CSS Modules**. |
| Página | `page.tsx` es un envoltorio de servidor fino: `export const metadata` y un componente cliente. Ejemplo: [tiendas/vivos/page.tsx](../apps/customer/app/(tienda)/tiendas/vivos/page.tsx). La lógica está en `components/*.tsx` (`"use client"`) del grupo. |
| Navegación interna | Las «pantallas» de Ops, Admin, Platform y Repartidor no son rutas, sino estado o query params:<br>- Admin `?section=catalog\|products\|store\|branch\|delivery\|team\|payouts\|plan\|settlements\|tests` ([admin-home-client.tsx:33-45](../apps/customer/app/(backoffice)/admin/components/admin-home-client.tsx#L33-L45));<br>- Platform `?ver=precios\|depositos\|verificar\|nuevo` y `?negocio=id`;<br>- Ops con pestañas en `OpsStrip`;<br>- Repartidor con `view` `list\|detail\|route\|account\|cash\|pod\|notices\|deposit\|earnings` ([driver-workspace.tsx:30](../apps/driver/app/components/driver-workspace.tsx#L30)). |
| Estilos y tokens | Cada `*.module.css` **vuelve a declarar** los tokens (`--primario`, `--tinta`, `--piedra`, `--linea`, `--fondo`, `--ok`…) y su `@font-face` de Poppins (`FastPayPoppins`, en `/public/fonts/orders`). `globals.css` del cliente sigue con Geist y Arial.<br>El repartidor usa clases globales `fp-*` en `globals.css` y la fuente `DriverPoppins`.<br>La fuente de verdad de los tokens es `.claude/skills/fastpay-pencil/tokens.json`. |
| Tokens | Colores:<br>- primario/rojo #D62828;<br>- primario-suave #FBEAEA;<br>- primario-texto #B71F1F;<br>- tinta #141820;<br>- piedra #5B6170;<br>- linea #E2E4E9;<br>- fondo #F2F3F5;<br>- blanco #FFFFFF;<br>- ok #0A7A45;<br>- ok-suave #E6F2EC.<br>Fuente: Poppins.<br>Radios: banda 20, botón 14, campo 12, chip 8.<br>Mínimos: texto de 12 px y toque de 44 px.<br>Las variables de los .pen abiertos coinciden con estos tokens. |
| Componentes reutilizables | En Pencil solo hay 3 componentes: `Status Bar`, `Tab Bar` y `Tab Bar Repartidor` (en `fastpay-app.pen`). `fastpay-marketplace.pen` no tiene ninguno.<br>En código:<br>- iconos en `fp-icons.tsx`;<br>- `marketplace-shared.tsx`;<br>- `platform-ui.tsx` (`Field` con `htmlFor` y `aria-describedby`);<br>- `OpsStrip`.<br>No hay librería compartida entre apps. |
| API | [lib/flash-api.ts](../apps/customer/lib/flash-api.ts): `apiRequest<T>()` y funciones tipadas por endpoint (`/api/v1/...`). Hay clientes por área: `_lib/platform-api.ts`, `_lib/courier-api.ts`, `live-api.ts`, `videos-api.ts` y `ops-pos-api.ts`. El repartidor tiene su propio `lib/flash-api.ts`. Tiempo real con Supabase Realtime (`*-realtime.ts`). |
| Auth | En la web, la sesión del personal vive en `sessionStorage`; en la app móvil se persiste (flash-api.ts:70). La consola de plataforma tiene una sesión propia de operador. El comprador no tiene cuenta: usa un código de recuperación y la bóveda de pedidos local (`use-order-vault`). El repartidor tiene su propia sesión (`driver-session-client.tsx`). |
| Estados | Errores con `<p role="alert">` y un texto en español que dice qué pasó y qué hacer («No pudimos cargar … Revisa tu conexión y vuelve a intentarlo.»). Acciones con `disabled` + `aria-busy` y la etiqueta «Procesando…». Hay estados vacíos dibujados en Pencil (por ejemplo «sin pedidos» y «sin entregas»). |
| Trazabilidad | Cada componente cita el lote y los IDs de nodo Pencil en un comentario. Ejemplo: `/** V1 «Crear mi tienda» (… y2L6kd/o242mr …) */`. |
| Textos | Español neutro con «tú» y sin mayúsculas sostenidas. Montos en «Bs». Los desvíos aprobados se anotan en `design/*/PLAN.md`. |
| Flujo | Lotes Pencil → `design-validator` → aprobación del usuario → paso a código en una rama → validador sobre el código. Claude no hace commit ni push. Hay e2e con Playwright en `packages/e2e`. |

## 2. Archivos .pen

| Archivo | Leído con MCP | Contenido |
|---|---|---|
| `design/app/fastpay-app.pen` | Sí | «App clientes», 39 pantallas a 390 px; «App repartidor», 18 pantallas. |
| `design/marketplace/fastpay-marketplace.pen` | Sí | «M1 Marketplace», 44 pantallas en computadora (1440) y celular (390), entre ellas Plataforma, Alta y Mi plan; «Try the Look (ref)», 3 pantallas de referencia. |
| `design/platform/fastpay-platform.pen` | **No**: no estaba abierto en pen.dev y la herramienta devolvió otro documento | Páginas P1 a P5 tomadas de [design/platform/PLAN.md](../design/platform/PLAN.md), con sus IDs. |
| `design/web/fastpay-web.pen` | **No**: mismo motivo | Lotes W1 a W6, L2 a L4, V1 a V6 y LQ1 a LQ5 tomados de [design/web/PLAN.md](../design/web/PLAN.md). |

Para la Fase 2 conviene abrir esos dos archivos en pen.dev y confirmar los nodos y los tokens.

## 3. Tablas por app

Leyenda de «implementada»:
- ✅ en producción o en `main`;
- 🟡 parcial o en curso;
- ❌ solo en diseño.

En «diferencias» solo figuran los desvíos documentados en los PLAN.md o los que se ven en el código. Esta fase no hizo una comparación visual pantalla por pantalla.

### 3.1 Platform (operador de FastPay): `apps/customer/app/(platform)`, ruta `/platform`

| Página | Diseño .pen | Implementada | Diferencias | Servicio requerido |
|---|---|---|---|---|
| Ingreso a la consola | platform.pen P1 `raG19` | ✅ `platform-console.tsx` | — | Sesión de operador de plataforma |
| Negocios (lista, vacío, error, 1024) | P1 `OfimC`, `BeDUl`, `Vb905`, `i9Vnvf` | ✅ | La API `list()` no devuelve el monto mensual ni la deuda (desvío anotado en P1) | Operador |
| Detalle del negocio y registrar pago | P2 `Z3ykqc`, `dCM5B` | ✅ `platform-billing.tsx` | — | Operador |
| Servicios del negocio | P5 `cgXBO` | ✅ `PATCH /platform/tenants/:id/services` | — | Edita `offered_services` |
| Alta guiada (pasos 1, 2, 4, revisar, creado) | P4 `lZdSz`, `o3WxYk`, `AA3lp`, `Jtjyf`, `tIa0B`, `oMknk` | ✅ `platform-onboarding.tsx` (`?ver=nuevo`) | El paso 3 no está dibujado; la barra superior no cabe a 360 px | Operador |
| Precios de planes | marketplace.pen `k5rOIg` | ✅ `?ver=precios` | Sin verificar visualmente | Operador |
| Por verificar y pedir corrección | marketplace.pen `T1q9yn`, `GwDra` | ✅ `platform-verifications.tsx` (`?ver=verificar`) | Sin verificar visualmente | Operador |
| Altas (tiendas creadas solas) | marketplace.pen `J5mG3v` | 🟡 no se encontró una vista propia; revisar si es la lista con filtro | Por confirmar | Operador |
| Depósitos y conciliación con el BCP | web.pen LQ1 a LQ3 | ✅ `platform-payouts.tsx`, `platform-reconciliation.tsx` (`?ver=depositos`) | — | Operador |

### 3.2 App Tienda (dueño y personal): `apps/customer/app/(backoffice)` y `(delivery)`

| Página | Diseño .pen | Implementada | Diferencias | Servicio requerido |
|---|---|---|---|---|
| Crear mi tienda (plan, negocio, cuenta, correo, errores) | marketplace.pen `y2L6kd`, `o242mr`, `qnJBR`, `sSP9e`, `OKD5h`, `S22Adm`, `bFnMX`, `KlneW` | ✅ `/vender`, `/vender/confirmar` (`seller-signup.tsx`) | Vive en el grupo `(tienda)` aunque es de la tienda vendedora | Público |
| Primeros pasos | marketplace.pen `HSxk6`, `he2b0`, `WWYV8` | ✅ `admin-first-steps.tsx` | — | Administrador |
| Activa tus cobros (persona, empresa, corrección) | `KPj36`, `o9GJwS`, `fSg0O`, `js6MD` | ✅ `/admin?section=payouts` (`admin-payouts.tsx`) | — | Administrador |
| Mi plan (pagar con QR, pagado, vencido, suspendida, activar repartidores) | `MbQhP`, `u1H7b`, `xQeev`, `t7RRY`, `W3acxO`, `LJqqO`, `yCD7H` | ✅ `admin-plan.tsx` (`?section=plan`) | Ver `design/signup/PLAN.md` | Administrador; `subscription` |
| Personaliza tu tienda (Tienda) | marketplace.pen T2 `vqJXY`, `pXA1x`; platform.pen P3 `V7FXm`, `HcaXW` | ✅ `admin-store-design.tsx` (`?section=store`) | El contraste sugiere otro tono que el diseño (la regla se cumple); los horarios se guardan por fila | Administrador |
| Catálogo, productos y precios, guías de tallas, fotos y variantes | web.pen W4, V1, V2 | ✅ `admin-catalog-setup`, `admin-products-section`, `admin-size-guides`, `admin-garment-*` | — | Administrador (COMMERCE) |
| Sucursal (ubicación y operación) | web.pen W4 | ✅ `?section=branch` | — | Administrador; edita `branch_service_settings` |
| Envíos (zonas y encomienda) | web.pen W5, V5, V6 | ✅ `admin-delivery-zones`, `admin-shipping` | — | Producto DELIVERY o delivery propio (V6); `AdminShipping` solo si `services` incluye SHIPPING |
| Equipo, operadores y repartidores | web.pen W4 | ✅ `?section=team`, `/admin/operators`, `/admin/drivers` (`/ops/users` redirige) | — | Administrador |
| Liquidaciones | web.pen LQ | ✅ `admin-settlements.tsx` | — | Administrador |
| Pagos de prueba | — | ✅ `?section=tests` | Sin diseño (herramienta interna) | Solo si las pruebas están activas |
| Ops: Pedidos (tablero) | web.pen W2; platform.pen P5 `p1cWiW` (ropa) | ✅ `/ops` (`ops-orders-client.tsx`) | — | Permisos de pedidos; filtro «En el local» si DINE_IN |
| Ops: Caja (POS y cierre) | web.pen W2 | ✅ `ops-cash-*` | — | `payments.read` |
| Ops: Mesas | web.pen W2 | ✅ `ops-tables-panel.tsx` | — | `tables.read` y `services` ∋ DINE_IN |
| Ops: Reservas | web.pen W2 | ✅ `ops-reservations-panel.tsx` | — | `reservations.read` y `services` ∋ RESERVATIONS |
| Ops: Envíos y repartidores (delivery propio, efectivo) | web.pen W2, V6, LQ4 | ✅ `(delivery)/_components/ops-courier-*`, `ops-store-delivery`, `ops-shipping` | — | `courier.read` y producto DELIVERY |
| Ops: Devoluciones | web.pen LQ5 | ✅ `ops-refunds.tsx` | — | Permisos de pagos |
| Ops: En vivo (sala de control y YouTube) | web.pen W6, V4 | ✅ `ops-live-panel.tsx` | — | `live.manage` y producto LIVE |
| Ops: Videos | — | ✅ `ops-videos-panel.tsx` | Sin diseño propio | `videos.manage` y producto COMMERCE (y videos activos en la consola) |
| Enlaces y QR | — | ✅ `commercial-links-panel.tsx` | Sin diseño propio | Personal |
| Seguimiento (mapa) | web.pen W3 | ✅ `/tracking` | — | Personal con delivery |
| Monitor de delivery y repartidores | — | ✅ `/ops/delivery-monitor`, `/ops/drivers` | Sin diseño en Pencil (no rediseñado) | `delivery.monitor`, `delivery.read` |

### 3.3 App Cliente (comprador): `apps/customer/app/(tienda)`

| Página | Diseño .pen | Implementada | Diferencias | Servicio requerido |
|---|---|---|---|---|
| Inicio del marketplace | marketplace.pen M1 `s8VQM`, `Xt6TO`; app.pen `EV2df` | ✅ `/` y `/tiendas` (`marketplace-home.tsx`) | — | Público; muestra tiendas verificadas |
| Rubro y búsqueda | M2 `IPtaa`, `Z95o5L`; app.pen `vz2My` | ✅ `/tiendas/buscar` (`marketplace-browse.tsx`) | — | Público |
| Todos los vivos | `TBrxg`, `oIQ5U` | ✅ `/tiendas/vivos` (`marketplace-pages.tsx`) | — | LIVE en la tienda emisora |
| Todas las tiendas | `mcas7`, `CzXbP` | ✅ `/tiendas/todas` | — | Público |
| Mis pedidos (con pedidos y vacío) | `alsdC`, `JrvCQ`, `z0oWK`, `cL6rA`; app.pen `t1cYg`, `YxYQf` | ✅ `/tiendas/pedidos`; bóveda (`orders-vault-dialog`, `recovery-login`) | Colores y textos de estado por decidir | Ninguno (bóveda local y código de recuperación) |
| Tienda (marca y sucursal) | T1 `jzwZf`, `k9wBu5`; app.pen `R9etNd`, `f9PLgY`, `udg0w`; web.pen W1/W1b (Vitrina, Mostrador, Libreta) | ✅ `/tienda/[tenant]/[branch]`, `/menu/[tenant]/[branch]`, `/tienda/[tenant]` (`flash-menu-client`, `store-desktop`) | El color de la tienda del diseño (#7B2D8E) sale de `tenant_branding` | COMMERCE; las opciones de pedido según `services` y los estados de sucursal |
| Prenda: talla y guía | app.pen `fiVZb`, `ygShx`, `V3GG5e` | ✅ `garment-picker.tsx` | — | Productos con variantes |
| Carrito | app.pen `hIQpG` | ✅ `order-cart.tsx` | — | ORDERING habilitado |
| Checkout (retiro, delivery, otra ciudad v1/v2, delivery de la tienda) | `Y8JFN`, `jMDsI`, `fwQ6t`, `wHyvG` | ✅ `checkout-panel.tsx`, `checkout-mode-selector.tsx` | v2 de envío reemplaza a v1 (V5 UX v2) | Cada modo según `services`: TAKEAWAY, DELIVERY, SHIPPING, DINE_IN |
| Pago QR (y vencido) | `av21a`, `yAcV0` | ✅ `qr-payment-panel.tsx` | — | Tienda verificada (cobro QR) |
| Reserva de mesa | — (sin pantalla en app.pen) | ✅ `table-reservation-client.tsx`, `table-selector-dialog.tsx` | Sin diseño v3 | RESERVATIONS / DINE_IN |
| Seguimiento (encomienda v1/v2, devolución, devuelto, sin ubicación, delivery de la tienda) | `JoCwX`, `PfRzd`, `sytUg`, `TFLOU`, `fuUGe`, `upP4o`, `f2hmP`, `LeSPP` | ✅ `/track/[trackingToken]` | — | Según el modo del pedido |
| En vivo (programado, terminado, mensajes, avisado, lo quiero, apartar, apartado, vencido, pagar apartado) | `AeA89`, `UlZsH`, `sXsKW`, `CsRKV`, `Ax72X`, `tN3UO`, `Vodmi`, `BZk94`, `lLy2s`, `R8Lon`, `KcN78` | ✅ `/live/[tenant]/[branch]` (`live-client`, `live-hold`), `/live/.../qr` | — | Producto LIVE |
| Subasta (comprador) | T3 `v0GVD`, `zMzv2` | ✅ `live-auction.tsx` | Falta confirmar la foto principal en el diseño (nota T3) | LIVE |
| Seguir tienda y avisos de vivo | `udg0w`, `umUPa`, `DVQQD`, `m0ZLj7` | ✅ `live-follow.tsx`, `customer-push.ts` | — | LIVE; push nativo |
| Videos | — | ✅ `/videos/[tenant]/[branch]` | Sin diseño v3 | Videos activos (COMMERCE) |
| Try the Look | marketplace.pen «Try the Look (ref)» `N4YaRO`, `oBNRT`, `Jq4b1` | ❌ | Es una página de referencia (assets sin commit), no un lote aprobado | — |

### 3.4 App Repartidor: `apps/driver` (una página: `app/page.tsx` → `driver-workspace` / `driver-session-client`)

| Página (vista) | Diseño .pen (app.pen «App repartidor») | Implementada | Diferencias | Servicio requerido |
|---|---|---|---|---|
| Ingreso y primer ingreso | `p23eXJ`, `RbSLy` | ✅ `driver-session-client`, `driver-tenant-gate` | — | Repartidor registrado; producto DELIVERY de la tienda |
| Entregas (con y sin entregas, envío nuevo) | `XTuUb`, `S3jZaC`, `w9glkh` | ✅ `view=list` | — | DELIVERY |
| Nuevo envío asignado | `itenH` | ✅ alertdialog `fp-incoming` | — | DELIVERY |
| En camino y listo para salir | `zMuec`, `KYVJ2` | ✅ `view=detail` | — | DELIVERY |
| Cobro en efectivo | `xyXI1` | ✅ `view=cash` | — | `cashOnDelivery` en la sucursal |
| Código de entrega | `nHFYB` | ✅ `view=pod` | — | DELIVERY |
| Ruta | `cQlaX` | ✅ `view=route` (`driver-tracking-map`) | — | DELIVERY |
| Avisos | `Qt6q8` | ✅ `view=notices` | — | Push nativo (Capacitor) |
| Mi cuenta (con ganancias) | `E6NYpE`, `w7JT6L` | ✅ `view=account` | — | — |
| Mis ganancias (con efectivo pendiente) | `amX0o`, `GoYFW` | ✅ `view=earnings` (`driver-earnings`) | — | Liquidaciones LQ4 |
| Cuenta para depósitos (y corrección) | `jqH7F`, `DJ4dq` | ✅ `view=deposit` (`driver-payout-account`) | — | LQ4 |

### 3.5 Avance del paso a diseño (alineada al diseño con `fc-page-builder` y `design-validator`)

«Implementada» no quiere decir «fiel al diseño». Esta tabla lleva las páginas que ya pasaron la pasada de fidelidad. Cada pasada nueva agrega aquí su fila.

| App | Página | PR | Producción |
|---|---|---|---|
| Cliente | Todas las tiendas | #126 | S92 |
| Cliente | Todos los vivos | #128 | S92 |
| Cliente | Mis pedidos | #129 | S92 |
| Tienda | Mi plan, activar repartidores (`yCD7H`) y `products` en la API | #130, #131 | S92 |
| Tienda | Activa tus cobros | #132 | S93 |
| Tienda | Primeros pasos | #133 | S94 |
| Tienda | Mi plan: pago QR, pagado, vencido y suspendida | #134 | S95 |
| Tienda | Personaliza tu tienda (T2) | #135 | S96 |
| Repartidor | Primer ingreso | #137 | S97 |
| Repartidor | Ingreso | #138 | S98 |
| Repartidor | Mis entregas | #139 | S99 |
| Repartidor | Detalle de entrega | #140 | S100 |
| Repartidor | Cobro en efectivo | #141 | S101 |
| Repartidor | Código de entrega | #142, #143 | S102 |
| Repartidor | Mi cuenta | #144 | S103 |
| Repartidor | Mis ganancias | #145 | S104 |
| Repartidor | Cuenta para depósitos | #147 | S105 |
| Repartidor | Ruta | #148 | S106 |
| Repartidor | Avisos | #149 | — |
| Repartidor | Nuevo envío asignado | pendiente | — |

**Siguen sin pasada de fidelidad:**
- **Repartidor:** Nuevo envío asignado.
- **Tienda:**
  - Administración: catálogo, sucursal, envíos, equipo y liquidaciones;
  - Ops: todas sus pestañas;
  - Seguimiento.
- **Cliente:**
  - inicio y búsqueda;
  - tienda, prenda, carrito y checkout;
  - pago QR y seguimiento;
  - en vivo, subasta y seguir tienda.
- **Platform:** todas sus páginas.

## 4. Resumen

- Casi todo lo diseñado ya está en código. Las páginas fieles al diseño se llevan en §3.5. La vista «Altas» de la plataforma (`J5mG3v`) está por confirmar. «Try the Look» es solo referencia.
- Hay pantallas en código sin diseño v3:
  - Videos;
  - Reserva de mesa;
  - Monitor de delivery;
  - Enlaces y QR;
  - Pagos de prueba.
- La deuda técnica que más importa a un agente generador de páginas:
  - los tokens están copiados en cada CSS Module;
  - no hay una librería de componentes compartida;
  - las «páginas» de Ops, Admin, Plataforma y Repartidor son secciones dentro de un cliente grande, no rutas.

  La plantilla de las skills tendrá que decir dónde añadir una sección (por ejemplo `SECTIONS` en Admin y `OpsStrip` en Ops) además de cómo crear un `page.tsx`.

## 5. Decisiones que necesito antes de la Fase 2

1. ¿Las skills usan el modelo de gating real (`services`, `products`, `permissions`, estados de sucursal) o hay que crear antes `tenant_services` con códigos `core.*`, `sales.*`…? Recomiendo el modelo real, con la tabla de equivalencias del punto 0.4 dentro de `flashcommerce-contexto`.
2. ¿Los nombres de planes en las skills son los del repo (Tienda / Tienda + Envíos / Completo)?
3. «Platform» y «Tienda» viven en `apps/customer`. ¿Las skills `fc-platform-pages` y `fc-tienda-pages` apuntan a sus grupos de rutas (`(platform)`, `(backoffice)` y `(delivery)`)?
4. ¿`flashcommerce-design-system` complementa a `fastpay-pencil` (y la cita), y `fc-checklist-pagina` delega la fidelidad visual en el agente `design-validator`? Así no hay dos fuentes de tokens.
5. ¿Abro `fastpay-platform.pen` y `fastpay-web.pen` en pen.dev para confirmar sus nodos? Hoy solo están verificados por sus PLAN.md.
