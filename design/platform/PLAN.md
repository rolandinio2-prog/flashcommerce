# Plataforma FastPay: consola y personalización de tiendas

Apartado hermano de `design/app/PLAN.md` y `design/web/PLAN.md`. Valen sus tokens, reglas de calidad, validador y flujo por lotes; aquí va solo lo propio de la plataforma.

- Archivo Pencil: `design/platform/fastpay-platform.pen`, con las mismas variables (`$primario`, `$tinta`, `$piedra`, `$linea`, `$fondo`, `$blanco`, `$ok`, `$ok-suave`, `$primario-suave`, `$primario-texto`, `$font` = Poppins).
- Guía oficial de Pencil: `guide/web-app.md`. Base 1440 × 900; se revisa a 1280 y 1024. Las vistas previas de la tienda también se revisan a 390.
- Reemplaza al lote W5 «Consola de plataforma» de `design/web/PLAN.md`.

Estado: **decisiones cerradas** (2026-12-06, el usuario aprobó las propuestas). Lote en curso: P1.

### Decisiones (2026-12-06)
1. Personaliza el dueño desde Administración. El operador de FastPay puede hacer lo mismo desde la consola para dejar lista una tienda nueva; el cambio queda auditado con su nombre.
2. Primera versión: logo, color de marca, foto de portada, estilo (Vitrina, Mostrador o Libreta), mensaje de bienvenida corto, horarios visibles, redes y WhatsApp. Después: tipografía, dominio propio administrado por el dueño, páginas propias. Nunca: pago, seguimiento, textos legales y colores de estado.
3. Color libre con verificación de contraste. Si no se lee sobre blanco, se ofrece la versión más oscura que sí cumple (4.5:1) y no se publica el original.
4. Borrador con vista previa (computadora y celular) y botón «Publicar». Hasta publicar, la tienda no cambia.
5. En la primera versión ninguna opción de personalización depende del plan. Los productos contratados (Comercio, Delivery, Live) siguen siendo lo que cambia entre planes.
6. Sí hay alta guiada para negocios nuevos (lote P4).

## 1. Qué hay hoy (código)

**Consola `/platform`** (operador de FastPay, sesión propia):
- Negocios: lista, alta, detalle, primer administrador, estado (activo o suspendido), subdominio, rubro y productos contratados (Comercio, Delivery, Live).
- Cobro: precios de planes, suscripción por negocio, pagos registrados y anulados, comisiones con ajustes, suspensión automática por falta de pago.
- Dominios propios: alta y verificación.
- Videos: activar o no los videos de producto por negocio.
- Aspecto: columna angosta centrada, fuente del sistema, «FLASHCOMMERCE CLOUD» en mayúsculas, separadores « · ». Parece otro producto (`design/web/diagnostico/platform*.png`).

**Personalización que el dueño ya hace en Administración** (`tenant_branding`, auditado):
- Logo.
- Estilo de la tienda en computadora: Vitrina (por defecto), Mostrador o Libreta. En el celular la tienda es igual en los tres.
- Fotos de productos, categorías visibles y orden.

**Lo que no existe:** color de marca, portada, textos propios (bienvenida, mensaje del local), redes sociales, horarios visibles en la tienda, vista previa y borrador.

## 2. Quién lo usa

**Operador de FastPay.** Da de alta negocios, cobra la suscripción y resuelve problemas. Necesita ver de un vistazo qué negocios deben, cuáles están suspendidos y cuáles no terminaron de configurarse.

**Dueño o administrador del negocio.** Quiere que su tienda se vea como su marca sin saber de diseño, y sin miedo a romperla. Entra pocas veces; cada cambio debe poder verse antes de publicarse.

**Comprador.** No usa estas pantallas, pero es quien ve el resultado: la tienda tiene que seguir siendo legible, rápida y con el pago y el seguimiento de siempre.

## 3. Principio

Las tiendas cambian de identidad, pero no de funcionamiento. El negocio elige su logo, sus fotos, su color y su estilo dentro de límites que FastPay garantiza: contraste legible, botones de pago y seguimiento en su lugar, los mismos textos para pedido, envío y repartidor.

## 4. Decisiones abiertas (para el usuario)

1. **Reparto de responsabilidades.** ¿La personalización la hace solo el dueño desde Administración, o el operador de FastPay también puede editarla desde la consola (por ejemplo, para dejar lista una tienda nueva)?
2. **Qué se puede personalizar en la primera versión.** Propuesta:
   - Sí: logo, color de marca, foto de portada, estilo (Vitrina, Mostrador o Libreta), mensaje de bienvenida corto, horarios visibles, enlaces a redes y WhatsApp.
   - Después: tipografía, dominio propio administrado por el dueño, páginas propias.
   - Nunca: el pago, el seguimiento del pedido, los textos legales y los colores de estado.
3. **Color de marca.** ¿Un color libre con verificación de contraste (si no se lee, FastPay lo oscurece o lo rechaza), o una paleta cerrada de unos 8 colores probados?
4. **Vista previa y publicación.** ¿Los cambios se aplican al guardar (como hoy) o hay un borrador con vista previa (computadora y celular) y un botón «Publicar»?
5. **Planes.** ¿Alguna opción depende del plan contratado (por ejemplo, portada o dominio propio solo en un plan mayor)?
6. **Alta guiada.** ¿Un negocio nuevo pasa por un asistente de pasos (datos, logo, color, primera sucursal, primeros productos) antes de abrir su tienda?

## 5. Lotes propuestos (después de decidir)

- P1: Consola, inicio y lista de negocios con su estado (al día, debe, suspendido, sin terminar).
- P2: Consola, detalle del negocio (productos contratados, suscripción y pagos, comisiones, dominio, videos).
- P3: Personalización de la tienda en Administración, con vista previa.
- P4: Alta guiada de un negocio nuevo (si se aprueba la decisión 6).

Cada lote sigue el flujo de siempre: diseño, validador, aprobación del usuario y recién entonces código.

## 6. Notas de validación

### P1 Consola (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- Página «P1 Consola» en `fastpay-platform.pen`: `Plataforma, negocios` (OfimC), `Plataforma, negocios 1024` (BeDUl), `Plataforma, ingreso` (raG19), `Plataforma, sin negocios` (Vb905), `Plataforma, error de carga` (i9Vnvf).
- Corregido:
  - «Salir» a 44 px;
  - la suspensión es al octavo día después del vencimiento (GRACE dura mientras `daysLeft >= -7`), así que el ejemplo dice «se suspende el 9 de diciembre» y la nota al pie lo explica;
  - «Sin terminar» con borde punteado para distinguirlo de «Vence pronto»;
  - bordes de campo en `$piedra`;
  - versión a 1024 sin Rubro ni Sucursales y con la búsqueda debajo de los filtros;
  - subtítulo del error;
  - en el ingreso, los campos se marcan con `$primario-texto` cuando hay error.
- Reglas para el código:
  - el foco visible es un anillo de 3 px en `$tinta` en botones, campos y filtros (como en Administración);
  - «Sin terminar» cubre al negocio sin suscripción (`subscription: null`) o sin primer administrador.
- Desvío pendiente de API: `list()` no devuelve el monto mensual ni la deuda. P1 necesita el monto (suma de los productos contratados o el monto propio del negocio) y si el negocio tiene administrador.
- Datos de ejemplo: solo «Venta de Pollos Piloto» (POLLO001) es real; los demás negocios y montos ilustran los estados.

### P2 Detalle (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- Página «P2 Detalle»: `Plataforma, negocio` (Z3ykqc) y `Plataforma, registrar pago` (dCM5B), con «Restaurante El Tropero» en gracia.
- Corregido:
  - la fecha del resultado del pago: si el negocio ya venció, la API cuenta el mes desde hoy (pagado hasta el 5 de enero);
  - la actividad en tercera persona con su autor («Rolando Soliz registró un pago»), porque la leen otros operadores;
  - fechas de ejemplo de los pagos coherentes con la regla de la API;
  - comisiones con «No cobrar» junto a «Registrar cobro» y una fila «No se cobra» (WAIVED).
- Reglas para el código:
  - «Más acciones» del negocio: Cambiar monto mensual (monto propio), Marcar exento, Suspender o Reactivar, Crear primer administrador.
  - Si hay monto propio, el dato «Monto mensual» dice «Monto propio» en vez del desglose por producto. Un negocio exento muestra «Exento» en lugar de la banda y los datos de pago.
  - «No cobrar» pide un motivo. Los errores de los campos del panel van debajo de cada campo en `$primario-texto`, como en el ingreso.
  - A 1024 px la columna lateral pasa debajo de la principal. Todos los botones de texto («Anular», «Cambiar», «Revisar», «No cobrar») tienen 44 px de alto.
- Confirmado en la API: las ventas en el local (POS) y los envíos solos no pagan comisión (`COMMISSIONED_ORIGINS`).
- Decisión del usuario (2026-12-29): los apartados del vivo cobrados en efectivo también pagan la comisión mensual, con la tasa «en vivo», desde los pagos de enero de 2027. Los meses anteriores no cambian.

### P3 Tienda (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- Página «P3 Tienda»: `Administración, tienda` (V7FXm) y `Administración, tienda, color que no se lee` (HcaXW). «Tienda» es una sección nueva de Administración, entre «Productos y precios» y «Sucursal»; reemplaza a la tarjeta «Logo y estilo de la tienda» de Catálogo.
- Corregido:
  - pestañas y botones «+» de la vista previa a 44 px;
  - el número de cambios coincide con los chips «Sin publicar»;
  - el aviso de contraste explica el problema (texto blanco encima y fondo blanco) y pide elegir: «Usar #8A6E00» o «Elegir otro color»; no se cambia solo;
  - el logo nunca se tiñe con el color de marca;
  - grises claros sobre `$tinta` con `$linea`;
  - radios de las miniaturas de estilo a 8.
- Reglas para el código:
  - «Publicar cambios» deshabilitado usa `aria-disabled` y su motivo está escrito en la barra («Para publicar, elige un color que se lea bien»).
  - El contraste se calcula contra blanco (texto blanco sobre el color y el color sobre blanco); mínimo 4.5:1. La sugerencia es el mismo tono oscurecido hasta llegar a 4.5:1.
  - La franja de Administración sigue mostrando las iniciales del negocio en `$primario`, como en el código actual (OpsStrip).
  - Borrador: los cambios se guardan como borrador al salir de cada campo; «Descartar» vuelve a lo publicado; «Publicar cambios» aplica todo junto y queda auditado.
- Desvío de API: hoy `tenant_branding` solo guarda logo y estilo. Faltan color, portada, mensaje, horarios visibles, redes y WhatsApp, y el par borrador/publicado.

### P4 Alta (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- Página «P4 Alta»: `Plataforma, nuevo negocio, paso 1` (lZdSz), `paso 2` (o3WxYk), `paso 4` (Jtjyf), `revisar` (tIa0B) y `Plataforma, negocio creado` (oMknk). El paso 3 (Primera sucursal) repite el patrón de campos y no se dibujó; por defecto propone «Sucursal Central», CENTRAL, hora de Bolivia (America/La_Paz), como la API.
- Corregido:
  - la tarjeta de credenciales es la de W4 Equipo (borde de 2 px en `$tinta`, valores 18/700, «Listo, ya la entregué») y es la única salida de la pantalla de éxito;
  - título del éxito «Listo, Heladería Frutal ya está en FastPay»;
  - el error de ejemplo es uno que la API devuelve («Falta el apellido»); el teléfono es opcional;
  - ayuda del código (2 a 30 letras o números, con guion) y del subdominio (minúsculas, números y guion);
  - la nota de la revisión explica el orden real de guardado.
- Reglas para el código:
  - orden de llamadas: `create()` (negocio con su subdominio, sucursal, productos, administrador); después rubro y cobro (mes de prueba = pagado hasta hoy + 1 mes − 1 día; exento = sin suscripción). Si un paso falla, la pantalla de éxito lo dice y enlaza al detalle (P2) para terminarlo;
  - si falla el administrador, el éxito no muestra credenciales y ofrece «Agregar administrador» en el detalle;
  - con «Registrar el primer pago ahora», después de «Listo, ya la entregué» se abre el panel «Registrar pago» de P2 (dCM5B);
  - el negocio nuevo aparece en la lista como «Sin terminar» mientras no tenga productos o administrador.
- La decisión 6 pedía también logo, color y primeros productos: quedan fuera del alta para que sea corta; los hace el dueño en Administración (P3 y Catálogo) y aparecen en «Lo que sigue».

### P5 Servicios (2026-12-10): APROBADO CON OBSERVACIONES, corregido
- Pedido del usuario: una tienda de ropa no debe ver Mesas ni Reservas; los servicios se eligen al crear el negocio.
- Página «P5 Servicios»:
  - `fastpay-platform.pen`:
    - `Plataforma, nuevo negocio, paso 2 con servicios` (AA3lp): bloque «¿Qué ofrece este negocio?», marcado según el rubro.
    - `Plataforma, negocio con servicios` (cgXBO): tarjeta «Servicios» con interruptores.
  - `fastpay-web.pen`:
    - `Ops, pedidos, tienda de ropa` (p1cWiW): franja sin Mesas ni Reservas, sin el filtro «En el local» y con textos de tienda.
    - `Administración, servicios, tienda de ropa` (t4d0ak).
- Servicios: «Retiro en la tienda», «Delivery» (con el producto Delivery), «Envío a otras ciudades», «Comer en el local» y «Reservas». Los dos últimos solo existen para el rubro Comida.
- Corregido: el mismo nombre «Retiro en la tienda» en todo el flujo; la nota de Administración usa los nombres de la plataforma; la etiqueta «Incluido en Delivery».
- Regla para el código: la fila completa de cada servicio es el área táctil (la casilla mide 24 px).

### C4 Asistente (2026-12-21): APROBADO CON OBSERVACIONES, corregido
- Página «C4 Asistente» (IidjL): `Plataforma, asistente` (N1P0L2), uso y costo del asistente de chat por tienda en el mes; `Plataforma, ayuda FastPay` (JBQTq), bandeja del equipo para los compradores que piden una persona en la ayuda del marketplace. Plan del chat en `design/chat/PLAN.md`.
- Corregido: pestaña «Ayuda» también en N1P0L2; el motivo se arma con `handoff_reason` y el pedido, no con un resumen; sin rubro en la tabla; «Promedio del mes» en vez del nombre del modelo escrito a mano; costo por conversación con 2 decimales.
- Reglas para el código: «Pasaron a una persona» por tienda se cuenta en `assistant_conversations` (con `handoff_at`); las horas («hace 4 min», «ayer») salen de `last_message_at`; el punto rojo marca `staff_unread`, igual que en Ops. Los avisos de recorte de Pencil en estas pantallas son falsos: las capturas están completas.

## Paso a código

### P1 + P2 (2026-12-06, rama feat/platform-console-p1p2)

- API: `list()` devuelve `monthlyAmount`, `hasAdmin`, `commissionDue` y `subscription` con `suspendsOn`.
- Validador (código vs OfimC, BeDUl, raG19, Vb905, i9Vnvf, Z3ykqc, dCM5B): APROBADO CON OBSERVACIONES. Corregido: foco atrapado y devuelto en el panel lateral, «Quitar» dominio con confirmación propia en vez de `window.confirm`, texto aprobado de «Registrar pago» en gracia, grupos con `aria-labelledby` y errores ligados con `aria-describedby`.
- Desvío: no hay «Cobros» en la barra; las comisiones viven en el detalle.
- Desvío: «Necesitan atención» suma el caso «Comisiones por cobrar» con «Ver comisiones».
- Desvío: los filtros con 0 negocios se ocultan y existe «Exentos» (negocios sin suscripción).
- Desvío: «Nuevo negocio» es un formulario provisional hasta P4.

### P4 (2026-12-06, rama feat/platform-onboarding-p4)

- `NewBusinessWizard` (platform-onboarding.tsx) reemplaza el formulario provisional. API: si falla el administrador después de crear el negocio, `create()` responde con `initialAdmin: null` y `adminError` en vez de un error, y el éxito ofrece «Agregar administrador».
- «Registrar el primer pago ahora» asigna la suscripción pagada hasta ayer y abre «Registrar pago» en el detalle; si el operador lo cierra sin pagar, el negocio queda «En gracia» y aparece en «Necesitan atención».
- `Field` ahora usa `htmlFor` y liga ayuda y error con `aria-describedby` (antes el nombre accesible incluía la ayuda). Afecta a toda la consola.
- Validador: APROBADO CON OBSERVACIONES. Corregido: texto del éxito cuando algo falla, «Sin terminar» por falta de administrador, rubros en 2 columnas y pasos compactos bajo 600 px, cifras tabulares, «Carnet de identidad (opcional)», el código ya no acepta guion bajo, `.srOnly` completo.
- Desvío: el paso 3 no estaba dibujado; sigue el patrón de campos. El resumen se oculta bajo 1280 px y bajo 1100 px los pasos van en una fila.
- Pendiente fuera de P4: la barra superior de la consola no cabe a 360 px (la consola es de escritorio).

### P3 (2026-12-06, rama feat/store-branding-p3)

- Migración `20261213000100_tenant_store_design_v1.sql`: `tenant_branding` suma color, portada, mensaje, horarios visibles, WhatsApp, Instagram, Facebook, `draft` (jsonb) y `published_at`; auditoría `STORE_PUBLISHED`.
- API `ops/branch-configuration/store-design`: leer, `PATCH draft`, `DELETE draft`, `POST publish`. Un valor igual al publicado sale del borrador. Publicar se rechaza si el color queda bajo 4.5:1 contra blanco; la sugerencia es el mismo tono oscurecido. La tienda pública (`/catalog`) solo lee lo publicado.
- Administración: sección «Tienda» (entre «Productos y precios» y «Sucursal»); «Catálogo» queda solo con categorías. Tienda pública: el color reemplaza al rojo en botones y precios; con portada, Vitrina abre con el negocio y «Ver el menú»; franja con mensaje, horarios y enlaces bajo el encabezado.
- Validador: APROBADO CON OBSERVACIONES. Corregido: nombre del producto debajo del «+» en la vista previa, muestras de color con nombre, «Publicar cambios» se oculta sin cambios y su motivo va ligado con `aria-describedby`, enlaces de contacto juntos en el celular.
- Desvío: «Horarios y contacto» se guarda con «Guardar» en cada fila (no al salir del campo), porque cada fila se abre con «Editar».
- Desvío: el ejemplo del diseño sugiere #8A6E00; el cálculo real da otro tono (por ejemplo #887223 para #FFD84D). La regla se cumple.
- Desvío: el texto del logo dice «PNG o JPG cuadrado. Se reduce antes de subir.» (el límite real es 512 KB tras reducir, no 2 MB).
- Pendiente: que el operador de FastPay edite la tienda desde la consola (decisión 1).

### P5 Servicios (2026-12-10)
- Código: columna `tenants.offered_services` (null = lo habitual del rubro), `PATCH /platform/tenants/:id/services` con auditoría, `/ops/access` devuelve `services`; la tienda pública y Envíos respetan lo ofrecido.
- Staging v91: prueba P5 (tienda de ropa sin Mesas ni Reservas, 400 al pedir Reservas para una tienda) y suite completa 36/36.
- Validador (sección G): APROBADO CON OBSERVACIONES. Corregido: ayuda de Delivery completa, nota del paso 2 con el texto del diseño, ayudas cortas en la tarjeta Servicios, filtro «En el local» oculto en Ops cuando no se ofrece.
- Decisión del usuario (2026-12-10): «Efectivo al recibir» se mantiene para todas las tiendas, también las que no son de Comida, porque algunas venden en el local y cobran en efectivo. Manda sobre la pantalla t4d0ak, que lo ocultaba.

## Subdominio obligatorio (2026-12-29)

- Toda tienda (producto COMMERCE) tiene subdominio, también con dominio propio. Una flota sin tienda puede no tenerlo. Lo exige la base (migración `20261231004200`), la API y la consola.
- Se cambia, no se quita. El anterior queda reservado para esa tienda (`store_retired_subdomains`) y redirige al actual.
- Los enlaces que genera el sistema (comerciales y QR, promociones, mesas, vivos, videos, «Ver mi tienda») usan `storeOrigin()`: dominio propio activo o, si no hay, el subdominio.
- Un dominio propio que deja de abrir la tienda (3 comprobaciones seguidas, una cada 5 minutos) se marca «no responde» y los enlaces usan el subdominio hasta que vuelva a responder. No se desactiva. Si Cloudflare confirma que ya no apunta a FastPay, los enlaces salen de inmediato y la API deja de confiar en él (`lost_since`); si solo no responde, conserva la confianza, porque la falla puede ser nuestra. Para responder bien, la tienda tiene que abrir ahí y Cloudflare confirmar que el dominio apunta a FastPay; si Cloudflare lo dio por perdido o lo borró, la misma comprobación lo vuelve a pedir, y usa el registro que ya exista en Cloudflare en vez de crear otro.
- Los enlaces y QR anteriores (`app.fastpay.com.bo/menu/…`, `/tienda/…`, `/live/…`, `/videos/…` y `/?tenant=…`) llevan a la dirección de la tienda, con su dominio propio si funciona. Solo se mueve quien llega desde fuera: el carrito, los pedidos y el ingreso viven en el navegador por dirección, así que quien ya compra dentro de FastPay se queda (cookie `fastpay_stay`, un día y solo para esa tienda) y la app instalada también. El seguimiento (`/track/…`) no cambia.
- El enlace del comercio («Enlaces y QR» y promociones) lleva la ruta de la tienda (`https://tienda.fastpay.com.bo/menu/CÓDIGO`) para que abra la app instalada; con dominio propio es el dominio solo. Con una sola sucursal abre directo sus productos.
- La app instalada abre los enlaces de los subdominios (`/menu/…`, `/tienda/…`, `/live/…`, `/videos/…`, `/track/…`) y los muestra en `app.fastpay.com.bo`. Necesita una versión nueva de la app y que `fastpay.com.bo/.well-known/…` responda sin redirigir (`pnpm check-links` en `apps/mobile-customer`). La dirección sola de la tienda (`https://tienda.fastpay.com.bo/`) y los dominios propios abren el navegador.
