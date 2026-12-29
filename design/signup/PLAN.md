# FastPay: alta de tiendas por cuenta propia

Decidido con el usuario el 2026-12-11. Las tiendas se crean solas desde el marketplace; la plataforma supervisa y solo revisa una vez los datos para cobrar.

## Decisiones
- Tres planes:
  - **Tienda**: COMMERCE;
  - **Tienda + Envíos**: COMMERCE + DELIVERY;
  - **Completo**: COMMERCE + DELIVERY + LIVE.

  Los precios se editan en la consola de la plataforma.
- Prueba de 1 mes al crear la tienda; después se paga el plan con QR, y si no se paga se suspende sola (facturación existente).
- La cuenta se confirma por correo (enlace con código), sin SMS ni WhatsApp.
- Para cobrar con QR y aparecer en el marketplace la tienda debe estar verificada: CI o NIT y una cuenta bancaria a nombre del titular. Un operador la revisa una vez en la consola.
- El vendedor personaliza su tienda él mismo desde el primer día: logo, color, portada, estilo, mensaje, contacto y promoción. Usa el panel «Tienda» existente (P3 + T2), con vista previa y «Publicar cambios».

## Estados de una tienda
| Estado | Qué puede hacer |
|---|---|
| Correo sin confirmar | Nada; solo reenviar el correo |
| Prueba | Armar catálogo, personalizar y ver su tienda por enlace; no cobra ni aparece en el marketplace |
| Verificación pendiente | Lo mismo, con sus datos de cobro enviados |
| Verificada | Cobra con QR, recibe pagos diarios y aparece en el marketplace |
| Suspendida | Por falta de pago o por el operador |

## Lotes de diseño (Pencil, `design/marketplace/fastpay-marketplace.pen`, junto al marketplace)
- **V1 Crear mi tienda**, computadora y celular:
  - elegir plan;
  - datos del negocio y la dirección `minegocio.fastpay.com.bo`;
  - cuenta (correo y contraseña);
  - «Revisa tu correo».
- **V2 Primeros pasos** (panel del negocio): una lista de pasos que se van marcando como hechos:
  - personalizar tu tienda;
  - agregar productos;
  - activar cobros;
  - publicar.

  Incluye los avisos de prueba y de días restantes.
- **V3 Activar cobros**: CI o NIT, cuenta bancaria y estado de la verificación.
- **V4 Mi plan**: plan actual, cambiar de plan y «Pagar mi plan» con QR.
- **V5 Consola de la plataforma**:
  - planes y precios;
  - bandeja «Por verificar»;
  - tiendas nuevas y pruebas por vencer.

## Etapas de código
- **A1**: planes (migración y consola) y alta pública con confirmación por correo. Crea el negocio, la sucursal y el administrador con la lógica de «Nuevo negocio». Tiene límite de intentos.
- **A2**: «Primeros pasos» en el panel y estado de la tienda. El marketplace solo muestra tiendas verificadas con catálogo.
- **A3**: «Activar cobros» y bandeja «Por verificar»; el QR solo cobra si la tienda está verificada.
- **A4**: «Mi plan» y pago del plan con QR.

## Pendiente de definir
- Los precios de cada plan.
- El servicio de envío de correos (proveedor SMTP o API) y su remitente.

## Estado V1 (2026-12-11)

| Pantalla | Nodo |
|---|---|
| Plan (celular) | y2L6kd |
| Negocio (celular) | o242mr |
| Cuenta (celular) | qnJBR |
| Revisa tu correo (celular) | sSP9e |
| Dirección ocupada (celular) | KlneW |
| Cuenta con errores (celular) | bFnMX |
| Plan (computadora) | OKD5h |
| Negocio (computadora) | S22Adm |

- Validador: APROBADO CON OBSERVACIONES. Corregido:
  - la barra inferior recortada en el plan del celular;
  - «Cambiar» con 44 px;
  - la dirección sin espacio en computadora;
  - el precio en línea en las tarjetas del celular;
  - se agregaron los estados de error: dirección ocupada con sugerencia, correo ya registrado y términos sin aceptar.
- Los precios Bs 150 / 250 / 350 son de ejemplo.
- En código: montos con `tabular-nums` y medir el contraste de «Disponible».

## Estado V2 (2026-12-11): aprobado por el usuario

| Pantalla | Nodo |
|---|---|
| Primeros pasos (celular) | HSxk6 |
| Cobros en revisión (celular) | he2b0 |
| Primeros pasos (computadora) | WWYV8 |

- Validador: APROBADO CON OBSERVACIONES. Corregido:
  - el progreso de la variante en revisión («2 de 4 pasos listos. Estamos revisando tus cobros.»), con el tramo 3 en ámbar;
  - el paso 3 en revisión con su propio color de espera (#FDF3DC / #8A5A00, ámbar fuera de los tokens, documentado aquí);
  - «Editar» y «Ver mi plan» también en el celular;
  - «Ver mi tienda» en las dos versiones;
  - «Agregar tus productos» con el mismo nombre en V1.

## V3 Activa tus cobros (en validación)

| Pantalla | Nodo |
|---|---|
| Activa tus cobros (celular) | KPj36 |
| Dato por corregir (celular) | o9GJwS |
| Activa tus cobros (computadora) | fSg0O |
| Empresa con NIT (celular) | js6MD |

- Validador: APROBADO CON OBSERVACIONES. Corregido:
  - «Foto del anverso lista»;
  - el borde rojo en el campo con error;
  - la variante «Empresa» con NIT, razón social y titular de la empresa;
  - el texto lateral de la computadora con alto automático.
- Para el código (A3):
  - miniatura de la foto subida con «Cambiar foto» (44 px);
  - la barra «Enviar para revisión» fija abajo mientras el formulario hace scroll.

## Estado V3 y V4 (2026-12-11): aprobados por el usuario

| V4 Pantalla | Nodo |
|---|---|
| Mi plan (celular) | MbQhP |
| Pagar mi plan con QR (celular) | u1H7b |
| QR vencido (celular) | W3acxO |
| Plan pagado (celular) | xQeev |
| Tienda suspendida (celular) | LJqqO |
| Mi plan (computadora) | t7RRY |

- Validador V4: APROBADO CON OBSERVACIONES. Corregido:
  - «Esperando tu pago» bajo el QR;
  - la variante de QR vencido con «Generar otro QR»;
  - la variante de tienda suspendida;
  - el título «Mi plan» en el pago recibido.
- Decisión: en «Mi plan» las descripciones de los planes son la versión corta de las de V1.
- Para el código (A4):
  - al tocar «Cambiar», una confirmación («Cambiar a Completo: Bs 350 al mes desde tu próximo pago», con «Confirmar cambio»);
  - `tabular-nums` en montos y en la cuenta regresiva.

## V5 Consola de la plataforma (en validación)

| Pantalla | Nodo |
|---|---|
| Por verificar | T1q9yn |
| Planes | k5rOIg |
| Altas | J5mG3v |
| Pedir corrección | GwDra |

- Validador V5: APROBADO CON OBSERVACIONES. Corregido:
  - la solicitud elegida en gris con borde, ya no en rojo;
  - el panel «Pedir corrección» con el dato a corregir, el motivo y «Enviar corrección»;
  - en Altas, la tabla cuadra con la bandeja («Mostrando 6 de 12») y sus filas se pueden tocar (52 px);
  - las fotos del CI muestran «Toca para ampliar».
- Para el código:
  - en Planes, el error si el precio está vacío o es 0, y el aviso «Precios guardados. Se cobran desde el próximo pago.»;
  - en Por verificar, el estado vacío «No hay tiendas por verificar».

## V5 aprobado por el usuario (2026-12-11)

## Paso a código A1 (rama feat/self-signup-a1)

- **Migración 80** `self_signup_v1`:
  - `platform_plans` con los 3 planes (Bs 150 / 250 / 350, editables);
  - `platform_signup_settings` (30 días de prueba);
  - `seller_signups`.
- **API pública** (`/api/v1/signup`):
  - `GET plans`;
  - `GET subdomain?value=`: disponibilidad, con sugerencia;
  - `POST /`: guarda el alta y envía el correo; límite de 5 intentos cada 10 minutos por IP;
  - `POST confirm`: crea el negocio, la sucursal CENTRAL, los productos del plan, la dirección, la prueba (facturación: «pagado hasta» = hoy + días de prueba y el precio del plan como precio propio) y el ADMIN con la contraseña que eligió el vendedor; envía un correo con los datos de ingreso.
- **Correo:** Resend por HTTP con `MAIL_RESEND_API_KEY` y `MAIL_FROM`. Sin correo configurado el alta responde «Por ahora no podemos crear tiendas», salvo en local y en las e2e de staging, donde devuelve el enlace.
- **Consola:** en «Precios», la tarjeta «Planes de Crear mi tienda» (`GET/PUT /api/v1/platform/plans`).
- **Tienda:** «Crear mi tienda» lleva a `/vender` (3 pasos y «Revisa tu correo»). `/vender/confirmar?token=` muestra los datos para entrar al panel.
- **Desvíos:**
  - sin «Reenviar» en «Revisa tu correo», queda para una etapa con reenvío;
  - en computadora no está la vista previa «Así se verá tu tienda»;
  - el nombre se pide en dos campos (nombre y apellido);
  - la pantalla de confirmación con los datos de ingreso (Negocio, Sucursal, Usuario) es nueva, porque el ingreso del panel es por código de negocio y de usuario.
- **Pendiente para A2:**
  - el marketplace solo muestra tiendas verificadas;
  - «Primeros pasos» en el panel;
  - ingreso con correo.
- **Validación del código (sección G):** aprobado con observaciones. Corregido:
  - el correo repetido se muestra debajo del campo Correo;
  - el aviso «Para crear tu tienda, acepta los Términos.»;
  - la escala de computadora (precio 32, nombre 20, barra 16/14, etiquetas 14);
  - la sugerencia de dirección con 44 px;
  - el botón «Volver» en computadora;
  - los ajustes de tamaño en la cuenta y en «Revisa tu correo».
- **Pendiente en Pencil:**
  - nombre y apellido en qnJBR y bFnMX;
  - «Reenviar» de sSP9e marcado como pendiente;
  - el nodo de la pantalla «Tu tienda ya está creada».

## A2 en código (2026-12-11)
- Migración `20261227000100_tenant_payments_status_v1`: `tenants.payments_status` NONE|PENDING|CORRECTION|VERIFIED; las tiendas existentes quedan VERIFIED, el alta propia nace NONE.
- Marketplace (`catalog/stores`, `catalog/search`, lives y subastas) muestra solo tiendas VERIFIED.
- `GET /api/v1/ops/first-steps` + `admin-first-steps.tsx` arriba de Administración (solo ADMIN de una tienda de alta propia, se oculta con 4 de 4).
- Desvíos: el saludo «Hola, Lisbeth» se reemplaza por el título «Primeros pasos» (la sesión no trae el nombre); «Ver mi plan» se omite hasta A4; «Activar cobros» lleva a Liquidaciones hasta que A3 traiga su pantalla.

### A2, ajuste de fidelidad (2026-12-14, rama feat/admin-primeros-pasos)
- `admin-first-steps.tsx` y su módulo, comparados con HSxk6, he2b0 y WWYV8:
  - saludo «Hola, <nombre>» con `firstName` de la sesión (cae a «Primeros pasos» si está vacío);
  - «Ver mi tienda» (abre `/tienda/<negocio>/<sucursal>` en otra pestaña);
  - en revisión: progreso «N de 4 pasos listos. Estamos revisando tus cobros.», tramo 3 ámbar (#E0A526), marca con reloj #FDF3DC / #8A5A00 y título «Activa tus cobros: en revisión» con el texto del diseño;
  - aviso de prueba con ícono de regalo; «Listo: logo, color y portada.»;
  - computadora (desde 1280): dos columnas 1-2 | 3-4, padding 16 y gap 16.
  - «Ver mi plan» y «Activar cobros» siguen usando `go("plan")` / `go("payouts")`.
- Desvíos:
  - la barra superior, la barra de pestañas y el menú lateral son el shell de Ops (OpsStrip); «Ver mi tienda» va en la cabecera del panel en todos los anchos (fondo `blanco`), porque en HSxk6/he2b0 está en la barra superior con fondo #F2F3F5 y el shell OpsStrip no tiene esa barra ni ese botón; así no queda duplicado;
  - el progreso dice «para abrir tu tienda» en vez del nombre: `GET /ops/first-steps` no devuelve el nombre del negocio (pendiente de decisión: agregarlo a la API);
  - el paso 2 dice «Listo: tienes N productos a la venta.» en vez de «con foto»: la API cuenta productos disponibles, no con foto (pendiente de decisión);
  - de 1024 a 1279 px los pasos van en una columna (el diseño solo existe a 1440);
  - pasos sin dibujo (personalizar y productos pendientes, cobros en CORRECTION y VERIFIED) conservan los textos de A2; VERIFIED dice «Listo: ya puedes cobrar con QR.» (texto nuevo, pendiente de aprobar).

## A3 en código (2026-12-11, rama feat/self-signup-a3)
- Migración `20261228000100_tenant_payout_verification_v1`: `tenant_payout_documents` (fotos privadas del CI/NIT, solo por la API) y `tenant_payout_verifications` (quién cobra, documento, corrección pedida, revisión). La cuenta sigue en `tenant_bank_accounts`.
- Vendedor: `GET/PUT /ops/payout-verification`, `POST /ops/payout-verification/documents` (foto cruda), `GET .../documents/:id`. Sección «Cobros» de Administración: formulario (NONE/CORRECTION), «Estamos revisando tus datos» (PENDING) y «Tus cobros están activos» (VERIFIED).
- Plataforma: `GET /platform/verifications`, `GET :tenantId`, `GET :tenantId/documents/:id`, `POST :tenantId/approve`, `POST :tenantId/correction`. Página «Por verificar» en la consola (`?ver=verificar`). Aprobar deja la tienda VERIFIED y la cuenta CONFIRMED; pedir corrección la deja CORRECTION y la cuenta REJECTED. Avisa por correo si el correo está configurado.
- El QR solo se genera si la tienda está VERIFIED (503 con mensaje para elegir otro método).
- Desvíos:
  - la pantalla vive dentro de Administración (sin barra superior propia ni «Volver»);
  - en Persona se agrega «Nombre completo, como en tu CI» (precargado del alta) porque las tiendas antiguas no tienen ese dato;
  - la consola usa su barra superior, no el menú lateral del diseño;
  - el contador del menú «Por verificar» queda para después.

### A3, ajuste de fidelidad (2026-12-14, rama feat/admin-activa-cobros)
- `admin-payouts.tsx` y su módulo, comparados con KPj36, o9GJwS, fSg0O y js6MD:
  - aviso de corrección y error de campo con `primario-suave` / `primario` / `primario-texto` e ícono (sin hex propios);
  - campos con fondo `fondo`, 48 px; tarjetas de radio 20; selector con la opción no elegida en `piedra`;
  - fotos con fondo `fondo` e ícono de cámara; lista con `ok-suave` y texto `ok`;
  - aviso «Lo pedimos una sola vez…» blanco con escudo verde; nota del titular con ícono de información;
  - en Empresa, NIT y Razón social apilados;
  - computadora: título y «Paso 3 de 4» en una fila, botón bajo la segunda columna y columna «Por qué lo pedimos» de 320 px.
- Desvíos:
  - la columna «Por qué lo pedimos» aparece desde 1280 px; de 1024 a 1279 (menú lateral del shell) se muestran dos columnas con el aviso superior del celular;
  - «la titular del CI» se escribe «quien figura en el CI», porque no sabemos el género del titular (pendiente de decisión);
  - la foto subida muestra la miniatura y «Cambiar foto» (pedido en «Para el código (A3)») en vez del ícono verde;
  - «Estamos revisando tus datos» pasa de un fondo ámbar sin token a `blanco`;
  - `--ok-suave` del shell vale #E6F2EC y el .pen #E6F4EC; no está en tokens.json (pendiente de decisión).

## A4 en código (2026-12-11, rama feat/self-signup-a4)
- Migración `20261229000100_tenant_plan_payments_v1`: `tenant_subscriptions.plan_code` / `next_plan_code` (relleno desde el alta) y `tenant_plan_payments` (un QR abierto por tienda).
- `GET/PUT /ops/plan`, `POST /ops/plan/payments`, `GET /ops/plan/payments/:id` (la pantalla consulta cada 4 s y el servidor pregunta al proveedor), `POST .../simulate-paid` (solo sandbox con herramientas de pago de prueba).
- Al pagar: se registra el pago (método QR, 1 mes) igual que en la consola, se extiende `paid_until`, se aplica el plan elegido y se reactiva la tienda si la suspensión fue automática. Correo de comprobante si el correo está configurado.
- Cambio de plan: en la prueba gratis se aplica al momento; después de pagar queda para el próximo pago.
- Sección «Mi plan» en Administración y botón «Ver mi plan» en el aviso de prueba.
- Desvíos y pendientes:
  - el estado «Tienda suspendida» (LJqqO) existe en la pantalla pero no se alcanza: una tienda suspendida no puede iniciar sesión. Falta decidir si el administrador de una tienda suspendida por falta de pago puede entrar solo a «Mi plan»;
  - el QR del BCP pide celular: si el usuario no tiene, la pantalla lo pide;
  - desde 2026-12-29, un QR vencido o reemplazado se sigue consultando hasta 2 días (`PlanPaymentRecoveryService`, cada minuto) hasta que el BCP diga que ya no se puede pagar;
  - el pago se confirma por consulta al BCP, no por el callback; la conciliación LQ3 verá estos pagos como diferencias a explicar.

## Tienda suspendida entra solo a «Mi plan» (2026-12-11, decisión del usuario)
- Si la tienda se suspendió automáticamente por falta de pago y tiene plan (alta propia), su ADMIN puede iniciar sesión. La sesión queda marcada `billingOnly` y la API solo le responde `/ops/plan*` y `/staff/auth/me|logout` (403 con «Tu tienda está suspendida por falta de pago…» en lo demás).
- Una suspensión del operador, o una tienda sin plan (cobrada a mano en la consola), sigue bloqueando el inicio de sesión.
- En la web: el login lleva directo a `/admin?section=plan`, que muestra «Tu tienda está suspendida» y solo «Mi plan». Al pagar, la tienda se reactiva (si no debe comisiones) y «Volver a Mi plan» abre Pedidos.

## Paso a código A4: Mi plan contra V4 (2026-12-14, rama feat/admin-mi-plan)
- Se mantiene lo de V6 (yCD7H, PR #130/#131): dos columnas desde 1024 px, tarjeta de activar, `products` de la API. Donde t7RRY y yCD7H difieren («Tus pagos» con el formato «{fecha}: Bs X, plan Y, pagado con QR.», «Tu plan» 14 px en computadora), manda yCD7H.
- Cerrado contra el diseño:
  - LJqqO: banda de tienda suspendida en $primario-texto con textos blancos y chip blanco «Suspendida» en $primario-texto;
  - MbQhP: «Cambiar de plan» 16 px en celular (18 desde 1024); «Tu plan» 13 px y padding 12 en celular; nombre y precio con gap 6;
  - u1H7b / W3acxO: barra con flecha (44 px, «Volver a Mi plan» como nombre accesible), título 17 px y el plan debajo en 12; detalle en $piedra; marco del QR en $fondo con radio 20; reloj junto al tiempo; «Esperando tu pago» en píldora $fondo con punto ámbar; pasos en tarjeta blanca; barra inferior blanca con «Descargar QR» ($fondo, icono) o «Generar otro QR» ($primario, icono); el QR vencido atenúa todo el marco;
  - xQeev: barra con flecha y «Mi plan», icono 72 en $ok-suave con radio 20, detalle 15 en $piedra, «Volver a Mi plan» en la barra inferior.
- Desvíos:
  - el punto de «Esperando tu pago» usa #E0A526, el ámbar ya documentado en `admin-first-steps`, fuera de tokens.json;
  - la barra inferior queda dentro del ancho de la sección (máx. 640 px) y no a todo el ancho de la pantalla, porque la sección vive en el shell de Administración;
  - la flecha de la pantalla pagada dice a dónde lleva: «Volver a Mi plan» en Administración y «Volver a Pedidos» en la tienda suspendida (allí `onPaid` abre /ops). El botón de abajo conserva el texto aprobado «Volver a Mi plan» aunque en la tienda suspendida también abra Pedidos (ya era así). `seller-plan.spec.ts` usa `.last()` porque la flecha y el botón comparten nombre;
- Validador: APROBADO CON OBSERVACIONES en dos pasadas; corregidos los desvíos 1-5, 8 y 9 y el nombre de la flecha de pagado. Sin probar en el navegador.
- Pendientes de decisión del usuario:
  - el grid de dos columnas se activa por el ancho de la ventana (1024); con la barra lateral de Admin la columna derecha puede quedar angosta a 1024. Opción: `@container` o subir el corte a 1200 (sin verificar en el navegador);
  - la descripción de Tienda + Envíos en yCD7H («…con repartidores FastPay. Tu delivery sigue disponible.») sale de `platform_plans`; confirmar que la base tenga ese texto.
