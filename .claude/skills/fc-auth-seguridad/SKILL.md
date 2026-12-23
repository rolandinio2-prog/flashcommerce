---
name: fc-auth-seguridad
description: Reglas de seguridad de la cuenta del comprador de FastPay — ingreso y registro con celular (código por SMS), Google y Apple, sesiones, unión de cuentas, cambio de celular o correo, eliminación de cuenta y datos personales. Úsala antes de diseñar, programar o revisar cualquier cosa de login, registro, OTP, código de verificación, PIN, «Completa tus datos», «Mi cuenta», sesiones, límites de intentos, OAuth, Sign in with Apple o Google, customer_accounts o customer_sessions, en apps/api, apps/customer y apps/mobile-customer.
---

# Cuenta del comprador: ingreso y seguridad

Lee antes `flashcommerce-contexto`. Para pantallas, además `fastpay-pencil` y `fc-cliente-pages`. El plan, las etapas y los nodos de Pencil están en `design/auth/PLAN.md`.

## 1. Estado: qué existe y qué no

Comprueba el código antes de confiar en esta tabla; es del 2026-12-16.

| Pieza | Estado |
|---|---|
| Celular + PIN de 6 dígitos, **por tienda** (`customer_accounts.tenant_id`) | Existe: `apps/api/src/commerce/order/customer-recovery.service.ts` |
| Código al celular (SMS con Twilio; WhatsApp apagado) | Existe, apagado sin `CUSTOMER_CODE_PROVIDER`: `phone-code*.ts` en `apps/api/src/customer-account` |
| Pasar las cuentas con PIN a la cuenta única | Existe: `store-account.service.ts` |
| Cuenta única y sus sesiones | Existe: `apps/api/src/customer-account`, tablas `fastpay_customer*` |
| Google y Apple en la web | Existen, apagados sin sus accesos: `oauth-*.ts` en `apps/api/src/customer-account` |
| Eliminar la cuenta | Existe: `account-deletion*.ts` en `apps/api/src/customer-account`, pantalla `/cuenta/eliminar` |
| Google y Apple en las apps, conectar o quitar un método | **No existen** |
| Correo transaccional (Resend) | Existe: `apps/api/src/signup/mailer.ts` |
| OAuth con `state` firmado y tokens cifrados (YouTube) | Existe, sirve de ejemplo: `apps/api/src/live/live-youtube.service.ts` |
| IP real para los límites | Existe: `apps/api/src/core/http/client-ip.ts` |
| Páginas de Términos y Privacidad | Borrador: `/terminos`, `/privacidad`, `apps/customer/lib/legal.ts` |

## 2. Decisiones del usuario (2026-12-15)

- Primero, solo compradores. Los cajeros siguen con su código y contraseña. Los dueños de tienda podrán sumar Google después.
- Repartidores (2026-12-23, FastPay Envíos E1): entran con su celular y un código por SMS, con las mismas reglas del §4 y del §5. Ver `design/envios/PLAN.md`.
- Métodos: celular, Google y Apple. Facebook y LinkedIn no.
- **SMS la primera vez, después correo** (2026-12-22, por costo: el SMS a Bolivia cuesta unos US$ 0,22). El primer código prueba el celular por SMS (WhatsApp, más adelante). El correo del registro es obligatorio y se confirma con su propio código. Los códigos siguientes van al correo verificado de la cuenta, con «Enviar por SMS» de respaldo. Detalle en `design/auth/PLAN.md`, «Decisiones».
- «Ingresar» no dice por dónde salió el código (`AUTO`): la respuesta es igual con cuenta y sin cuenta. Nunca registres el número, el correo ni el texto de error del proveedor.
- Sin Mailer configurado, el correo es opcional y todo va por SMS.
- Se amplían las sesiones propias de la API. No se migra a Supabase Auth.

No cambies una de estas decisiones sin preguntar.

## 3. Modelo de identidad

- **Una cuenta FastPay** para todas las tiendas. Las cuentas por tienda (`customer_accounts`) se enlazan a ella; pedidos, en vivo y subastas siguen usando su id.
- Cada método es una identidad aparte: `(proveedor, sub)` único. El `sub` es la clave, **nunca el correo**: puede cambiar o ser un relay de Apple.
- Un celular verificado pertenece a una sola cuenta.
- **No unas cuentas solo porque coincide el correo o el celular.** Para unir, la persona demuestra en ese momento que controla las dos: ingresó con el proveedor y verificó el celular con un código.
- No se puede quitar el último método de ingreso.

### Paso de las cuentas con PIN
1. El PIN sigue funcionando hasta que la etapa de celular esté en producción.
2. Al verificar el número con un código, sus cuentas por tienda se enlazan a la cuenta FastPay.
3. En la misma transacción se anulan el PIN y todas las sesiones anteriores: quien creó esa cuenta pudo no ser el dueño del número.
4. Los pedidos hechos sin cuenta no se asignan solo por tener el mismo celular. Se mantiene la regla actual: hace falta su `trackingToken`.

## 4. Código de un solo uso

| Regla | Valor |
|---|---|
| Formato | 6 dígitos con `crypto.randomInt` |
| Vence | 5 minutos |
| Usos | Uno. Se consume en la misma transacción que crea la sesión |
| Intentos | 5 por código; pedir otro código **no** reinicia la cuenta de fallos del número |
| Bloqueo | 15 minutos |
| Reenvío | 60 segundos. Solo vale el último código |
| Guardado | HMAC-SHA256 con clave del servidor, atado al número y al propósito. Nunca en claro |
| Comparación | `timingSafeEqual` |
| Propósito | `LOGIN`, `VERIFY_PHONE`, `CHANGE_PHONE` o `DELETE_ACCOUNT`: un código no sirve para otro fin |

- Un hash simple no basta: 6 dígitos se prueban todos en segundos si se filtra la tabla.
- Incrementa los intentos de forma atómica en SQL, como hace `assertCustomerRecoveryPin`.
- La respuesta de «enviar código» es igual exista o no la cuenta.
- El código no aparece en logs, errores, respuestas de la API ni analítica. Única excepción: en modo simulado la respuesta trae `testCode`. El celular se registra enmascarado (`•••• 4567`).
- En staging y local el proveedor es simulado. **En producción, la API no arranca si está en modo simulado.**

## 5. Abuso y costo

- **IP real:** usa `clientIpKey(req.ip)`. `trust proxy` confía solo en redes privadas (`TRUSTED_PROXIES`); nunca lo pongas en `true`, porque permitiría falsear `X-Forwarded-For`. Si cambia el recorrido de red, vuelve a probarlo en staging con dos IP.
- Límites de envío en la base, no solo en memoria: por número, por IP y total del día. La memoria se pierde al reiniciar.
- Tope de gasto diario con aviso al operador. Al llegar, se detiene el envío.
- Solo `+591` y celulares (8 dígitos que empiezan en 6 o 7). Abrir otro país es decisión del usuario.
- Turnstile aparece solo ante señales de abuso y se valida en el servidor.

## 6. Google y Apple

- La API valida el `id_token`: firma con las claves públicas del proveedor, `iss`, `aud` (lista de nuestros client id), `exp` y `nonce` de un solo uso. No confíes en datos que mande el front.
- En la web: código de autorización con `state` de un solo uso atado al navegador y `nonce`; PKCE con Google (Apple no lo documenta para la web).
- **Google prohíbe su login en un WebView.** La app de clientes carga la web en uno, así que usa un plugin nativo. Si la app instalada no lo trae, se ocultan los botones de Google y Apple.
- **Sin hacer:** tiendas en subdominio o dominio propio (hoy ahí solo se ingresa con celular). La regla: el ingreso ocurre en `app.fastpay.com.bo` y vuelve con un código de un solo uso, de vida corta y atado a ese destino. El destino se valida contra los dominios registrados; nunca una URL libre. No compartas la cookie con `Domain=.fastpay.com.bo`.
- Apple:
  - manda el nombre solo la primera vez: guárdalo en ese momento;
  - el correo puede ser `@privaterelay.appleid.com`, y hay que registrar nuestro remitente para que llegue;
  - no vuelvas a pedir un nombre o correo que Apple ya dio;
  - guarda cifrado el `refresh_token`, porque hace falta para revocar al eliminar la cuenta.
- Si se ofrece Google en iOS, Apple se ofrece al mismo nivel (Guideline 4.8). Confirma los textos con `capacitor-apple-review-preflight`.

## 7. Sesiones

- Token aleatorio de 32 bytes; en la base solo su SHA-256. Cookie `httpOnly`, `secure`, `sameSite=lax`, sin `Domain`.
- Token nuevo al ingresar y al unir cuentas.
- El comprador ve sus sesiones y puede cerrarlas.
- Piden un código nuevo, aunque haya sesión: cambiar celular o correo, quitar un método y eliminar la cuenta. Se avisa por el canal anterior.
- Al cambiar el celular se cierran las demás sesiones.
- Las rutas que modifican datos usan `RecoveryRequestGuard` o uno equivalente (origen y JSON).

## 8. Datos personales

- **Obligatorios:** nombre, apellido, celular verificado y aceptación de términos (con versión y fecha).
- **Correo:** obligatorio y confirmado con un código cuando hay códigos por correo; con Google o Apple viene del proveedor.
- Un celular sin verificar **nunca** toma las cuentas con PIN de ese número ni sus pedidos.
- **No se piden** CI ni fecha de nacimiento. La dirección se pide al comprar.
- Promociones: casilla aparte, sin marcar, con fecha de consentimiento.
- Ver tiendas y comprar como invitado sigue funcionando.
- Una tienda solo ve los datos de quien le compró, nunca la cuenta completa ni sus otras tiendas.

### Eliminar la cuenta
- Se hace dentro de la app, no por correo ni llamada. Desactivar no es eliminar.
- Pide un código y no procede con un pedido en curso, una devolución, una subasta sin terminar o sin pagar, o una reserva de mesa vigente.
- Borra las **filas** de identidades (si queda una, esa cuenta de Google o Apple no podrá registrarse otra vez), sesiones, correo, direcciones y avisos; revoca Apple; quita los datos personales de los pedidos que deban conservarse por contabilidad.
- El plazo y los datos que se conservan los define el usuario con su contador o abogado.

## 9. Textos

- «Ingresar» para entrar, «cuenta» para el registro y «código» para los 6 dígitos. No mezcles «iniciar sesión», «OTP» ni «PIN».
- El error dice qué pasó y qué hacer: «El código no coincide. Te quedan 3 intentos.»
- La pantalla del código advierte que FastPay no lo pide por llamada ni por chat.
- No prometas «100 % seguro». Di lo que se hace: quién ve el número y para qué.

## 10. Antes de entregar

Pruebas obligatorias:
- código vencido, reutilizado, de otro número y de otro propósito;
- dos verificaciones simultáneas del mismo código: solo una crea sesión;
- el bloqueo sobrevive a pedir otro código y a reiniciar la API;
- misma respuesta con cuenta y sin cuenta;
- `id_token` con `aud`, `iss`, `exp`, firma o `nonce` incorrectos;
- Google con el correo de otra cuenta: no entra en ella;
- cuenta con PIN creada por otra persona: al verificar el número, la sesión vieja muere;
- destino de retorno no registrado: se rechaza;
- cuenta eliminada: las sesiones dejan de servir.

Después: `security-review` sobre los cambios, `fc-checklist-pagina` en cada pantalla y `capacitor-apple-review-preflight` antes de subir la app.

Nunca leas ni imprimas `.env`, claves de Apple o Google, ni tokens de Meta. Los pone el usuario en el servidor.
