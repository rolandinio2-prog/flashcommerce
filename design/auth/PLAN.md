# FastPay: cuenta del comprador (celular, Google y Apple)

Plan aprobado por el usuario el 2026-12-15. Reglas de seguridad: skill `fc-auth-seguridad`. Reglas visuales y tokens: `design/app/PLAN.md`.

## Decisiones
- Una sola cuenta de FastPay para todas las tiendas. Hoy la cuenta es por tienda, con celular y PIN, y el celular no se verifica.
- Solo compradores por ahora. Cajeros y repartidores siguen con su código y contraseña.
- Métodos: celular +591, Google y Apple.
- El código llega por SMS con Twilio (decisión del usuario, 2026-12-16, que reemplaza la de solo WhatsApp del mismo día). WhatsApp queda programado y apagado para más adelante, igual que las promociones por WhatsApp.
- **SMS la primera vez, después correo (decisión del usuario, 2026-12-22; reemplaza la de «solo correo» del mismo día).** El SMS a Bolivia cuesta unos US$ 0,22, así que se paga uno por cuenta:
  - la primera vez, el código prueba el celular por SMS (o WhatsApp cuando esté). El celular queda verificado y toma las cuentas con PIN de ese número, como antes;
  - en «Completa tus datos» el correo es obligatorio y se confirma con su propio código («Confirma tu correo», propósito `VERIFY_EMAIL`). La cuenta guarda solo un correo probado;
  - después, «Ingresar» y «Eliminar mi cuenta» envían el código al correo verificado de la cuenta. Una cuenta sin correo verificado lo recibe por SMS;
  - «¿No te llega al correo? Enviar por SMS» es el respaldo: dos SMS por hora por número, contados desde que se creó la cuenta;
  - «Ingresar» responde `channel: "AUTO"` y la pantalla no dice por dónde salió el código, así la respuesta es igual con cuenta y sin cuenta;
  - el correo se usa si el Mailer está configurado (`MAIL_RESEND_API_KEY` y `MAIL_FROM`) o en modo simulado; si no, el correo vuelve a ser opcional y todo va por SMS;
  - Google y Apple no cambian: confirman el celular con un código por SMS y el correo viene del proveedor.
- No se piden CI ni fecha de nacimiento.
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

Tercera fila, y=8800, código por correo (2026-12-22):

| Pantalla | Nodo |
|---|---|
| Ingresar, por correo | H1422 |
| Código de ingreso, por correo | Rv8JK |
| Completa tus datos, por correo | PBFMW |

Ingresar y Completa tus datos, por correo, miden más de 844 px porque la pantalla se desplaza. Esta fila es del flujo «solo correo», que se reemplazó: queda como referencia.

Cuarta fila, y=9900, SMS la primera vez y después correo (2026-12-22, aprobada por el usuario):

| Pantalla | Nodo |
|---|---|
| Ingresar, SMS la primera vez | u2kMS |
| Código de ingreso, sin decir el canal | qMRMl |
| Código de ingreso, puedes pedir otro | jJs2x |
| Completa tus datos, correo obligatorio | iuH3y |
| Confirma tu correo | BUNsu |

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
3. Celular: código por SMS y paso de las cuentas con PIN. Hecho (PR #165), apagado mientras no haya proveedor (ver «Etapa 3»).
4. Google y Apple en la web. En código, apagado mientras no estén los accesos (ver «Etapa 4»).
5. Google y Apple en las apps, con versión nueva.
6. Eliminar la cuenta. En código (ver «Etapa 6»). Falta la revisión de Apple, que va con la versión nueva de la app.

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
  - `sms`: envía con Twilio. Es el canal elegido.
  - `whatsapp`: envía con la API de Meta. Apagado, para más adelante.
- Se ofrece un solo canal a la vez. `GET /account/status` lo dice en `channel` y las pantallas lo nombran: «Enviar código por SMS», «Enviamos un código de 6 dígitos por SMS».
- Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `TWILIO_MESSAGING_SERVICE_SID` (o `TWILIO_FROM`). Opcional: `CUSTOMER_CODE_DAILY_SMS` (300). El texto empieza con «Tu código de FastPay es…», porque en Bolivia algunos operadores cambian el nombre del remitente por un número. En Twilio, los permisos geográficos de SMS permiten solo Bolivia.
- Variables: `CUSTOMER_CODE_SECRET` (32 caracteres o más); para WhatsApp, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_CODE_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE` (`es`) y `WHATSAPP_API_VERSION` (`v27.0`). Opcionales: `CUSTOMER_CODE_DAILY_WHATSAPP` (1000) y `CUSTOMER_CODE_ALERT_EMAIL`.
- La plantilla de Meta es de categoría autenticación, con botón de copiar código.
- Con el ingreso encendido, el invitado da solo nombre y celular; ya no crea un PIN.
- Límites: por número, 1 cada 60 s, 5 por hora y 10 por día; por IP, 30 por hora y 150 por día, porque las redes móviles comparten dirección.
- Al cambiar el texto de los términos, cambia la versión en `apps/customer/lib/legal.ts` y en `apps/api/src/customer-account/terms.ts`.

### Desvíos
- Sin Google ni Apple (etapa 4), y sin el separador «o».
- Mi cuenta no muestra Datos personales, Promociones. Ingreso y seguridad no permite cambiar ni conectar métodos, y por eso tiene otro subtítulo.
- Con un error, el reenvío aparece recién cuando pasan los 60 s.
- En el celular, el botón de cuenta ocupa el lugar de «Mis pedidos» en la barra: la pestaña Pedidos ya está abajo.
- Con sesión, el nombre y el celular del checkout son de solo lectura.
- No hay límite por dispositivo: se evita borrando la cookie.

### Antes de encenderlo en producción
- Empresa verificada en Meta, número dedicado y plantilla aprobada.
- Términos y Política de privacidad aprobados: `LEGAL.draft = false` en la web y `TERMS_DRAFT = false` en la API. Mientras sean borrador, la API no arranca en producción con el ingreso encendido.
- Dónde desactivar las promociones, antes de enviar la primera.
- Comprobación humana (Turnstile) ante señales de abuso: la pide la skill y no está hecha.

### Revisiones
- Seguridad (2026-12-16): sin saltos de ingreso. Se cerraron dos carreras: un PIN que entraba justo mientras el dueño tomaba la cuenta, y una sesión de tienda abierta mientras se cerraba la de FastPay. `deploy/staging/anonymize.sql` borra ahora las cuentas FastPay copiadas de producción.
- Diseño (2026-12-16): RECHAZADO por pedir otro código justo después de usar uno, textos del PIN con la sesión abierta, foco perdido y la frase de vencimiento. Todo corregido; el validador no volvió a revisar.

### Por decidir
- Si quien tiene sesión puede escribir otro nombre para quien recibe el pedido.

## Etapa 4 (2026-12-16)
- Migración `20261231001200_customer_oauth_v1`: viajes al proveedor, comprobantes de registro y el token cifrado de Apple.
- API `account/oauth`: `:provider/start`, `google/callback`, `apple/callback`, `draft`, `code`, `verify` y `link`.
- La identidad es el `sub` del proveedor. El celular siempre se confirma con un código, y unir cuentas pide una confirmación aparte.
- Vuelve a la página de donde salió. Desde el checkout, lo abre otra vez con el carrito y la forma de entrega.
- `CUSTOMER_OAUTH_PROVIDER=simulated` reemplaza a los dos con una página de prueba: solo local y staging.
- Accesos y variables: `design/auth/ACCESOS-GOOGLE-APPLE.md`.

### Desvíos
- Solo se ofrece en las direcciones de FastPay. En el subdominio o dominio propio de una tienda se ingresa con el celular: falta el paso de la sesión entre dominios que pide la skill.
- Dentro de la app y de los navegadores de Instagram, Facebook y TikTok no se muestran, porque Google los rechaza. La app los tendrá en la etapa 5.
- En Ingreso y seguridad se ven las cuentas conectadas, sin conectar ni quitar.

### Revisiones
- Seguridad (2026-12-16): sin hallazgos. Si alguien abandona «Completa tus datos», Apple no vuelve a dar su nombre y tendrá que escribirlo.
- Diseño (2026-12-16): RECHAZADO por un error que no se veía a 360 px y foco perdido en tres pasos. Todo corregido; el validador no volvió a revisar.

## Etapa 6 (2026-12-19)
- Migración `20261231001400_customer_account_deletion_v1`: cola para retirar el permiso de Apple.
- API `account/deletion`: ver qué lo impide, enviar el código y eliminar. El código va siempre al celular de la cuenta y uno de ingreso no sirve.
- Web `/cuenta/eliminar`, con entrada en «Mi cuenta». Al terminar, también se borran del navegador el nombre, el celular, el carnet y los borradores de pedido.
- Todo ocurre en una sola transacción. Si un pedido entra mientras se escribe el código, no se elimina nada.
- Apple se reintenta cada hora, hasta 30 días. Solo se puede probar con una cuenta real de Apple.
- Pruebas: `customer-delete-account.spec.ts`, con códigos simulados. No corre en staging mientras el código salga por SMS real.

### Desvíos
- También lo impiden una reserva de mesa vigente y ir ganando una subasta en curso. No están dibujados; siguen el estilo de ifMWG.
- Con varios motivos a la vez se muestra una lista, y cada pedido lleva a su seguimiento.
- Dice «en curso», no «en camino», y qué hacer si la tienda no cerró el pedido.
- Se avisa que se guardan los datos de la cuenta de una devolución y de quien recogió una encomienda: hoy se conservan hasta decidir el plazo.

### Límites conocidos
- Un pedido pagado que la tienda nunca cierra impide eliminar la cuenta: lo resuelve soporte con la tienda.
- Las reservas se reconocen por el celular escrito. Si otra persona reservó con ese número, la tienda tiene que cancelarla.

### Revisiones
- Seguridad (2026-12-19): sin saltos de ingreso ni forma de eliminar la cuenta de otra persona.
- Diseño (2026-12-19): APROBADO CON OBSERVACIONES. Se corrigieron el foco al aparecer un bloqueo y cuatro textos; el validador no volvió a revisar. Faltan dibujar en ifMWG la reserva, ir ganando una subasta y la lista con varios motivos.

## Textos legales (2026-12-18)
- Textos completos en `/terminos` y `/privacidad`, versión 2026-12-19. Siguen como borrador. Reglas en la skill `fc-textos-legales`.
- Empresa y contacto en `COMPANY` (`apps/customer/lib/legal.ts`): `soporte@` para reclamos y `privacidad@` para datos personales.
- Decisiones del usuario: devolver el 100 % de un pedido pagado con QR que se cancela, edad mínima de 18 años y borrar las ubicaciones de los repartidores a los 90 días.
- 2026-12-21, versión 2026-12-21: la Política agrega «El chat con la tienda y el asistente virtual» (Anthropic como proveedor de IA, conversaciones borradas a los 180 días por `AssistantService.purge`, la tienda o FastPay ven la conversación cuando les pasa el chat). Ver `design/chat/PLAN.md`.
- 2026-12-23, versión 2026-12-23: la Política agrega las promociones de cada tienda por WhatsApp (permiso en el checkout, baja con BAJA o en Mi cuenta → Promociones) y WhatsApp entre los proveedores. Ver `design/crm/PLAN.md`. Solo se encienden con `PROMO_WHATSAPP_PROVIDER`; en producción siguen apagadas hasta que Meta apruebe el número.
- 2026-12-26, versión 2026-12-26: «Devoluciones y cambios» aclara que se devuelve lo pagado por los productos devueltos y que el costo de envío no se devuelve, como hace `computeRefund` (`refund-rules.ts`). Un pedido cancelado sigue devolviendo el 100 %, envío incluido. Sin envío, el plazo de 7 días corre desde que el cliente retira el pedido, como cuenta `refundDeadline` (antes decía «desde el pago»). Misma versión: aún no estaba desplegada.

### Falta en el código antes de publicarlos
- ~~Devolver un pedido pagado con QR y cancelado~~ (hecho, ver «LQ5, pedidos cancelados» en `design/web/PLAN.md`).
- ~~Borrar las ubicaciones de los repartidores a los 90 días~~ (hecho, `DriverLocationRetentionService`; en producción desde la S114). Las copias diarias las conservan 14 días más, y la Política lo dice.
- ~~Eliminar la cuenta~~ (hecho, etapa 6). Dejar las promociones se pide por correo, con el procedimiento de `docs/ATENDER-PEDIDOS-DE-DATOS.md`. Falta decidir qué datos de compras se conservan y aprobar los plazos.
- Las tiendas ya aceptan los Términos al crearse, pero no ven los enlaces mientras son borrador. Al publicarlos, hay que pedirles que los acepten de nuevo.

## Pendiente del usuario
- Cuenta de Twilio de pago para producción. Meta (verificación, número y plantilla) solo cuando se encienda WhatsApp.
- Crear los accesos de Google y Apple: pasos en `ACCESOS-GOOGLE-APPLE.md`.
- Revisión de Términos y Política de privacidad por un abogado, y aprobación del usuario.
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

- SMS la primera vez, después correo (2026-12-22, u2kMS, qMRMl, jJs2x, iuH3y, BUNsu): APROBADO, sin FAIL; el usuario aprobó las cinco pantallas. Se corrigieron los avisos: la nota de dónde llega el código va antes del respaldo por SMS y es texto simple; se agregó el estado con «Pedir otro código» activo; se renombraron tres botones. Código incorrecto y vencido usan las pantallas ya aprobadas.

- Código por correo (2026-12-22, H1422, Rv8JK, PBFMW): APROBADO, sin FAIL; el usuario aprobó las tres pantallas el 2026-12-22. Avisos: los enlaces de Términos y Privacidad miden 20 px en el dibujo, pero en código ya tienen 44 px (`.legal a` en `account.module.css`); con el teclado abierto, «Crear mi cuenta» no debe quedar tapado; «Confirmar código» desactivado tiene poco contraste, como en la pantalla por SMS. El diseño se dibujó después del código, que ya coincidía con estos textos.
- Primera vuelta (2026-12-15): RECHAZADO por flujo y textos. Faltaban estados del código, el final de eliminar la cuenta y el acceso desde otras pantallas.
- Segunda vuelta (2026-12-15): APROBADO CON OBSERVACIONES. Después se corrigió el subrayado de los enlaces legales y se aplicaron las demás observaciones. El validador no volvió a revisar esos últimos cambios.
- No se revisó a 360 px ni el foco de teclado: se hará en el código.
- Las casillas llevan radio 6, para no confundirlas con un botón de opción.
- Texto provisional en Eliminar mi cuenta: qué compras conservan las tiendas.
- **APROBADO por el usuario (2026-12-15)**, las 26 pantallas y los dos accesos.
- Páginas legales (2026-12-15): el validador rechazó dos textos, ya corregidos. `Política de privacidad` (S5c9i) muestra 3 secciones de ejemplo; el texto completo está en el código. Pendiente de aprobación del usuario.
