# Traspaso: rediseño UX/UI de FastPay (Pencil y código)

Pega en el chat nuevo: «Lee `design/HANDOFF.md` y `design/PLAN.md` y continúa con la fase 3 (app del repartidor)».

## Contexto
- Proyecto: `C:\Projects\FlashCommerce` (FastPay: app de clientes, app del repartidor, Ops/Admin, API). Responder siempre en español.
- El rediseño v3 de la app de clientes está en Pencil, pasado a código y en producción (S37 a S39, 2026-12-03 a 2026-12-05).
- Reglas del usuario:
  - Nunca borrar contenedores Docker sin preguntar. No leer `apps/api/.env`. Nunca imprimir secretos.
  - Los despliegues los hace Claude solo cuando el usuario lo pide.

## Cómo trabajamos con git
- Los cambios van en una rama nueva, nunca en `main`. Claude no hace `git commit` ni `git push`; `gh` no está disponible.
- Claude entrega:
  - los comandos exactos;
  - el mensaje de commit, que termina con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - una descripción del PR en inglés, que termina con «🤖 Generated with [Claude Code](https://claude.com/claude-code)».
- El usuario hace add, commit y push, abre el PR en el navegador y hace el merge. GitHub borra la rama.
- Después del merge el usuario pide «revisa»: comprobar que `main` sea igual a `origin/main`, que el árbol esté limpio y que no queden ramas.
- Las etiquetas de despliegue (`prod-sNN-AAAAMMDD`) también las sube el usuario.

## Skills del proyecto (`.claude/skills/`)
- **fastpay-pencil**: el flujo de diseño. Úsala para cualquier pantalla, lote o paso a código. Incluye `tokens.json` y `scripts/check-css-tokens.mjs`, que se corre desde la raíz y compara los tokens CSS de `apps/customer` y `apps/driver`.
- **app-version**: versión y build de las apps Capacitor (`node .claude/skills/app-version/scripts/app-version.mjs status|check|bump …`). Las versiones se suben en una rama `release/X.Y.Z`.
- **capacitor-app-store** y **capacitor-apple-review-preflight**: para subir a las tiendas. Vienen de Capgo; los servicios de Capgo no se usan.
- **De diseño y React:**
  - `frontend-design` (reglas de pantallas) y `canvas-design` (solo marketing).
  - `ui-ux-pro-max`, `ui-styling` y `web-design-guidelines`.
  - `react-best-practices`, `composition-patterns` y `react-view-transitions`.
- **AccessLint** (plugin): `accessibility-scan`, `-inspect`, `-audit`, `-fix` y `-diff`.
- **Lo que no se usa:** Figma, el CLI `pen`, otras skills de Pencil (usan herramientas viejas como `batch_design`) ni `get_style`. Tampoco se instalan skills de bencium, de la comunidad de Pencil ni de react-native.
- **Agente `design-validator`** (`.claude/agents/design-validator.md`): valida cada lote y cada paso a código, en solo lectura.

## Pencil
- Documento: `file:///c%3A/Projects/FlashCommerce/design/fastpay-app.pen`, página «App clientes».
- Se lee y se escribe solo con las herramientas MCP de Pencil, nunca con Read, Grep ni Bash.
- Variables: los tokens de `tokens.json` (desde el 2026-12-05 incluye `primario-texto` #B71F1F para texto rojo sobre primario-suave) y la tabla de PLAN.md. Primario rojo #D62828 desde el 2026-12-03. Siempre como `$primario`, `$tinta`…, nunca hex sueltos.
- Componentes: `Status Bar` (c5NW1B) y `Tab Bar` (p7NGn). La pestaña activa lleva fondo primario-suave con radio 14 y el icono y el texto en primario 600.
- Pantallas, todas aprobadas por el validador y por el usuario:
  - Lote 1: `Inicio` (EV2df), `Tienda` (R9etNd) y `Carrito` (hIQpG).
  - Lote 2: `Checkout` (Y8JFN), `Pago QR` (av21a), `Pago QR vencido` (yAcV0), `Seguimiento` (JoCwX) y `En vivo` (AeA89).
  - Lote 3: `Buscar` (vz2My), `Mis pedidos` (t1cYg) y `Código de recuperación` (YxYQf). El código llega por WhatsApp, por decisión del usuario.
- El 2026-12-05 se sincronizó `Mis pedidos` con el código: «Quitar», «Versión 1.0.1 (3)» y logos de 44 px. Detalle en PLAN.md.

## Código (apps/customer)
- Las partes 1 a 4 están en código y aprobadas por el usuario. La parte 3 se dio por aprobada al pedir la parte 4. Detalle y desvíos en PLAN.md, «Paso a código».
- Tras el refactor de composición, `flash-menu-client.tsx` (1642 líneas) sigue siendo dueño del estado, pero cada pantalla está en su archivo. Al pasar diseño a código, editar:
  - Tienda: `store-header.tsx` y `store-catalog.tsx` (+ `catalog-context`).
  - Checkout y mesas: `checkout-panel.tsx` y `table-selector-dialog.tsx` (+ `checkout-context`).
  - Mis pedidos: `orders-vault-dialog.tsx` (+ `orders-vault-context`) y `recovery-login.tsx`.
  - Seguimiento dentro de la tienda: `order-tracking-modal.tsx` (+ `order-tracking-context`). La página de seguimiento está en `track/[trackingToken]/tracking-page-client.tsx`.
  - Hooks: `use-cart`, `use-order-vault`, `use-table-selection`, `use-delivery-address`, `use-customer-account`, `use-order-payment`, `use-delivery-quote` y `use-order-submission`.
  - Compartidos: `cart-model.ts`, `customer-order-labels.ts` y `lib/money.ts` (`formatMoney`).
- El código de recuperación por WhatsApp está simulado: `RECOVERY_CODE_BY_WHATSAPP = false` en `recovery-login.tsx`. Hay que activarlo cuando exista la integración.
- El logo «MP» de POLLO001 usa el color fijo #c8102e. Hay que cambiarlo por `brandColor` cuando la API lo tenga.
- Accesibilidad (AccessLint): la tienda y el login del repartidor tienen 0 fallas AA.

## Apps nativas (Capacitor)
- Cliente (`apps/mobile-customer`, `bo.com.fastpay.app`): carga `https://app.fastpay.com.bo/tiendas`. Un cambio solo web llega sin reinstalar.
- Repartidor (`apps/mobile-driver`, `bo.com.fastpay.repartidor`): lleva la web dentro del APK. Antes de `npx cap sync` hay que correr `node build-web.cjs` con `FLASH_MAPS_KEY`; sin la llave, el mapa no carga.
- Las dos están en 1.0.1, build 3 (PR #33). La versión se ve al final de «Mis pedidos» (cliente) y en «Mi cuenta», bajo «Cerrar sesión» (repartidor).
- El 2026-12-03 se corrigió el error «This page couldn't load» de la app de clientes. El puente nativo devuelve los listeners sin promesa (S38).
- `npx cap sync` cambia los saltos de línea de `capacitor.build.gradle`, `capacitor.settings.gradle` y `Package.swift`. Si no hay otro cambio, se restauran con `git checkout --`.

## Producción
- S39 (2026-12-05, `0e60440`, etiqueta `prod-s39-20261205`): tienda, Ops/Admin y web del repartidor. La API sigue en S36 y hay 65 migraciones. Las versiones anteriores quedan detenidas para poder volver atrás.
- Staging en v40. Procedimiento: ver la memoria del entorno y `deploy/production/cutover.py`.

## Pendientes
1. Pruebas manuales en el teléfono (A13) con los APK 1.0.1 (3), en especial lo afectado por el refactor:
   - un pedido de cada modalidad, con QR y con efectivo;
   - el QR que vence y se regenera;
   - la cotización de delivery;
   - mesas y el QR de mesa;
   - Mis pedidos y la recuperación;
   - el carrito y el catálogo.
2. Avisos al cliente: corregido el 2026-12-05 que los pedidos en efectivo no enviaran «confirmado» (el teléfono se suscribía después de la confirmación). Falta desplegarlo (API) junto con el contraste y las reservas.
3. Fase 3: rediseño de la app del repartidor en Pencil, página «App repartidor» (gJgKV). D1 dibujado y validado: `Tab Bar Repartidor` (czjne), `Ingreso` (p23eXJ), `Primer ingreso` (RbSLy), `Entregas` (XTuUb) y `Entregas sin entregas` (S3jZaC). D2 dibujado y validado: `Listo para salir` (KYVJ2), `En camino` (zMuec), `Cobro en efectivo` (xyXI1), `Código de entrega` (nHFYB) y `Ruta` (cQlaX); decisiones y copy nuevo en PLAN.md. D3 dibujado y validado: `Nuevo envío asignado` (itenH), `Entregas con envío nuevo` (w9glkh), `Avisos` (Qt6q8) y `Mi cuenta` (E6NYpE, con la versión). Falta el paso a código (pendientes en PLAN.md, «Fase 3»); «Mi cuenta» lleva la etiqueta de versión. Fase 4: Ops/Admin.
4. Quitar los « · » que quedan en pantallas anteriores al v3. La lista está en PLAN.md.
5. Mejoras opcionales:
   - gris secundario a 7:1 (AAA);
   - unas 10 imágenes sin dimensiones;
   - los efectos de restaurar y seguir el pedido que quedan en `flash-menu-client.tsx`;
   - que las vistas cambien la URL.
6. Si se decide, permitir el zoom con dos dedos en la app (hoy está bloqueado en `native-text-zoom.tsx`; el tamaño de texto del sistema sí se respeta).

## Entorno local
- API: `NODE_ENV=development pnpm start:dev` en `apps/api`. Para la suite e2e completa hace falta `FLASH_E2E_NO_THROTTLE=1`.
- Cliente: `pnpm dev`, puerto 3000. Repartidor: `pnpm dev`, puerto 3002. Solo puede correr un `next dev` por carpeta.
- Supabase corre en Docker Desktop, con 65 migraciones. Las pruebas e2e están en `packages/e2e`.

## Datos reales para los diseños
- Mr. Pollo, Sucursal Equipetrol:
  - delivery de 20–45 min, envío desde Bs 10 y mínimo de Bs 50;
  - retiro en 20 min;
  - pago con QR o en efectivo.
  - Precios: Pollo a la Broaster desde Bs 21 (Económico Bs 21, Cuarto Bs 30), Arroz chaufa Bs 10, Papas fritas Bs 15, Plátano frito Bs 5, Coca-Cola personal Bs 12.
- Boutique Lisbeth: ropa, retiro en tienda y pago con QR.
- Repartidor de ejemplo en staging: «Conductor», placa STG-160A.

## Notas del validador a tener presentes
- Texto de 12 px como mínimo y áreas táctiles de 44 × 44 px como mínimo.
- Usar el mismo texto para la misma cosa en todo el flujo (por ejemplo, «Envío desde Bs 10»).
- No usar « · » como separador, ni etiquetas en mayúsculas, ni tarjetas iguales con sombra.
- Precios, totales y cuentas regresivas con `tabular-nums`. Las cuentas regresivas respetan reduced-motion.
