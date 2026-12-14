---
name: flashcommerce-contexto
description: Arquitectura de FlashCommerce (FastPay) tal como existe en el repo — apps, grupos de rutas, API, planes, productos, servicios ofrecidos, estados de sucursal, permisos y la regla de mostrar u ocultar pantallas. Úsala antes de crear o cambiar cualquier página de Platform, App Tienda, App Cliente o App Repartidor, y cuando alguien hable de «servicios contratados», «planes», «gating», «tenant_services» o códigos como core.catalog o sales.dine_in.
---

# FlashCommerce: contexto de arquitectura

Responde siempre en español. Esta skill describe lo que **existe en el repo**; si algo no está aquí, búscalo en el código antes de suponerlo. El análisis completo, con las tablas de páginas, está en `docs/analisis-paginas.md`.

## 1. Las 4 «apps» y dónde viven

| App | Usuario | Código | Rutas |
|---|---|---|---|
| Platform | Operador de FastPay | `apps/customer/app/(platform)` | `/platform` (vistas por query: `?ver=precios\|depositos\|verificar\|nuevo`, `?negocio=<id>`) |
| App Tienda | Dueño, encargado, cajero | `apps/customer/app/(backoffice)` y `(delivery)` | `/ops` (pestañas), `/admin?section=…`, `/admin/drivers`, `/admin/operators`, `/tracking`, `/ops/delivery-monitor`, `/ops/drivers` |
| App Cliente | Comprador | `apps/customer/app/(tienda)` | `/`, `/tiendas`, `/tiendas/buscar\|todas\|vivos\|pedidos`, `/tienda/[tenant]/[branch]`, `/menu/…`, `/live/…`, `/videos/…`, `/track/[trackingToken]`, `/vender` (alta de tienda) |
| App Repartidor | Repartidor | `apps/driver/app` | Una sola página; vistas por estado (`list`, `detail`, `route`, `account`, `cash`, `pod`, `notices`, `deposit`, `earnings`) |

- Las dos webs son Next.js 16.3 y React 19.2. **Antes de escribir código lee `apps/<app>/AGENTS.md`**: la versión de Next rompe APIs y su documentación está en `node_modules/next/dist/docs/`.
- `apps/mobile-customer` y `apps/mobile-driver` son Capacitor 8: envuelven el build web y no tienen pantallas propias.
- `apps/api` es NestJS 11 con `pg` directo y está agrupada en `core`, `commerce`, `dine-in`, `payments`, `delivery`, `shipping`, `live`, `videos`, `platform`, `signup` y `store-delivery`. La base es Supabase (Postgres, con Realtime para seguimiento y monitor).
- `packages/e2e` tiene las pruebas Playwright.

## 2. Planes y productos

Los planes están en `platform_plans`. La consola edita los precios:

| Código | Nombre | Productos |
|---|---|---|
| `TIENDA` | Tienda | COMMERCE |
| `TIENDA_ENVIOS` | Tienda + Envíos | COMMERCE, DELIVERY |
| `COMPLETO` | Completo | COMMERCE, DELIVERY, LIVE |

- Los productos contratados de cada negocio están en `tenant_products` (`product`, `status='ACTIVE'`).
- La suscripción está en `tenant_subscriptions`. Si la tienda está suspendida por falta de pago, el usuario tiene `billingOnly` y solo puede abrir «Mi plan».
- Estados de una tienda creada por su cuenta (`design/signup/PLAN.md`):
  - correo sin confirmar;
  - prueba;
  - verificación pendiente;
  - verificada: cobra con QR y aparece en el marketplace;
  - suspendida.

## 3. Cómo se decide qué pantalla se muestra (gating)

Regla: **nunca ramificar por rubro ni por tipo de negocio en el front**. Se decide con los datos que da el servidor, en cuatro capas:

1. **Servicios ofrecidos.** Están en `tenants.offered_services` y pueden ser `TAKEAWAY`, `DELIVERY`, `SHIPPING`, `DINE_IN` o `RESERVATIONS`.
   - `null` significa «lo habitual del rubro». El servidor ya lo resuelve y descarta `DINE_IN` y `RESERVATIONS` si el rubro no es `COMIDA`.
   - Reglas: `apps/api/src/core/branch-operations/service-policy.ts`.
   - Nombres en la UI: `apps/customer/lib/offered-services.ts`.
2. **Productos contratados**: `COMMERCE`, `DELIVERY`, `LIVE` (ver §2).
3. **Estado por sucursal.** Está en `branch_service_settings.states`. Claves: `ORDERING`, `DELIVERY`, `TAKEAWAY`, `PICKUP`, `DINE_IN`, `RESERVATIONS`. Cada una vale `ENABLED`, `DRAINING` o `DISABLED`.
   - `DRAINING` significa que no se aceptan solicitudes nuevas, pero las existentes se terminan.
   - La API rechaza con 409 lo que no está `ENABLED` (`lockBranchAdmission`).
4. **Permisos del rol.** Están en `apps/api/src/core/operations/operations-policy.ts`. Ejemplos: `payments.read`, `tables.read`, `reservations.read`, `courier.read`, `live.manage`, `videos.manage`, `delivery.read`, `delivery.assign`, `delivery.monitor`.
   - Roles del personal: `ADMIN`, `MANAGER`, `CASHIER`…

El front del personal recibe las cuatro capas en una llamada: `getOperationsCapabilities()` → `GET /api/v1/ops/access`. El resultado (`OperationsCapabilities`) trae `permissions`, `products?`, `services?` y `subscription?`.

Patrón canónico (`apps/customer/app/(backoffice)/ops/components/ops-strip.tsx`):

```tsx
export const offers = (capabilities: OperationsCapabilities | null | undefined, service: OfferedService) =>
  capabilities?.services?.includes(service) ?? true;   // API antigua sin `services`: se muestra

{ tab: "TABLES", show: (capabilities?.permissions.includes("tables.read") ?? false) && offers(capabilities, "DINE_IN") },
{ tab: "LIVE",   show: (capabilities?.permissions.includes("live.manage") ?? false) && (capabilities?.products?.includes("LIVE") ?? false) },
```

- **Permiso ausente → oculto. Servicio ausente → visible** (compatibilidad con una API antigua). **Producto LIVE ausente → oculto.** Copia ese criterio y no inventes otro.
- En la tienda pública, el comprador ve solo los modos de pedido que la sucursal ofrece y tiene `ENABLED`. Los textos salen de `store-wording.ts` y `customer-order-labels.ts`.
- Ocultar en el front no protege nada: la API vuelve a validar. Si una página nueva necesita una regla nueva, se agrega primero en la API y en `/ops/access`.

## 4. Equivalencias con los códigos de servicio del plan de negocio

Los códigos tipo `core.catalog` **no existen** en el repo. Cuando alguien los use, tradúcelos así:

| Código pedido | Equivalente real |
|---|---|
| `core.catalog`, `core.orders` | Producto `COMMERCE` + estado `ORDERING` de la sucursal |
| `sales.takeaway` | Servicio `TAKEAWAY` (estado `TAKEAWAY`) |
| `sales.scheduled` | Estado de sucursal `PICKUP` (retiro programado; cuelga de `TAKEAWAY`) |
| `sales.dine_in` | Servicio `DINE_IN` (solo `COMIDA`) + permiso `tables.read` en Ops |
| `booking.tables` | Servicio `RESERVATIONS` (solo `COMIDA`) + permiso `reservations.read` |
| `delivery.own` | Producto `DELIVERY` + servicio `DELIVERY` + `branches.delivery_enabled`; en Ops, permiso `courier.read` |
| (envío nacional) | Servicio `SHIPPING` |
| `pay.qr_bank` | Siempre disponible si la tienda está verificada (cobro QR) |
| `pay.cash` | `cashOnDelivery` de la sucursal (efectivo contra entrega) |
| `backoffice.pos` | Caja: permiso `payments.read` |
| `live.*` (no estaba en la lista) | Producto `LIVE` + permiso `live.manage` |
| `backoffice.accounting`, `backoffice.reports`, `org.multibranch`, `notify.push` | **No existen.** No los simules en el front: avisa al usuario de que hace falta definirlos en la API |

## 5. Reglas del equipo que afectan a las páginas

- Los cambios van en una rama, nunca en `main`. Claude no hace commit ni push: entrega los comandos, el mensaje de commit y la descripción del PR (en inglés).
- No leer `apps/api/.env` ni imprimir secretos. No borrar contenedores Docker sin preguntar.
- La UI está en español de Bolivia, con «tú», montos «Bs 12» o «Bs 12.50» y fechas con `es-BO`.
- Se diseña antes de programar: una pantalla nueva sin diseño aprobado en Pencil se diseña primero (skill `fastpay-pencil`).
