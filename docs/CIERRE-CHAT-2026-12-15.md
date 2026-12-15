# Cierre del chat: delivery propio, www y enlaces del marketplace

Fecha: 2026-12-15. Lo escribió el chat que hizo las versiones S89 a S91, para que otro agente lo revise con las skills del proyecto y el chat se pueda cerrar.

## 1. Estado

Todo lo que este chat programó está en `main` y en producción. No dejó ramas ni cambios sin commit.

| Versión | Commit | PR | Qué salió |
|---|---|---|---|
| S89 | d20b547 | #121 y #122 | Delivery propio de la tienda (V6) y pago de la diferencia al subir de plan. Migración `20261231000800` |
| S90 | f3318f5 | #123 | El inicio de www es el marketplace |
| S91 | 6bf0125 | #125 | `/tiendas/vivos`, `/tiendas/todas`, `/tiendas/pedidos` |

Además:
- el PR #124 guardó el diseño del marketplace;
- el efectivo quedó activo en las 3 sucursales de producción;
- las etiquetas S76 a S91 están en GitHub.

**Después de S91 trabajó otro chat** (PR #126 a #152, versiones S92 a S108), que ajustó estas mismas páginas al diseño. Manda el código actual, no la versión de S91.

### Trabajo ajeno a este chat (no tocar sin preguntar)
- La rama actual es `fix/no-default-business`: 24 archivos modificados y 2 nuevos (`apps/api/src/core/scope-code.ts` y su spec), **sin commit**.
- El PR #152 (nombre del negocio y horas de los pasos en la app del repartidor) está en `main`, pero la última versión desplegada es S108 (d3ad6aa, PR #150). Cambia la API: hay que desplegar API y driver.
- El PR #151 subió la app del repartidor a 1.1.1 build 7. No se comprobó si ese build ya se subió a las tiendas.
- Sin seguimiento en git: `.agents/`, `.codex/` y `design/marketplace/try-the-look-assets/`. Falta decidir si se guardan, se ignoran o se borran.

## 2. Qué revisar

Cargar antes `flashcommerce-contexto` y `flashcommerce-design-system`. Los `.pen` se leen solo con el MCP de Pencil.

### A. Delivery propio de la tienda (V6)
- **Skills:** `fc-tienda-pages`, `fc-cliente-pages`, `fc-checklist-pagina`.
- **Diseño:** `design/web/PLAN.md`, sección V6.
  - `fastpay-web.pen`: rvLBw, kj7kT, S0bhFh, FZbKz.
  - `fastpay-marketplace.pen`: yCD7H.
  - `fastpay-app.pen`: wHyvG, f2hmP.
- **Reglas que decidió el usuario:** solo QR (sin efectivo), precio por zonas y cobro de la mejora de plan al pagar.
- **API:**
  - `supabase/migrations/20261231000800_store_own_delivery_v1.sql`
  - `apps/api/src/store-delivery/`
  - `apps/api/src/payments/plan/seller-plan.service.ts` (`upgradeQuote`)
- **Web** (en `apps/customer/app/`):
  - `(backoffice)/ops/components/ops-store-delivery.tsx`
  - `admin-delivery-zones.tsx` y `admin-plan.tsx`
  - el checkout y `(tienda)/track/[trackingToken]/tracking-page-client.tsx`
- **Prueba:** `packages/e2e/tests/store-delivery.spec.ts`. Prueba la API, no la pantalla.
- **Sin verificar:** el recorrido en el navegador con una tienda sin el producto DELIVERY. Las 3 tiendas de producción lo tenían activo el 2026-12-14, así que ninguna usaba este flujo.

### B. Marketplace
- **Skills:** `fc-cliente-pages`, `fc-checklist-pagina`.
- **Diseño:** `design/marketplace/PLAN.md`, lote M3. TBrxg, oIQ5U, mcas7, CzXbP, alsdC, JrvCQ, z0oWK, cL6rA.
- **Código** (en `apps/customer/app/(tienda)/`): `page.tsx`, `components/marketplace-{pages,shared,home}.tsx`, `components/marketplace.module.css`, `tiendas/{vivos,todas,pedidos}`.
- **Sin verificar por este chat:**
  - «Todos los vivos» con vivos y subastas reales: staging no tenía ninguno;
  - «Mis pedidos» con pedidos reales: se probó con datos sembrados en el navegador.
- **Posibles mejoras:**
  - ninguna prueba e2e menciona las tres rutas nuevas;
  - la lectura de pedidos guardados se escribió dos veces: `savedOrders` en `store-directory.tsx` y otra en `marketplace-pages.tsx`;
  - las páginas `/tiendas*` llevan `robots: noindex`: confirmar si el marketplace debe aparecer en Google.

## 3. Pendientes del proyecto

### Decisiones o datos del usuario
1. **Páginas legales** (Ayuda, Términos, Privacidad). No existen, y `/vender` pide aceptar los Términos y la Política de privacidad. Faltan los textos, el diseño y el código. Es lo más importante antes de abrir el registro al público.
2. **BCP real:** formatos de pago masivo y de extracto.
3. **Precios de los planes:** hoy son Bs 150, 250 y 350. Falta confirmarlos.
4. **Datos de las tiendas** (base de producción, 2026-12-15):
   - ANDRESSTORE tiene 0 productos y ROPA001 tiene 2; las dos tienen el delivery apagado;
   - POLLO001 tiene dos pedidos abiertos: el #8 (READY, del 2026-08-28) y el #55 (PENDING, del 2026-10-12);
   - sin revisar de nuevo: WhatsApp de POLLO001 y fotos de portada.
5. **Reinicio de datos** con respaldo antes del lanzamiento: fecha y alcance.
6. **Selector de ciudad** («Comprando en Santa Cruz»): no se hizo; solo hay una ciudad.

### Pruebas manuales
7. GPS del iPhone en segundo plano.
8. Efectivo, QR vencido y mesas.
9. Un pedido real de punta a punta con el repartidor en movimiento.
10. Delivery propio en el navegador (punto 2.A).

### Apps
11. Android: llave de publicación y su huella en `assetlinks.json` (el archivo ya existe; falta confirmar que tenga la huella de publicación).
12. iOS: testers externos o App Store.
13. Los cambios del repartidor de S97 a S108 llegan a los teléfonos solo con una versión nueva de la app.

### Técnicos (no revisados de nuevo el 2026-12-15)
14. Errores 401 y 404 en la consola del navegador.
15. Guardar la ubicación del repartidor cuando no hay señal.
16. Canal en tiempo real de Operación por sucursal.
17. Restos del rediseño web: ver «Pendientes» en `design/app/HANDOFF.md` y los desvíos en `design/web/PLAN.md`.

## 4. Reglas de trabajo

- Responder siempre en español.
- El usuario hace `git add`, commit, push, merge y tags. Claude crea la rama y edita.
- Producción solo con «súbelo a producción», y datos de producción solo si el usuario lo pide.
- Nunca borrar contenedores Docker sin preguntar, leer `apps/api/.env` ni mostrar secretos.
- Una pantalla nueva sigue este orden: diseño en Pencil, `design-validator`, aprobación del usuario, código, `fc-checklist-pagina`, staging y producción.
- El historial de despliegues está en la memoria del proyecto, `flashcommerce-environment.md`.

## 5. Texto para pegar en el chat nuevo

```
Lee docs/CIERRE-CHAT-2026-12-15.md y revisa lo que hizo ese chat. Es solo revisión: no cambies código, diseños ni datos.

1. Carga flashcommerce-contexto y flashcommerce-design-system.
2. Revisa la sección 2.A con fc-tienda-pages y fc-cliente-pages, y la 2.B con fc-cliente-pages. Aplica fc-checklist-pagina a cada pantalla y usa el agente design-validator para comparar con Pencil. Si un .pen no está abierto, pídeme que lo abra.
3. Revisa el código de main y no toques los cambios sin commit de la rama fix/no-default-business.
4. Comprueba qué pendientes de la sección 3 siguen abiertos.

Entrégame una tabla con OK, FALLA o SIN VERIFICAR y su evidencia (archivo:línea), los problemas del más grave al menos grave y los pendientes que siguen abiertos. Espera mi aprobación antes de corregir.
```
