---
name: fc-checklist-pagina
description: Verificación final de una página de FastPay antes de entregarla — fidelidad al diseño de Pencil (delegada en el agente design-validator), gating por servicios, productos y permisos, estados de carga, error y vacío, accesibilidad, tipos, lint y pruebas. Úsala al terminar cualquier página o pantalla de Platform, App Tienda, App Cliente o App Repartidor.
---

# Checklist final de una página

Marca cada punto con OK, FALLA o N/A y su evidencia (archivo:línea, comando o captura). Entrega la tabla al usuario en español. Si un punto falla, corrígelo antes de entregar.

## A. Fidelidad al diseño (delegada)

- [ ] Lanza el agente `design-validator` **en primer plano** con el URI del .pen, los IDs de nodo de las pantallas, los archivos cambiados y las decisiones del lote. Espera su veredicto en el mismo turno: no entregues ni te detengas «esperando al validador». Su sección G compara el código con el diseño.
- [ ] Corrige todo lo que marque como FAIL. Si el veredicto fue RECHAZADO, vuelve a lanzarlo.
- [ ] El validador compara código con el .pen, no la app en marcha. Si no hubo capturas reales, el informe lo dice.
- [ ] Revisa la página real en los anchos de la app:
  - celular a 360 y 390;
  - consola, Ops y Admin a 1440, 1280 y 1024;
  - marketplace, consola, Ops y Admin también a 1920: el contenido y las barras quedan alineados.
- [ ] `node .claude/skills/fastpay-pencil/scripts/check-css-tokens.mjs` sale con código 0.
- [ ] `sh .claude/skills/fastpay-pencil/scripts/impeccable-detect.sh` corrió (el validador lo hace en su sección H). Cada aviso se corrige o se justifica con la decisión del diseño que lo incluye.
- [ ] Los textos son los del diseño, sin reescribirlos.
- [ ] Ningún texto de seguridad, legal o de dinero se quitó por faltar en el diseño. Se mantiene y se anota como pendiente del .pen.
- [ ] Cada desvío obligado por la API está anotado en el `PLAN.md` del lote.

## B. Gating (ver `flashcommerce-contexto` §3 y §4)

- [ ] La página o pestaña se muestra u oculta solo con `permissions`, `products`, `services` o los estados de sucursal. Nunca con el rubro ni con el nombre de la tienda.
- [ ] Ningún código, nombre, color o imagen de un negocio concreto en el código (`git diff main | grep -nE "^\+.*(POLLO001|ROPA001|SUC001)"` sale vacío, salvo pruebas). La página sirve para un negocio recién creado, sin logo, color ni productos.
- [ ] Mismo criterio que `ops-strip.tsx`:
  - sin permiso, oculta;
  - sin `services` (API antigua), visible;
  - sin `LIVE`, oculta.
- [ ] Un servicio en `DRAINING` muestra «no acepta nuevos pedidos» y no rompe lo que ya existe.
- [ ] Si se necesitó una regla nueva, primero se agregó en la API (`operations-policy.ts` y `/ops/access`). No se resolvió solo en el front.
- [ ] Tienda suspendida (`billingOnly`): la página no se abre; solo «Mi plan».

## C. Estados

- [ ] Carga: un texto o esqueleto sobrio («Cargando…»).
- [ ] Error: `role="alert"` con un texto en español que dice qué pasó y qué hacer. Si hay datos viejos, se mantienen.
- [ ] Vacío: la pantalla «…, sin X» del diseño, si existe.
- [ ] Datos extremos (de Impeccable `harden`): nombres largos de tienda y producto, precios largos («Bs 12 345.50»), 0 y 1 elementos. Nada se corta, se superpone ni se sale de la pantalla.
- [ ] Acciones: `disabled` y `aria-busy` mientras corren, y el error de la API mostrado tal cual (ya viene en español).
- [ ] Las peticiones se cancelan al desmontar (`AbortController` o la marca `cancelled`).

## D. Accesibilidad

- [ ] Un `h1` por vista, `aria-current="page"` en la navegación activa y `aria-label` en cada `nav`.
- [ ] Cada campo tiene `label` con `htmlFor`, y su ayuda y error ligados con `aria-describedby`.
- [ ] Diálogos con foco atrapado, que devuelven el foco al botón que los abrió. Nada de `window.confirm` ni `alert`.
- [ ] Áreas táctiles de 44 px o más, texto de 12 px o más y contraste de 4.5:1 o más.
- [ ] Si la página corre en local, pasa `accessibility-scan` de AccessLint. Si el servidor de AccessLint no conecta, dilo.

## E. Código y tipos

- [ ] Las llamadas pasan por `lib/flash-api.ts` o el cliente del área, con tipos exportados. Nada de `fetch` suelto.
- [ ] Sin `any` nuevos. `npx tsc --noEmit -p apps/<app>` y `pnpm --dir apps/<app> lint` sin errores nuevos.
- [ ] Al menos `pnpm --dir apps/<app> build` si cambió una ruta. Lee `AGENTS.md`: Next 16.
- [ ] Si el flujo está cubierto por `packages/e2e/tests`, la prueba está actualizada. Si no se pudo correr, se dice.
- [ ] El comentario JSDoc del componente cita el lote y los IDs de Pencil.
- [ ] Todo está en una rama, sin commit. Se entregan los comandos para PowerShell (`git commit` con un `-m` por párrafo, sin comillas escapadas, último `-m` con `Co-Authored-By`) y la descripción del PR en inglés.
- [ ] La página se suma a la tabla §3.5 «Avance del paso a diseño» de `docs/analisis-paginas.md` (PR «pendiente» hasta el merge). En el repartidor, también se actualiza la tabla de `fc-repartidor-pages`.
