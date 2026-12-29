# FlashCommerce (FastPay)

Plataforma multi-negocio de Bolivia: tienda, envíos, ventas en vivo y cobro con QR del BCP. Responde en español.

- `apps/api`: NestJS 11 con `pg` directo.
- `apps/customer`: Next 16. App Cliente `(tienda)`, App Tienda `(backoffice)` y `(delivery)`, consola `(platform)`.
- `apps/driver`: Next 16. App Repartidor.
- `apps/mobile-*`: Capacitor. `packages/e2e`: Playwright. `supabase/migrations`: esquema.

Antes de cambiar una página, lee la skill `flashcommerce-contexto` y la `fc-*` del área. Antes de escribir código Next, lee el `AGENTS.md` de esa app.

## Forma de trabajo

- Los cambios van en una rama, nunca en `main`. El usuario hace commit, push y merge: entrega los comandos y la descripción del PR en inglés.
- No leas `.env` ni imprimas secretos. No borres contenedores, volúmenes ni imágenes de Docker sin permiso.
- El repo usa pnpm; `npx` de paquetes externos falla dentro de esta carpeta.

## Reglas de revisión

Marca como error todo cambio que incumpla una de estas reglas. Señala la línea y qué pasaría en producción.

### Negocios y permisos
- Toda consulta a datos de un negocio filtra por `tenant_id` y, si corresponde, `branch_id`. Esos valores salen de la sesión, no del cuerpo ni de la URL. En rutas públicas, se resuelven y validan en el servidor.
- La API valida permiso, producto, servicio y estado de la sucursal. Ocultar algo en el front no protege nada.
- Un permiso nuevo se agrega primero en `operations-policy.ts` y en `/ops/access`.
- Gating en el front: sin permiso, oculto; sin `services` (API antigua), visible; sin producto `LIVE`, oculto. Nunca por rubro.
- El envío con terceros no exige el producto `DELIVERY`; los repartidores FastPay sí.
- Ningún negocio concreto en el código: ni códigos, nombres, colores o fotos, ni un negocio por defecto. Única excepción: las dos salsas incluidas.

### Dinero
- El servidor calcula precios, totales, comisiones y envíos. Un monto del cliente solo sirve para comparar.
- En la base, `numeric`; en TypeScript, redondeo a centavos en cada resultado. Nunca compares decimales sin redondear.
- Un pago QR solo pasa a `PAID` con la confirmación del BCP. Si hay duda, queda en `REVIEW_REQUIRED`, nunca pagado.
- Callbacks, cortes, depósitos y devoluciones son idempotentes: repetirlos no duplica dinero ni movimientos.
- Al libro de liquidaciones entra solo lo cobrado con QR en línea, no el efectivo. Se corrige con otro movimiento, sin editar ni borrar los anteriores.
- El corte necesita dos aprobaciones de personas distintas y no se aprueba con diferencias de conciliación sin resolver.
- Las reglas completas (LQ1 a LQ5) están en `design/web/PLAN.md`.

### Base de datos y concurrencia
- Lo que cambia varias tablas va en `withTransaction`, y todas sus consultas usan el `client` recibido, no `databaseService.query`.
- Stock, pagos, subastas y cambios de estado bloquean la fila (`FOR UPDATE`) o usan un `UPDATE` condicionado.
- Dentro de una transacción no se llama a servicios externos (BCP, SMS, correo).
- SQL siempre con parámetros (`$1`), sin concatenar valores.
- Una migración ya aplicada no se edita: se crea otra. Toda tabla nueva activa RLS y revoca el acceso de `anon` y `authenticated`.

### Cuentas, sesiones y datos personales
- Los códigos y tokens de sesión se guardan como hash, se comparan con `timingSafeEqual` y los códigos se consumen en la misma transacción que crea la sesión.
- La respuesta es igual exista o no la cuenta. Los límites de intentos viven en la base y usan `clientIpKey(req.ip)`.
- No se unen cuentas porque coincida el correo o el celular.
- Las rutas que modifican datos con cookie validan origen y JSON.
- Ni logs ni errores muestran códigos, tokens, correos o celulares completos.
- Una tienda solo ve los datos de quien le compró.
- El detalle está en la skill `fc-auth-seguridad`. Si el cambio afecta lo que prometen los Términos o la Privacidad, el texto cambia en el mismo PR (`fc-textos-legales`).

### Errores y front
- Ningún `catch` oculta un fallo de pago, stock, sesión o envío: se propaga, se registra o deja un estado que alguien pueda revisar.
- Las llamadas pasan por `lib/flash-api.ts` o el cliente del área, con tipos. Sin `any` nuevos.
- Cada vista cubre carga, error (`role="alert"`) y vacío. Las acciones se deshabilitan mientras corren.
- Textos en español de Bolivia, de «tú», y montos como «Bs 12» o «Bs 12.50».
- `apps/driver` se exporta estático para el teléfono: sin código de servidor.
- `apps/api` no importa paquetes que no estén en su `package.json`.

### Pruebas
- Un cambio en dinero, permisos o sesiones trae una prueba del caso que falla, no solo del que funciona.
- Si cambia un flujo cubierto por `packages/e2e/tests`, cambia su prueba.

### Qué no reportar
- Formato o gustos que ya cubren ESLint y Prettier.
- Diferencias con Pencil: las revisa el agente `design-validator`.
- Los «Desvío» anotados en un `PLAN.md` y los pendientes que las skills ya listan.

## Comprobaciones

```bash
pnpm --dir apps/api test
pnpm --dir apps/api build
pnpm --dir apps/customer exec tsc --noEmit
pnpm --dir apps/customer lint
pnpm --dir apps/driver exec tsc --noEmit
pnpm --dir apps/driver lint
node .claude/skills/fastpay-pencil/scripts/check-css-tokens.mjs
```

GitHub corre estas mismas comprobaciones en cada PR (`.github/workflows/checks.yml`), menos las e2e.

`pnpm --dir apps/api test:db` prueba las devoluciones, el efectivo y las liquidaciones de repartidores contra un Postgres local con todas las migraciones (`TEST_DATABASE_URL`). Crea sus propios negocios y los borra; GitHub también las corre.

`pnpm --dir apps/api lint` corrige archivos por su cuenta (`--fix`): revisa el diff después. Las pruebas e2e necesitan el entorno local o staging; si no las corriste, dilo.
