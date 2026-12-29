# Traspaso: rediseño UX/UI de FastPay (Pencil y código)

Pega en el chat nuevo: «Lee `design/app/HANDOFF.md` y continúa con el pendiente que elijas». Los rediseños web (W1 a W4) y de plataforma (P1 a P4) ya están en producción.

> Rediseño web (Ops/Admin, consola de plataforma y tienda en computadora): tiene su propio apartado en [`design/web/PLAN.md`](../web/PLAN.md) y su archivo `design/web/fastpay-web.pen`. Usa los mismos tokens y reglas que este documento.
> Tienda de ropa con tarjetas (2026-12-19, aprobado): «V7» en `design/web/PLAN.md`, pantallas aT6JE y KRMHc.
>
> Plataforma (consola de FastPay y personalización de tiendas): apartado propio en [`design/platform/PLAN.md`](../platform/PLAN.md) y su archivo `design/platform/fastpay-platform.pen`.

## Contexto
- Proyecto: `C:\Projects\FlashCommerce` (FastPay: app de clientes, app del repartidor, Ops/Admin, API). Responder siempre en español.
- El rediseño v3 de la app de clientes está en Pencil, pasado a código y en producción (S37 a S40, 2026-12-03 a 2026-12-05).
- El rediseño de la app del repartidor (fase 3) está en Pencil, pasado a código y en producción (S41, 2026-12-05). Lo probó el usuario en el A13 con un pedido completo; los ajustes que pidan los repartidores se harán después.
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
- **fastpay-pencil**: el flujo de diseño. Úsala para cualquier pantalla, lote o paso a código. Incluye `tokens.json` y `scripts/check-css-tokens.mjs`, que se corre desde la raíz y compara los tokens CSS de `apps/customer` y `apps/driver` (desde la fase 3, `apps/driver/app/globals.css` también define los tokens).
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
- Documento: `file:///c%3A/Projects/FlashCommerce/design/app/fastpay-app.pen`, páginas «App clientes» y «App repartidor» (gJgKV).
- Se lee y se escribe solo con las herramientas MCP de Pencil, nunca con Read, Grep ni Bash.
- Variables: los tokens de `tokens.json` (desde el 2026-12-05 incluye `primario-texto` #B71F1F para texto rojo sobre primario-suave) y la tabla de PLAN.md. Primario rojo #D62828 desde el 2026-12-03. Siempre como `$primario`, `$tinta`…, nunca hex sueltos.
- Componentes: `Status Bar` (c5NW1B) y `Tab Bar` (p7NGn). La pestaña activa lleva fondo primario-suave con radio 14 y el icono y el texto en primario 600.
- Pantallas, todas aprobadas por el validador y por el usuario:
  - Lote 1: `Inicio` (EV2df), `Tienda` (R9etNd) y `Carrito` (hIQpG).
  - Lote 2: `Checkout` (Y8JFN), `Pago QR` (av21a), `Pago QR vencido` (yAcV0), `Seguimiento` (JoCwX) y `En vivo` (AeA89).
  - Lote 3: `Buscar` (vz2My), `Mis pedidos` (t1cYg) y `Código de recuperación` (YxYQf). El código llega por WhatsApp, por decisión del usuario.
- El 2026-12-05 se sincronizó `Mis pedidos` con el código: «Quitar», «Versión 1.0.1 (3)» y logos de 44 px. Detalle en PLAN.md.
- Página «App repartidor», todas aprobadas (PR #36 a #38):
  - Componente `Tab Bar Repartidor 2` (IEtbh): Entregas, Ganancias, Avisos y Cuenta. Reemplaza a czjne (lote 7, 2026-12-29; ids y desvíos en `PLAN.md`).
  - D1: `Ingreso` (p23eXJ), `Primer ingreso` (RbSLy), `Entregas` (XTuUb) y `Entregas sin entregas` (S3jZaC).
  - D2: `Listo para salir` (KYVJ2), `En camino` (zMuec), `Cobro en efectivo` (xyXI1), `Código de entrega` (nHFYB) y `Ruta` (cQlaX).
  - D3, en la segunda fila: `Nuevo envío asignado` (itenH), `Entregas con envío nuevo` (w9glkh), `Avisos` (Qt6q8) y `Mi cuenta` (E6NYpE).
  - Decisiones del usuario: se mantienen los pasos de la app (5 con efectivo, 4 con QR), la barra de pestañas se oculta al cobrar y al entregar, y no hay «rechazar» (solo «Más tarde»).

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

## Código (apps/driver)
- Partes 1 a 3 en código y en producción (PR #39 a #41). Detalle y desvíos en PLAN.md, «Fase 3».
- Archivos: `driver-session-client.tsx` (sesión, ingreso, primer ingreso y encabezado), `driver-workspace.tsx` (entregas, pasos con `step()`, cobro, código, Ruta, Avisos, Mi cuenta y el aviso de nuevo envío), `driver-tracking-map.tsx` y `app/globals.css`.
- La API agrega `vehiclePlate` y `branches` a `/driver/me`. El aviso al repartidor dice «Nuevo envío asignado, pedido #N», y todos los avisos escriben los montos enteros sin decimales («Bs 66»).
- Para ver pantallas sin la API real, se simulan las respuestas con Playwright (`page.route`). El aviso a pantalla completa solo se puede probar en el teléfono.

## Apps nativas (Capacitor)
- Cliente (`apps/mobile-customer`, `bo.com.fastpay.app`): carga `https://app.fastpay.com.bo/tiendas`. Un cambio solo web llega sin reinstalar.
- Repartidor (`apps/mobile-driver`, `bo.com.fastpay.repartidor`): lleva la web dentro del APK. Antes de `npx cap sync` hay que correr `node build-web.cjs` con `FLASH_MAPS_KEY`; sin la llave, el mapa no carga.
- Repartidor en 1.0.2, build 4 (PR #43, con el rediseño); clientes sigue en 1.0.1, build 3 (sin cambios nativos). La versión se ve al final de «Mis pedidos» (cliente) y al pie de «Mi cuenta» (repartidor). Ninguna está publicada todavía en las tiendas; los APK instalados en el A13 son de prueba.
- El 2026-12-03 se corrigió el error «This page couldn't load» de la app de clientes. El puente nativo devuelve los listeners sin promesa (S38).
- `npx cap sync` cambia los saltos de línea de `capacitor.build.gradle`, `capacitor.settings.gradle` y `Package.swift`. Si no hay otro cambio, se restauran con `git checkout --`.

## Producción
- Al 2026-12-07: API, tienda y Ops/Admin (backoffice) en S52 (`89d288c`); web del repartidor en S41 (`89440ed`). 67 migraciones. Las versiones anteriores quedan detenidas para poder volver atrás.
- Staging en v53. Las migraciones de staging se aplican como `supabase_admin` (`docker exec -u postgres fastpay-staging-postgres-v1 psql -U supabase_admin`); en producción las aplica `cutover.py`. Procedimiento: ver la memoria del entorno y `deploy/production/cutover.py` (cada release lleva su `release-sNN.json` en `/opt/fastpay/releases/prod-sNN-…`).
- Staging apaga el límite de logins para la suite e2e con `FLASH_DEPLOYMENT=staging` y `FLASH_E2E_NO_THROTTLE=1` en el servicio `api` (ver `deploy/staging/README.md`). Antes fallaban platform-console, product-videos y store-subdomain por 429.

## Pendientes
1. Publicar la app del repartidor 1.0.2 (4) en las tiendas: iOS por Codemagic (`ios-driver`, TestFlight) y Android con un AAB firmado. Al subirla, etiquetar `mobile-driver-v1.0.2+4`. Antes de Play Store, agregar la huella de la llave de publicación a `assetlinks.json`.
2. Restos del rediseño web (ver los desvíos en `design/web/PLAN.md`): panel lateral del pedido en Ops, interior de Caja y Envíos, «Cancelar pedido» (falta API), «Conductores» o «Repartidores», combos antiguos sueltos en el catálogo.
3. Plataforma (ver `design/platform/PLAN.md`): que el operador edite la tienda de un negocio desde la consola; la barra superior de la consola no cabe a 360 px.
4. Cargar la placa de RSV01 en Ops (sin placa, «Mi cuenta» oculta la fila).
5. Pruebas manuales que quedan en el A13: un pedido en efectivo con el rediseño del repartidor (paso «cobrar», «Faltan Bs …», cambio), el QR que vence y se regenera, mesas y el QR de mesa.
6. Ajustes del repartidor según lo que digan los repartidores al usarlo.
7. Mejoras opcionales:
   - gris secundario a 7:1 (AAA);
   - unas 10 imágenes sin dimensiones;
   - los efectos de restaurar y seguir el pedido que quedan en `flash-menu-client.tsx`;
   - que las vistas cambien la URL.
8. Si se decide, permitir el zoom con dos dedos en la app (hoy está bloqueado en `native-text-zoom.tsx`; el tamaño de texto del sistema sí se respeta).

## Entorno local
- API: `NODE_ENV=development pnpm start:dev` en `apps/api`. Para la suite e2e completa hace falta `FLASH_E2E_NO_THROTTLE=1`, y `FLASH_PUSH_PROVIDER=simulated` para las pruebas de avisos. Si corre desde `dist` (`node dist/main`), hay que recompilar (`npx nest build`) y reiniciarla para que tome cambios.
- Cliente: `pnpm dev`, puerto 3000. Repartidor: `pnpm dev`, puerto 3002. Solo puede correr un `next dev` por carpeta.
- Supabase corre en Docker Desktop, con 67 migraciones (se aplican con `pnpm exec supabase migration up --local`). Las pruebas e2e están en `packages/e2e`.

## Datos reales para los diseños
- Mr. Pollo, Sucursal Equipetrol:
  - delivery de 20–45 min, envío desde Bs 10 y mínimo de Bs 50;
  - retiro en 20 min;
  - pago con QR o en efectivo.
  - Precios: Pollo a la Broaster desde Bs 21 (Económico Bs 21, Cuarto Bs 30), Arroz chaufa Bs 10, Papas fritas Bs 15, Plátano frito Bs 5, Coca-Cola personal Bs 12.
- Boutique Lisbeth: ropa, retiro en tienda y pago con QR.
- Repartidor de ejemplo en staging: «Conductor», placa STG-160A.
- En producción la tienda de prueba se llama «Venta de Pollos Piloto», sucursal «Sucursal Piloto»; repartidor RSV01 (Rolando Soliz), sin placa.

## Notas del validador a tener presentes
- Texto de 12 px como mínimo y áreas táctiles de 44 × 44 px como mínimo.
- Usar el mismo texto para la misma cosa en todo el flujo (por ejemplo, «Envío desde Bs 10»).
- No usar « · » como separador, ni etiquetas en mayúsculas, ni tarjetas iguales con sombra.
- Precios, totales y cuentas regresivas con `tabular-nums`. Las cuentas regresivas respetan reduced-motion.

## LQ4, repartidores: lote en Pencil (2026-12-13, pendiente de aprobación)

App (fastpay-app.pen, «App repartidor», fila y=2000): `Mis ganancias` amX0o, `Mis ganancias con efectivo pendiente` GoYFW, `Cuenta para depósitos` jqH7F, `Cuenta para depósitos con corrección` DJ4dq, `Mi cuenta con ganancias` w7JT6L.
Web (fastpay-web.pen): `Administración, liquidaciones con repartidores` Ek8tX (LQ1), `Administración, equipo, repartidores` za7Dk (W4).
Plataforma (fastpay-platform.pen): `Plataforma, depósitos del día con repartidores` XVbu6 (LQ2).

## LQ5, devoluciones: lote en Pencil (2026-12-13, pendiente de aprobación)
- App clientes: `Seguimiento, devolución en proceso` FeB1t y `Seguimiento, devuelto` T99xqh (recreadas el 2026-12-13) (copias de `Seguimiento` sin mapa ni repartidor).
- Web y plataforma: ver design/web/PLAN.md «LQ5, pantallas y validación».

## Ubicación sin actualizar (2026-12-13, pendiente de aprobación)

- App clientes: `Seguimiento, ubicación sin actualizar` upP4o.
- Nodos: etiqueta ftBBO, aviso tXkwj.
- Nota: el documento volvió a cargar `Seguimiento, devolución en proceso` TFLOU y `Seguimiento, devuelto` fuUGe (no aparecen FeB1t/T99xqh).

## Ingreso y cuenta del comprador: lote en Pencil (2026-12-15, aprobado por el usuario)

- App clientes, filas y=4200 e y=5300: 26 pantallas. Nodos, recorridos y validación en [`design/auth/PLAN.md`](../auth/PLAN.md).
- Reglas de seguridad: skill `fc-auth-seguridad`.

## Asistente de chat: lote en Pencil (2026-12-21, aprobado por el usuario)
- 8 pantallas en la fila y=7700 de «App clientes». Nodos y decisiones en `design/app/PLAN.md`, «Asistente de chat».
