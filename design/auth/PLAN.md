# FastPay: cuenta del comprador (celular, Google y Apple)

Plan aprobado por el usuario el 2026-12-15. Reglas de seguridad: skill `fc-auth-seguridad`. Reglas visuales y tokens: `design/app/PLAN.md`.

## Decisiones
- Una sola cuenta de FastPay para todas las tiendas. Hoy la cuenta es por tienda, con celular y PIN, y el celular no se verifica.
- Solo compradores por ahora. Cajeros y repartidores siguen con su código y contraseña.
- Métodos: celular +591, Google y Apple.
- El código llega por WhatsApp directo con Meta. El SMS es solo respaldo.
- Correo opcional al entrar con celular. No se piden CI ni fecha de nacimiento.
- Comprar como invitado sigue disponible.
- Se amplían las sesiones propias de la API, sin Supabase Auth.

## Referencia revisada: Made-in-China (2026-12-15)
- Se toma: un solo flujo para entrar o crear cuenta, campo principal arriba y proveedores debajo, cerrar arriba a la izquierda.
- Se cambia: celular en lugar de correo, el botón dice lo que hace y hay salida como invitado.
- No se toma: degradado, botones en píldora, Facebook, LinkedIn ni el botón principal pálido (medido en 1,98:1).

## Pantallas
`design/app/fastpay-app.pen`, página «App clientes», fila y=4200.

| Pantalla | Nodo |
|---|---|
| Ingresar | gtCgF |
| Ingresar, celular inválido | oV7U5 |
| Ingresar, Google no se completó | u2ssl |
| Código de ingreso | dmYt7 |
| Código de ingreso, no coincide | X50WD |
| Código de ingreso, demasiados intentos | G0b3d |
| Completa tus datos, con Google | Xtxfn |
| Completa tus datos, con celular | Q5OTK |
| Completa tus datos, con errores | L1Ap5 |
| Unir con tu cuenta | fuuXR |
| Mi cuenta | kuT75 |
| Ingreso y seguridad | mDSMc |
| Eliminar mi cuenta | fmau0 |

Segunda fila, y=5300:

| Pantalla | Nodo |
|---|---|
| Ingresar, enviando código | aQTP2 |
| Ingresar, no se pudo enviar | yJsAS |
| Ingresar, límite de envíos | piKJs |
| Código de ingreso, por SMS | D6U522 |
| Código de ingreso, confirmando | Qk4cW |
| Código de ingreso, vencido | XB5iY |
| Completa tus datos, con Apple | Bojwk |
| Unir con tu cuenta, con Apple | v9gH6t |
| Eliminar mi cuenta, con pedido en curso | ifMWG |
| Código para eliminar la cuenta | IVN3y |
| Cuenta eliminada | zt7BZ |
| Inicio, con acceso a la cuenta (propuesta) | l6SNQB |
| Checkout, con acceso a la cuenta (propuesta) | Ydk0b |

`Inicio` (EV2df) y `Checkout` (Y8JFN), ya aprobadas, no se tocaron: las dos propuestas son copias.

Componentes: `Botón Google` (tA1m7) y `Botón Apple` (BxxmG).

## Recorridos
- **Celular, cuenta nueva:** Ingresar → Código → Completa tus datos → vuelve a donde estaba.
- **Celular, cuenta existente:** Ingresar → Código → vuelve a donde estaba.
- **Google o Apple, cuenta nueva:** proveedor → Completa tus datos → Código → vuelve a donde estaba.
- **Google o Apple, con un celular que ya tiene cuenta:** lo mismo, y después del código, Unir con tu cuenta.
- **Google o Apple, cuenta existente:** proveedor → vuelve a donde estaba.

Al volver, el carrito y el checkout quedan como estaban.

## Etapas
1. Diseño en Pencil. Hecho.
2. Base: cuenta única, sesiones, IP real detrás de nginx y páginas legales. Hecho (PR #158).
3. Celular: WhatsApp, SMS y paso de las cuentas con PIN. En código, apagado mientras no haya proveedor (ver «Etapa 3»).
4. Google y Apple en la web.
5. Google y Apple en las apps, con versión nueva.
6. Eliminar cuenta, pruebas e2e, `security-review` y revisión de Apple.

## Etapa 2 (2026-12-15)
- Migración `20261231001000_customer_identity_base_v1`: `fastpay_customers`, `fastpay_customer_identities`, `fastpay_customer_sessions` y `customer_accounts.fastpay_customer_id`.
- API `apps/api/src/customer-account`: `GET /account`, `GET /account/sessions`, `POST /account/sessions/:id/close`, `/sessions/close-others` y `/logout`. Nada crea cuentas todavía: eso es la etapa 3.
- La cookie es `__Host-fastpay_session` con HTTPS y `fastpay_session` en local.
- IP real: `apps/api/src/core/http/client-ip.ts`. Solo se confía en saltos de red privada. El límite cuenta por IPv4 o por /64 en IPv6.
- Páginas `/terminos` y `/privacidad` con `LEGAL.draft = true` (`apps/customer/lib/legal.ts`): avisan que son borrador, no se indexan y nada las enlaza.
- Pruebas: `client-ip.spec.ts`, `device-label.spec.ts` y `customer-account.spec.ts` (e2e).
- La IP real se comprobó en staging v136 a través de nginx y la web.

## Etapa 3 (2026-12-16)
- Migración `20261231001100_customer_phone_code_v1`: códigos (solo su HMAC, dos días), bloqueos por número, comprobantes de registro y el enlace entre la sesión de la tienda y la de FastPay. Un trigger cierra la de la tienda cuando se cierra la de FastPay.
- API: `GET /account/status`, `POST /account/code`, `/account/code/verify`, `/account/signup` y `/account/store-session`.
- Páginas `/ingresar`, `/cuenta` y `/cuenta/seguridad`. El mismo ingreso se abre como diálogo desde el checkout, Mis pedidos, la reserva de mesas, el chat y la subasta, sin perder lo que estaba abierto.
- **Interruptor:** `CUSTOMER_CODE_PROVIDER`.
  - Vacío: apagado. La tienda sigue con su PIN y no aparece ningún acceso nuevo.
  - `simulated`: no envía nada y la pantalla muestra el código. Solo local y staging; en producción la API no arranca.
  - `whatsapp`: envía con la API de Meta.
- Variables: `CUSTOMER_CODE_SECRET` (32 caracteres o más); para WhatsApp, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_CODE_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE` (`es`) y `WHATSAPP_API_VERSION` (`v27.0`). Opcionales: `CUSTOMER_CODE_DAILY_WHATSAPP` (1000), `CUSTOMER_CODE_DAILY_SMS` (100) y `CUSTOMER_CODE_ALERT_EMAIL`.
- La plantilla de Meta es de categoría autenticación, con botón de copiar código.
- Con el ingreso encendido, el invitado da solo nombre y celular; ya no crea un PIN.
- Límites: por número, 1 cada 60 s, 5 por hora y 10 por día; por IP, 30 por hora y 150 por día, porque las redes móviles comparten dirección.
- Al cambiar el texto de los términos, cambia la versión en `apps/customer/lib/legal.ts` y en `apps/api/src/customer-account/terms.ts`.

### Desvíos
- Sin Google ni Apple (etapa 4), y sin el separador «o».
- Mi cuenta no muestra Datos personales, Promociones ni Eliminar mi cuenta. Ingreso y seguridad no permite cambiar ni conectar métodos, y por eso tiene otro subtítulo.
- Con un error, el reenvío aparece recién cuando pasan los 60 s.
- En el celular, el botón de cuenta ocupa el lugar de «Mis pedidos» en la barra: la pestaña Pedidos ya está abajo.
- Con sesión, el nombre y el celular del checkout son de solo lectura.
- No hay límite por dispositivo: se evita borrando la cookie.

### Antes de encenderlo en producción
- Empresa verificada en Meta, número dedicado y plantilla aprobada.
- Elegir el proveedor de SMS: hasta entonces solo hay WhatsApp.
- Términos y Política de privacidad aprobados: `LEGAL.draft = false` en la web y `TERMS_DRAFT = false` en la API. Mientras sean borrador, la API no arranca en producción con el ingreso encendido.
- Dónde desactivar las promociones, antes de enviar la primera.
- Comprobación humana (Turnstile) ante señales de abuso: la pide la skill y no está hecha.

### Revisiones
- Seguridad (2026-12-16): sin saltos de ingreso. Se cerraron dos carreras: un PIN que entraba justo mientras el dueño tomaba la cuenta, y una sesión de tienda abierta mientras se cerraba la de FastPay. `deploy/staging/anonymize.sql` borra ahora las cuentas FastPay copiadas de producción.
- Diseño (2026-12-16): RECHAZADO por pedir otro código justo después de usar uno, textos del PIN con la sesión abierta, foco perdido y la frase de vencimiento. Todo corregido; el validador no volvió a revisar.

### Por decidir
- Si quien tiene sesión puede escribir otro nombre para quien recibe el pedido.
- Eliminar mi cuenta (etapa 6) antes de subir una versión de la app a Apple o Google.

## Pendiente del usuario
- Nombre legal, NIT, domicilio y contacto para pedidos sobre datos personales: sin eso no se publican las páginas legales.
- Definir qué pasa con un pedido pagado con QR y cancelado: hoy las devoluciones solo aceptan pedidos completados.
- Verificar la empresa en Meta y dedicar un número a WhatsApp.
- Crear los clientes OAuth de Google y activar Sign in with Apple.
- Textos de Términos y Política de privacidad.
- Confirmar con contador o abogado qué datos de compras se conservan al eliminar una cuenta, y por cuánto tiempo.

## Notas para el código
- «Volver» desde Completa tus datos, con celular, regresa a Ingresar: el código ya se usó.
- La casilla de Términos empieza sin marcar. Las pantallas muestran el formulario lleno.
- En el Checkout, «Ingresar» desaparece con la sesión abierta.
- Mientras se envía un código, los demás botones quedan deshabilitados.
- `Código para eliminar la cuenta` usa los mismos errores que el código de ingreso, con «Conservar mi cuenta» en lugar de «Usar otro número».
- `Código de ingreso, demasiados intentos`: si se llega desde Google o Apple, se oculta ese botón. Si se llega desde Eliminar mi cuenta, solo queda «Volver a Mi cuenta».
- Eliminar la cuenta también se impide con una devolución en proceso o una subasta ganada sin pagar. Los textos están anotados en ifMWG.
- `Código de recuperación` (YxYQf), el PIN actual, sigue hasta la etapa 3. Entonces lo reemplaza `Código de ingreso`.

## Segundo lote, sin diseñar
- Cambiar el celular; quitar o conectar un método.
- Editar datos personales y promociones.
- Ingreso en computadora.

## Notas de validación
- Primera vuelta (2026-12-15): RECHAZADO por flujo y textos. Faltaban estados del código, el final de eliminar la cuenta y el acceso desde otras pantallas.
- Segunda vuelta (2026-12-15): APROBADO CON OBSERVACIONES. Después se corrigió el subrayado de los enlaces legales y se aplicaron las demás observaciones. El validador no volvió a revisar esos últimos cambios.
- No se revisó a 360 px ni el foco de teclado: se hará en el código.
- Las casillas llevan radio 6, para no confundirlas con un botón de opción.
- Texto provisional en Eliminar mi cuenta: qué compras conservan las tiendas.
- **APROBADO por el usuario (2026-12-15)**, las 26 pantallas y los dos accesos.
- Páginas legales (2026-12-15): el validador rechazó dos textos, ya corregidos. `Política de privacidad` (S5c9i) muestra 3 secciones de ejemplo; el texto completo está en el código. Pendiente de aprobación del usuario.
