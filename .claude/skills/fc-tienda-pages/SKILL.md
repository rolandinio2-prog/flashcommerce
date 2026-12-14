---
name: fc-tienda-pages
description: Cómo crear o cambiar páginas de la App Tienda de FastPay (dueño, encargado y cajero) — Ops con sus pestañas (pedidos, caja, mesas, reservas, envíos, en vivo, videos, enlaces), Administración por secciones (catálogo, productos, tienda, sucursal, envíos, equipo, cobros, mi plan, liquidaciones), seguimiento y monitor de delivery, en apps/customer/app/(backoffice) y (delivery). Úsala para cualquier pantalla «Ops, …» o «Administración, …», Primeros pasos, Activa tus cobros, Mi plan o Personaliza tu tienda.
---

# Páginas de la App Tienda (Ops y Administración)

Lee antes `flashcommerce-contexto` y `flashcommerce-design-system`.

## Estructura

```
apps/customer/app/(backoffice)/
  ops/page.tsx, ops/users/page.tsx          /ops (pestañas) — /ops/users redirige a /admin/operators
  ops/components/ops-*.tsx                  ops-session-client (sesión), ops-orders-client (shell: monta OpsStrip y los paneles), ops-strip (navegación + gating), un panel por pestaña
  ops/components/ops-w2.module.css          shell compartido Ops/Admin (w2.shell, w2.content, w2.head, w2.title, w2.subtitle)
  admin/page.tsx                            /admin → <AdminHomeClient tenantCode branchCode/>
  admin/components/admin-home-client.tsx    sesión, capabilities, SECTIONS, ?section=
  admin/components/admin-*.tsx              una sección (o parte) por archivo
  admin/drivers, admin/operators            páginas propias
  tracking/                                 /tracking (mapa)
apps/customer/app/(delivery)/
  _components/ops-courier-*.tsx             pestaña Envíos de Ops (repartidores, efectivo, liquidaciones)
  _lib/courier-api.ts
  ops/delivery-monitor/, ops/drivers/       monitor en tiempo real
```

## Agregar una sección de Administración

Todo está en `admin-home-client.tsx`:

1. Suma el id al tipo `Section` y al arreglo `SECTIONS` (`{ id, label, adminOnly }`) en el orden del diseño.
2. Rinde la sección: `{current === "<id>" && <AdminX key={"<id>:" + user.tenantCode} />}`. La `key` con el tenant reinicia el estado al cambiar de tienda.
3. Si depende de un servicio, combina con `offers(capabilities, "<SERVICIO>")`. Ejemplo real: `AdminShipping` solo se muestra con `SHIPPING`.
4. Crea `admin-<id>.tsx` (`"use client"`) y, si hace falta, `admin-<id>.module.css` con los tokens.

El cliente ya resuelve cuatro casos:
- la sesión (`getStaffSession`);
- el cambio de contraseña obligatorio;
- `billingOnly`: una tienda suspendida solo ve «Mi plan»;
- los roles: `ADMIN` ve todo y `MANAGER` solo lo que no es `adminOnly`.

No repitas eso en la sección.

## Agregar una pestaña de Ops

1. Suma el valor a `OpsTab` en `ops-strip.tsx`.
2. Agrega el ítem con su `show`. Ese `show` es **el gating**: un permiso y, si corresponde, un servicio (`offers(...)`) o un producto (`capabilities?.products?.includes(...)`). Ver la tabla de equivalencias en `flashcommerce-contexto` §4.
3. Rinde el panel en `ops-orders-client.tsx` (es el que monta `OpsStrip` y los paneles). Repite allí la misma condición. Ejemplo real: `activeTab === "TABLES" && capabilities?.permissions.includes("tables.read") && offers(capabilities, "DINE_IN")`. Crea el panel como `ops-<x>-panel.tsx`.
4. Si el panel necesita un permiso nuevo, se agrega primero en `apps/api/src/core/operations/operations-policy.ts` y en `/ops/access`.

## Plantilla de sección (patrón real, resumido de `admin-plan.tsx`)

```tsx
"use client";
import { useEffect, useState } from "react";
import { getX, type X } from "@/lib/flash-api";
import s from "./admin-x.module.css";

const message = (e: unknown) => (e instanceof Error ? e.message : "No pudimos completar la acción. Inténtalo de nuevo.");

/** <Lote> «<Nombre>» (design <archivo>: <idNodo>, <idNodo>). */
export default function AdminX() {
  const [data, setData] = useState<X | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    getX(ctrl.signal).then(setData, (e: unknown) => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, []);

  if (error && !data) return <p role="alert" className={s.error}>{error}</p>;
  if (!data) return <p className={s.muted}>Cargando…</p>;
  return (/* contenido del diseño; botones con disabled={busy} aria-busy={busy} */);
}
```

## Diseños

- `design/web/fastpay-web.pen`:
  - W2: Ops;
  - W3: Seguimiento;
  - W4 y W5: Administración y Envíos;
  - W6: En vivo;
  - V1 y V2: tallas y catálogo de ropa;
  - V4: YouTube;
  - V5 y V6: envíos;
  - LQ1 a LQ5: liquidaciones y devoluciones.

  Las notas de cada lote están en `design/web/PLAN.md`.
- `design/platform/fastpay-platform.pen`:
  - P3 Tienda: `V7FXm`, `HcaXW`;
  - P5: `p1cWiW`, `t4d0ak`.
- `design/marketplace/fastpay-marketplace.pen`:
  - Personaliza tu tienda: `vqJXY`, `pXA1x`;
  - Crear mi tienda: `y2L6kd`, `o242mr`, `qnJBR`, `sSP9e`, `OKD5h`, `S22Adm`, `bFnMX`, `KlneW`. Vive en `/vender`, dentro de `(tienda)`;
  - Primeros pasos: `HSxk6`, `he2b0`, `WWYV8`;
  - Activa tus cobros: `KPj36`, `o9GJwS`, `fSg0O`, `js6MD`;
  - Mi plan: `MbQhP`, `u1H7b`, `xQeev`, `t7RRY`, `W3acxO`, `LJqqO`, `yCD7H`.
- Ops y Admin se usan en computadora y tablet: revisar a 1440, 1280 y 1024. Las pantallas de alta, cobros y plan tienen además una versión celular a 390.

## Convenciones

- Usa los textos de servicios de `lib/offered-services.ts` y los de pedidos de `customer-order-labels.ts`, no textos nuevos.
- Los cambios de estado de servicio respetan `DRAINING`: no ofrezcas «apagar» si hay operaciones pendientes. La API responde 409 con el motivo; muéstralo.
- Hay e2e en `packages/e2e/tests`, por ejemplo `admin-delivery.spec.ts` y `admin-team.spec.ts`. Si cambias un flujo cubierto, actualiza su prueba.
