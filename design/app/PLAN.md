# FastPay — plan de diseño de la app de clientes (rediseño v3)

Fuente de reglas: skill `frontend-design`. Validación: agente `design-validator` (`.claude/agents/design-validator.md`).
Diseños: `design/app/fastpay-app.pen`, página "App clientes".

## Brief
- Producto: marketplace boliviano de tiendas locales (comida, ropa, bebés), pago QR del BCP o efectivo al recibir, delivery en moto, ventas en vivo.
- Público: clientes en Android de gama media, a menudo en exteriores.
- Tarea principal: pedir rápido, pagar y seguir el pedido.

## Tokens
| Nombre | Hex | Uso |
|---|---|---|
| primario | #D62828 | Marca, acciones principales, banda del pedido en curso (5.0:1 sobre blanco; el blanco encima también da 5.0:1) |
| primario-suave | #FBEAEA | Fondos de acciones secundarias, pestaña activa y opción elegida |
| primario-texto | #B71F1F | Texto e iconos rojos sobre primario-suave (5.6:1; 6.5:1 sobre blanco) |
| rojo | #D62828 | Igual al primario: etiqueta «En vivo», tiempo urgente, avisos |
| tinta | #141820 | Texto principal y precios (en negrita) |
| piedra | #5B6170 | Texto secundario e iconos (4.8–6.2:1; AAA pediría 7:1, opcional) |
| linea | #E2E4E9 | Divisores y bordes |
| fondo | #F2F3F5 | Fondo de Inicio (gris frío) |
| ok | #0A7A45 | "Abierto" |

Cambio del 2026-12-03, pedido por el usuario: el azul #0234B4 pasó a rojo #D62828, en Pencil y en el código. Los precios dejaron de ser rojos y van en tinta. Las variables `azul`/`azul-suave` se llaman ahora `primario`/`primario-suave`; en el código, `--primario`. El texto claro sobre la banda pasó de #C9D6F7 a #F9D4D4 y después a blanco (#F9D4D4 daba 3.3:1).

Colores que no son tokens y están permitidos: el color de marca de cada tienda (#C8102E para Mr. Pollo), la barra de estado simulada, los fondos oscuros de En vivo y el rojo oscuro de los mensajes de error (#A1121F sobre #FDECEE, 6.5:1) en Mis pedidos, y el borde de los campos del repartidor (#8A909C, 1.5 px, 3.2:1 sobre blanco; `linea` no llega a 3:1).

Decisión del 2026-12-05 (usuario): el texto primario sobre primario-suave daba 4.3:1 (no llegaba a AA). Se agregó el token `primario-texto` #B71F1F solo para texto e iconos rojos sobre ese fondo; el rojo de marca y los botones llenos no cambian. Aplicado en Pencil (25 nodos) y en el código (15 reglas).

Tipografía: Poppins (identidad de la marca), una sola familia. Escala 34 / 28 / 26 / 20 / 18 / 16 / 15 / 14 / 13 / 12; mínimo 12 px. Precios y totales con `font-variant-numeric: tabular-nums`. La barra de estado usa Inter porque simula el sistema operativo; no es parte de la app.

Radios con jerarquía: 20 bandas y hojas, 14 logos y botones grandes, 12 campos y fotos, 8 chips. Sin sombras.

## Estructura
- Contenido alineado a la izquierda, margen lateral de 20 px.
- Listas como filas con divisor, no como tarjetas iguales.
- Datos con icono + texto, no cadenas unidas con " · ".
- Táctil mínimo de 44 × 44 px. Acciones principales abajo, al alcance del pulgar.
- La pantalla de tienda lleva el logo y el color de la tienda junto a su nombre; las acciones siguen en el primario de FastPay.

## Elemento memorable
La banda roja (primario) del pedido en curso en Inicio: número de pedido, estado en 34 px, tiempo estimado y progreso en cuatro pasos. Es lo único llamativo; el resto queda sobrio.

Cambio del usuario (2026-12-19): la banda ya no va en Inicio (`/` y `/tiendas`), ni en la web ni en la app. La portada es pública y no muestra pedidos: confundía y, en una computadora compartida, otra persona podía verlo. El pedido en curso queda en «Pedidos», en la tienda donde se hizo y en su enlace de seguimiento. EV2df todavía la dibuja.

## Revisión del plan frente al brief
- La primera idea fue tarjetas de tienda con sombra y "Delivery · 25–35 min", igual que la app actual. Es el kit genérico de tarjetas y la cadena con puntos medios que la skill prohíbe: se cambió por filas sin sombra y datos con iconos.
- Se descartó un fondo crema cálido (rasgo genérico) por un gris frío que acompaña al color de la marca.
- Se descartó un hero de "estadísticas" en Inicio: lo característico de FastPay es el pedido en camino, así que eso ocupa el lugar principal.
- Los chips de rubro usan relleno tinta para el activo y las pestañas de la tienda usan subrayado primario, para que los dos controles no se confundan.

## Notas de validación
- Lote 1 (Inicio, Tienda, Carrito): aprobado con observaciones, corregidas — pasos de 12 px, chips de 44 px, "Envío desde Bs 10" en ambos lugares, logo de la tienda en la cabecera.
- Lote 2 (Checkout, Pago QR, Pago QR vencido, Seguimiento, En vivo): aprobado con observaciones, corregidas — en Seguimiento el radio 20 queda solo en la banda (repartidor con radio 14, pedido como filas sin caja, ayuda como botón azul-suave); etiqueta «En vivo» con radio 8; «128 mirando» en pastilla oscura de 13 px y campo de chat opaco #2A2F3A; pin de tienda en el mapa con el color y las iniciales de la tienda (#C8102E es el color de Mr. Pollo, no un token de FastPay).
- Lote 3 (Buscar, Mis pedidos, Código de recuperación): aprobado con observaciones, corregidas — cajas del código con borde #8A909C (3.3:1) y la activa en azul 2 px; fila de reenvío de 44 px; el pedido en curso de Mis pedidos usa radio 14 (el radio 20 en azul lleno queda para Inicio y Seguimiento) y un botón visible «Ver seguimiento»; la fila de Mr. Pollo en Buscar muestra lo mismo que Inicio («20–45 min», «Envío desde Bs 10»); el pedido cancelado también tiene «Repetir pedido». Decisiones: «Combo familiar Bs 99» se mantiene porque ya está en el menú de Tienda; el chip «Todo» de Buscar filtra el tipo de resultado y «Todas» de Inicio filtra rubros, por eso difieren; el código de recuperación llegará por WhatsApp (confirmado por el usuario el 2026-12-03; la integración todavía no existe).

## Paso a código
- Parte 1, `/tiendas` (`store-directory.tsx`, Inicio, Buscar, En vivo y Pedidos): sección G aprobada con observaciones, corregidas — dinero con `lib/money.ts` («Bs 43», «Bs 12.50», sin coma decimal); las tiendas cerradas ya no usan opacidad (solo el logo en gris y «Cerrado por ahora»); mensaje vacío cuando un filtro de Buscar no tiene resultados; «Ver tiendas» en Mis pedidos vacío; «Compra en vivo» en las tarjetas; sin título repetido en En vivo. Revisado a 360 y 390 px.
- Desvíos por falta de datos en la API (quedan pendientes en la API, no en el diseño): la banda muestra el total, no el tiempo estimado; los pasos son Confirmado, Preparando, Listo y Entregado; la tarjeta en vivo no tiene foto; sin color de marca de la tienda (iniciales sobre azul); sin selector de dirección; sin «Repetir pedido»; sin «desde» en los precios de Buscar; «Cerrado por ahora» en lugar del horario de apertura; «Retirado en tienda» y «Cancelado, sin cobro» no se distinguen en el pedido guardado; la fila usa la categoría y no la descripción de la tienda; el título es «Tiendas» y no «Tiendas cerca de ti».
- Parte 2, Tienda y Carrito (`product-row.tsx`, `flash-menu-client.tsx`, `order-cart.tsx`): productos en filas; tamaño y arroz en una hoja inferior; guarniciones y bebidas en una cuadrícula de dos columnas, como en R9etNd. Sección G aprobada con observaciones, corregidas: sin « · » en la hoja («Incluido en tu pollo, sin costo adicional», «Tu elección: Cuarto, arroz chaufa»); títulos de grupo sobre las opciones, sin el borde cortado del fieldset; cada arroz es una opción con su propio borde, como los tamaños; «Sin foto» en todas partes; «Envío» en gris en el carrito; precio visible en la tarjeta aunque el producto ya esté en el pedido; guarniciones y bebidas sin el panel con borde. Desvíos: el nombre «Pollo a la Broaster · Cuarto» del carrito viene de la API y lo usa e2e; color fijo #c8102e para el logo «MP» hasta que la API tenga `brandColor`; el carrito siempre compacta la cabecera al desplazar (comportamiento previo, sin cambiar).
- Parte 3, Checkout, Pago QR, QR vencido, Seguimiento y En vivo (`flash-menu-client.tsx`, `checkout-mode-selector.tsx`, `checkout-contact.tsx`, `delivery-quote-summary.tsx`, `qr-payment-panel.tsx`, `qr-countdown.tsx`, `order-confirmation.tsx`, `tracking-page-client.tsx`, `live-client.tsx`, `live-auction.tsx`). La primera validación salió rechazada; todo quedó corregido: textos con acentos dañados (ya venían así en el repositorio; los arreglé en la tienda, en `lib/flash-api.ts` y en una línea de ops); campo del código a todo el ancho; un solo mensaje de error con «Reintentar»; el aviso de envío junto a la dirección; «Completa y verifica tus datos para continuar» sobre el botón desactivado; flecha de «Ver resumen» como ícono; cabecera de En vivo con puntos suspensivos; tarjetas de producto más anchas. Revisado a 360 y 390 px. El pie fijo del Checkout tapa el contenido solo mientras se desplaza, que es lo normal de un pie fijo. Sección G sin verificar por el validador; la comparé yo con capturas de Y8JFN, av21a, yAcV0, JoCwX y AeA89.
- Desvíos de la parte 3 por falta de datos en la API: no hay número de personas mirando el vivo; no hay botón para llamar al repartidor ni «¿Problemas con tu pedido?» (no hay a dónde llevar); no hay fila de dirección guardada (campo y mapa en su lugar); el tiempo de llegada solo aparece cuando el repartidor ya salió; la barra del QR empieza llena al mostrarse, porque la API no envía la validez total. El modo «Ofertar otro monto» y «Ver ofertas» quedan plegados bajo el botón principal de la subasta.
- Pruebas e2e actualizadas a los textos nuevos: `checkout-takeaway.spec.ts` («Confirma tu pedido», «Retiro en tienda», «Celular», «Pagar con QR», diálogo «Paga con QR», «Bs 24»), `live-auctions.spec.ts` («Ofertar Bs 80», «Quedan N segundos») y `live-selling.spec.ts` (título del vivo como texto, «En vivo»). Corridas en local y en staging (v38 a v40): todas pasan; las de consola de plataforma, videos y subdominio dan 429 solo en la corrida completa y pasan solas.
- Parte 4, Mis pedidos y Código de recuperación (hoy en `orders-vault-dialog.tsx`, `orders-history.module.css`, `recovery-login.tsx`; Buscar ya estaba en la parte 1). Sección G aprobada con observaciones, corregidas: el texto claro sobre las bandas rojas pasó de #F9D4D4 (3.3:1) a blanco, en el código y en Pencil (Inicio, Seguimiento y Mis pedidos); la banda «En curso» dice «Ver seguimiento»; la etiqueta dice «Celular» mientras el código no llegue por WhatsApp; se quitó el aviso de sistema bajo la entrada a Mis pedidos. Revisado a 360 y 390 px. El envío por WhatsApp está simulado con `RECOVERY_CODE_BY_WHATSAPP = false` en `recovery-login.tsx`: el cliente escribe el código que creó en su primer pedido y no hay contador de reenvío.
- Desvíos de la parte 4: sin «Repetir pedido» en el código (la API no tiene reordenar; t1cYg lo conserva como objetivo, no implementarlo sin la API); la banda muestra estado y pago, no el tiempo estimado; logo con iniciales; todas las filas son de la misma tienda (el guardado es por tienda).
- Sincronización del 2026-12-05 (diseño igual al código publicado en S39): en `Mis pedidos` (t1cYg) se agregaron «Quitar» junto al botón de cada pedido anterior (el estado pasa a su propia fila), la etiqueta «Versión 1.0.1 (3)» al final (12 px, piedra; en el código solo se ve en la app nativa), el texto de la banda con `$blanco` en vez de #FFFFFF, y logos de 44 px con radio 12 como en el código. Validador: aprobado con observaciones, corregidas. La etiqueta de versión de la app del repartidor («Mi cuenta», bajo «Cerrar sesión») se dibujará con la fase 3.
- En `table-reservation-client.tsx` el dinero usa `formatMoney` y ya no hay « · » (reservas de mesa).
- Pendiente: las vistas no cambian la URL (Atrás sale de /tiendas). El 2026-12-06 se quitaron los « · » que quedaban en pantallas anteriores al v3 (comas, dos puntos o «con arroz blanco»). Solo quedan en nombres de productos guardados en la base, como «Coca-Cola · Personal», que son datos del negocio.

## Fase 3: app del repartidor (plan aprobado por el usuario el 2026-12-05)
- Brief: repartidor en moto, al sol, con el teléfono en el soporte o en una mano, a veces con guantes; mira de reojo entre semáforos. Tarea principal: saber qué hacer ahora con la entrega y hacerlo con un toque.
- Tokens y tipografía: los mismos de la app de clientes (tabla de arriba, Poppins). Diferencias por el uso: acciones principales de 56 px de alto (no 44), texto base de 16 px, contraste alto para exteriores.
- Elemento memorable: la barra de próximo paso, fija abajo al alcance del pulgar, con la única acción que toca («Recogí el pedido», «Llegué», «Cobrar Bs 158», «Entregar») y el paso actual en grande encima. El resto queda sobrio.
- Estructura: dirección y cliente arriba en filas con íconos (sin « · »); el monto a cobrar en efectivo siempre visible y grande; el mapa vive en la pestaña Ruta.
- Página «App repartidor» en `design/app/fastpay-app.pen`. Lotes: D1 Ingreso, Primer ingreso y Entregas (vacía y con una asignada); D2 entrega activa (Recoger, En camino, Llegué), Cobro en efectivo, Código de entrega y Ruta; D3 Nuevo envío asignado (pantalla completa y tarjeta), Avisos y Mi cuenta (versión y ajustes).
- Datos reales: Rolando Soliz (RSV01), Mr. Pollo Sucursal Equipetrol, pedido #71 por Bs 158 en efectivo, placa STG-160A.
- El usuario pidió ajustar después según lo que digan los repartidores al probarlo.
- Validación D1 (2026-12-05): APROBADO CON OBSERVACIONES. Corregido: radio de los segmentos de progreso 3 → 8 y caja del ícono vacío 20 → 14. El borde #8A909C de los campos queda como color permitido (arriba).
- Validación D2 (2026-12-05): APROBADO CON OBSERVACIONES. Decisiones del usuario: se mantienen los pasos actuales de la app (aceptar, recoger, iniciar entrega, llegar, cobrar si es efectivo, entregar con código de 4 dígitos) y la barra de pestañas se oculta al cobrar y al entregar. Aceptar va en «Nuevo envío asignado» (D3). Corregido: se agregó `Listo para salir` (paso «Iniciar entrega»); progreso de 5 pasos con efectivo (con QR son 4, sin «cobrar»); campo «Monto recibido» con el cambio, porque la app exige un monto mayor o igual al total. Copy nuevo para el paso a código: «Recogí el pedido», «Iniciar entrega», «Llegué», «Registrar cobro», «Entregar pedido».
- Nodos D2: `Listo para salir` (KYVJ2), `En camino` (zMuec), `Cobro en efectivo` (xyXI1), `Código de entrega` (nHFYB) y `Ruta` (cQlaX). El mapa de `Ruta` usa #E8ECE4 como maqueta, igual que la barra de estado.
- Validación D3 (2026-12-05): APROBADO CON OBSERVACIONES. Corregido: «Más tarde» en `Nuevo envío asignado` (no hay rechazo en la API); «Ver entrega» en la tarjeta (mismo nombre que en Avisos y en el código); tarjetas de Avisos con radio 20; «Avisos con sonido» pasó a «Notificaciones: Permitidas», que sale del permiso real del teléfono (no existe un ajuste de sonido).
- Pendientes de D3 para el paso a código:
  - Aceptar desde la pantalla completa: hoy el aviso solo abre la entrega; hay que llamar a `accept` desde ahí.
  - «Placa»: `vehiclePlate` existe en la API de staff pero no en la sesión del repartidor; hay que agregarla a la sesión y ocultar la fila si es null.
  - «Tienda» reemplaza a «Empresa: código» y se quita «Sesión activa»; la sesión debe traer el nombre de la sucursal. «Ubicación: Activa» sale del seguimiento real.
  - Texto de los avisos: título «Nuevo envío asignado» sin « · » (el pedido va en la insignia); ruta con puntos en lugar de « → »; monto «Bs 66» sin decimales cuando son cero; meta «Hoy, 13:42. Asignado» sin « · ».
- Nodos D3 (segunda fila, y=1000): `Nuevo envío asignado` (itenH), `Avisos` (Qt6q8), `Mi cuenta` (E6NYpE) y `Entregas con envío nuevo` (w9glkh).
- Paso a código, parte 1 (2026-12-05, rama `feat/driver-redesign-p1`): `Ingreso` y `Primer ingreso`. Validador: APROBADO CON OBSERVACIONES. `apps/driver/app/globals.css` define ahora los tokens de FastPay y `--fp-*` apunta a ellos (el rojo pasa de #e11d2d a #D62828 en toda la app); `--borde-campo` es el #8A909C permitido. Un solo «Ver» muestra las dos contraseñas (Pencil `RbSLy` actualizado). Desvío: «Cerrar sesión» se mantiene en Primer ingreso, porque ya existía. Se quitó el aviso «Acceso validado. Debes crear…», que repetía la nota.
- Paso a código, parte 2 (2026-12-05, rama `feat/driver-redesign-p2`): `Entregas`, `Entregas sin entregas` y los pasos de D2 (`Listo para salir`, `En camino`, `Cobro en efectivo`, `Código de entrega`). Validador: APROBADO CON OBSERVACIONES, todo corregido (vuelve el teléfono del local en encargos, «Pedido #N» en cobro y código, «Faltan Bs 58» en rojo si el monto no alcanza, código centrado). Desvíos aceptados por el validador:
  - el código de entrega es un solo campo grande, no 4 casillas, para que se pueda pegar y el teléfono lo sugiera;
  - el detalle mantiene el encabezado «Pedido #71» con el botón volver, que recibe el foco;
  - «Ver ruta» en lugar de «Abrir mapa», porque abre la pestaña Ruta, que tiene Google Maps;
  - «Sal hacia la dirección de Ana» en lugar de «la casa»;
  - «Cancelar» en el cobro y el código;
  - el aviso «Esperando que cocina marque el pedido listo…» ocupa el lugar del botón mientras el pedido no está listo.
  Se quitaron los mensajes que solo repetían lo que se ve: «Acceso validado correctamente» y el conteo de entregas activas.
- Paso a código, parte 3 (2026-12-05, rama `feat/driver-redesign-p3`): `Nuevo envío asignado`, `Entregas con envío nuevo`, `Avisos`, `Mi cuenta` y `Ruta`, más la API. Validador: APROBADO CON OBSERVACIONES. Corregido:
  - el aviso a pantalla completa pone el foco en «Aceptar entrega», mantiene el foco dentro, Escape equivale a «Más tarde» y al cerrar el foco vuelve al encabezado;
  - la tarjeta de respaldo conserva el número de pedido en el título;
  - «Tienda» muestra solo sucursales activas.
  API: `/driver/me` devuelve `vehiclePlate` y `branches`; el aviso es «Nuevo envío asignado, pedido #62», con la ruta en frases y «Bs 66». Suite e2e completa: 28 pasan y 2 omitidas.
  Quedan como están:
  - si la aceptación falla, el aviso igual se cierra y abre el detalle, donde se ve el error y el botón «Aceptar entrega»;
  - los avisos guardados antes del cambio conservan «→» y «Bs 158.00»;
  - «Notificaciones» y la versión solo se ven en la app instalada.
- Nodos D1: componente `Tab Bar Repartidor` (czjne), `Ingreso` (p23eXJ), `Primer ingreso` (RbSLy), `Entregas` (XTuUb) y `Entregas sin entregas` (S3jZaC).
- Paso a código, revisión de `Primer ingreso` (RbSLy) (2026-12-14, rama `feat/driver-primer-ingreso`). Textos, campos y reglas ya coincidían. Corregido en `apps/driver/app/globals.css`:
  - la nota queda a 28 px del título (antes 16, por un margen negativo);
  - se carga Poppins 500 (`Poppins-Medium.ttf`), que pedían «Repartidor», el valor del campo y las reglas cumplidas, y el navegador dibujaba con 400;
  - el área segura superior ya no se suma dos veces (`.driver-shell` ya la aplica). Afecta también a `Ingreso` (p23eXJ);
  - la marca se alinea al centro, como en el diseño.
  - Desvío: el pie lleva un segundo botón, «Cerrar sesión», que no está en RbSLy. Es la única salida si el repartidor no puede cambiar la contraseña. Igualado al principal en alto (56) y radio (14). Pendiente: agregarlo al diseño (Footer qWn2Z) o decidir otra forma.
  - Pendiente de diseño: el estado de error (mensaje bajo las reglas) no está dibujado.
- Paso a código, revisión de `Ingreso` (p23eXJ) (2026-12-14, rama `feat/driver-ingreso`). Textos y medidas ya coincidían. En la página no hay marcos de error, carga ni recuperar contraseña. Validador: aprobado con observaciones y, tras corregir, APROBADO. Corregido:
  - el botón «Ver» queda a unos 16 px del borde del campo, no a 6 (afecta también a `Primer ingreso`);
  - alto de línea 1.4 en la marca, las etiquetas y la ayuda, como en el diseño;
  - «Iniciar sesión» y «Guardar mi contraseña» llevan `aria-busy` mientras procesan;
  - el mensaje de las dos pantallas de ingreso se anuncia con `role="alert"`, porque ahí solo muestra errores.
  - Desvío: la carga dice «Ingresando…» y «Guardando…», no «Procesando…» como dice la skill; se conserva porque es más claro.
  - Pendiente de diseño: el error se ve con el fondo gris de `.fp-info`. Hay que dibujar un estado de error (¿`$primario-suave` con `$primario-texto`?) y, con él, marcar los campos con `aria-invalid`.
  - Pendiente: no hay «¿Olvidaste tu contraseña?». Hoy la tienda la restablece; la ayuda solo cubre «¿No tienes código?».
- Paso a código, revisión de `Entregas` (XTuUb), `Entregas sin entregas` (S3jZaC) y `Entregas con envío nuevo` (w9glkh) (2026-12-14, rama `feat/driver-mis-entregas`). En el código es la vista `list` («Mis entregas»). Corregido:
  - la tarjeta de envío nuevo sigue w9glkh: campana, «Nuevo envío asignado», «Pedido #N» a la derecha, frases «Recoge en…», «Lleva a…», «Cobra Bs N en efectivo», y «Ver entrega» con borde junto a «Aceptar entrega»;
  - con una sola entrega en curso, la barra «Paso N de M» y el botón del paso quedan sobre las pestañas, como en XTuUb. El botón del paso lleva ícono (también en el detalle);
  - el estado («Listo para recoger») va bajo la sucursal y el destino muestra «Ana, 1,8 km desde la tienda»;
  - medidas: título 26, tarjeta con relleno 20, «Pedido #N» 600 en `$piedra`, textos secundarios 14, pasos de 28 px, botón 19 px;
  - pestaña Entregas con ícono de caja; las pestañas ya no se pintan de gris mientras se actualiza;
  - el consejo del estado vacío lleva su ícono; `.fp-info` usa `$fondo` y `$piedra`.
  - Desvío: la distancia es en línea recta desde la sucursal (la lista no tiene la ruta).
  - Desvío: con una sola entrega en curso, la tarjeta conserva «Ver entrega» (con borde) para llegar a llamar al cliente y a la ruta; XTuUb no lo dibuja. Con varias entregas no hay barra: cada tarjeta tiene «Ver entrega» y la acción está en el detalle. El diseño no cubre varias entregas.
  - Desvío: «Mis entregas» se ve siempre (en Pencil solo está en w9glkh) y queda «Actualizar entregas», que no está en ningún diseño; sirve si no llega la notificación.
  - Nombre de la tienda en el encabezado y en «Recoge el pedido en Mr. Pollo»: resuelto en «datos del repartidor» (abajo).
  - «Asignado hace 2 min»: resuelto en «datos del repartidor» (abajo).
  - Pendiente de diseño: tarjeta de pedido compartido («Incluye N pedidos») y lista con varias entregas en curso. Tampoco está dibujado el caso de una entrega en curso más un envío nuevo: hoy se ven dos botones rojos («Aceptar entrega» y el del paso).
  - Validador: 1.ª pasada con 16 desvíos (los del front corregidos); 2.ª y 3.ª APROBADO CON OBSERVACIONES, corregidas (barra a 73 px sobre las pestañas sin línea doble, «Aceptar entrega» a 16 px y con salto de línea a 360, borde de «Ver entrega» en `$borde-campo`, sin distancia si es menor de 0,1 km o sin coordenadas). Final: APROBADO.
  - Desvío: el borde de «Ver entrega» es `$borde-campo` (#8A909C), no #E2E4E9 como en w9glkh (YD2Tk), para llegar a 3:1 de contraste. Pendiente pasarlo a Pencil.
- Paso a código, revisión del detalle de entrega (2026-12-14, rama `feat/driver-detalle-entrega`). En el código es la vista `detail`. Equivalencias: aceptada = tarjeta de `Entregas` (XTuUb); recogido = `Listo para salir` (KYVJ2); en camino = `En camino` (zMuec). «Llegó» lleva a las pantallas aparte `Cobro en efectivo` (xyXI1) y `Código de entrega` (nHFYB), fuera de esta revisión. «Entregado» no está dibujado: la entrega sale de la lista. Corregido:
  - después de recoger solo se muestra «Entregar en», como en KYVJ2 y zMuec;
  - en «Listo para salir» no aparece «Llamar a Ana» (KYVJ2 solo tiene la acción de mapa); en camino y al llegar están las dos;
  - la barra de pestañas se ve también en el detalle, con «Entregas» como pestaña actual, y la barra del paso queda fija encima;
  - los botones de llamar y ruta parten la línea a 360 px si el nombre es largo.
  - «Recogido hace 1 min» en la cabecera de la tarjeta: resuelto en «datos del repartidor» (abajo).
  - Desvío: «Ana, 1,8 km desde la tienda» en lugar de «Ana, 1,8 km, unos 6 min»; no hay tiempo de viaje en la lista de entregas (sí en la pestaña Ruta).
  - Desvío por decidir: el detalle conserva «Ventana estimada del pedido: X a Y min», que no está en KYVJ2 ni en zMuec. Quitarlo o dibujarlo.
- Paso a código, revisión de `Cobro en efectivo` (xyXI1) (2026-12-14, rama `feat/driver-cobro-efectivo`). En el código es la vista `cash`. No hay más marcos de cobro (error, monto insuficiente, enviando). `Código de entrega` (nHFYB, vista `pod`) es otra pantalla, pero comparte el formulario y el botón. Textos, total, campo y cambio ya coincidían. Corregido:
  - «Registrar cobro» lleva el ícono de billete; «Entregar pedido» (pod) lleva un visto, que falta comprobar contra nHFYB;
  - el botón marca `aria-busy` mientras registra;
  - la tarjeta separa sus bloques 16 px, y la etiqueta y la línea de cambio quedan a 8 px del campo (también en pod);
  - antes de escribir un monto válido, «Escribe cuánto te pagó para ver el cambio.» sale en `$piedra`, no en verde;
  - si hay error, el campo queda marcado (`aria-invalid`) y su descripción incluye el mensaje (también el código en pod).
  - Validador: 1.ª y 2.ª pasada APROBADO CON OBSERVACIONES, corregidas. Queda para la revisión de nHFYB: el ícono de «Entregar pedido» y la separación de la ayuda del código (hoy 16 px).
  - «Llegaste hace 1 min» en la cabecera: resuelto en «datos del repartidor» (abajo).
  - Pendiente de diseño: un marco «Cobro en efectivo, error» (monto que no alcanza, error al registrar). Con él se revisarán los textos «Procesando…», «Ingresa un monto válido que cubra el total a cobrar.» y «No se confirmó la operación. Revisa el mensaje de la entrega.».
- Paso a código, revisión de `Código de entrega` (nHFYB) (2026-12-15, rama `feat/driver-codigo-entrega`). En el código es la vista `pod`. No hay más marcos de código (error, enviando). Corregido:
  - el código se ve en 4 casillas de 68 px (separación 10, borde 1.5 `$borde-campo`, la siguiente con borde 2 `$tinta` al enfocar) sobre un único campo con etiqueta solo para lector de pantalla;
  - «Llamar a Ana» va antes de la ayuda, y la ayuda es la nota con ícono de información sobre `$fondo` (16 px de la tarjeta, como en nHFYB);
  - «Entregar pedido» lleva el ícono de círculo con visto (circle-check), no el visto suelto;
  - arriba a la derecha: «Cobrado Bs N» cuando el pedido se cobró en efectivo; si no, el estado.
  - Validador: APROBADO.
  - Decisión del usuario (2026-12-15): la nota mantiene «No le pidas su código de recuperación.» tras el texto de nHFYB. Pendiente: sumarla a la nota (K9BNu4) en el .pen.
  - Desvío ya existente: el enlace «Cancelar» bajo el botón, igual que en `cash`.
  - Pendiente de diseño: un marco «Código de entrega, error». Hoy, con código inválido, las casillas se marcan en `--fp-warning` y aparece el mensaje. Detalle del .pen: las casillas usan `#8A909C` fijo en lugar de `$borde-campo`.
- Paso a código, revisión de `Mi cuenta` (E6NYpE) y `Mi cuenta con ganancias` (w7JT6L) (2026-12-15, rama `feat/driver-mi-cuenta`). En el código es la vista `account`. Textos, filas y accesos ya coincidían. Corregido:
  - el título «Mi cuenta» va a 26/700, a 12 px de la primera tarjeta (10 con la tarjeta de ganancias), y los bloques se separan 12 (10 con ganancias);
  - «Cerrar sesión» lleva el ícono log-out de 20 y la letra a 16;
  - ajustes: «Notificaciones» y «Ubicación» a 16 en `$tinta` con íconos de 20, y los valores a 15/600;
  - «Mis ganancias» y «Cuenta para depósitos» a peso 400, y la versión a 13 px.
  - Validador: tras corregir las observaciones de varias pasadas, APROBADO.
  - Fuera de esta revisión: `Mis ganancias` (amX0o, GoYFW) y `Cuenta para depósitos` (jqH7F, DJ4dq), que son vistas aparte; también el encabezado común y el margen lateral de 16 px (el diseño usa 20) de todas las vistas.
  - Pendiente: el título 26 solo se aplicó a Mi cuenta. Hay que revisar los títulos de Avisos y Ruta en sus tareas.
  - Nombre del negocio en «Tienda»: resuelto en «datos del repartidor» (abajo).
  - Sin cambios: «Notificaciones» y la versión solo se ven en la app instalada. El aviso de batería nativo está en `native-bridge-installer.tsx` y no se tocó.
- Paso a código, revisión de `Mis ganancias` (amX0o) y `Mis ganancias con efectivo pendiente` (GoYFW) (2026-12-15, rama `feat/driver-mis-ganancias`). En el código es la vista `earnings` (`driver-earnings.tsx`). Textos, montos y lógica LQ4b ya coincidían. Corregido:
  - encabezado: volver de 44 px con flecha, sin borde, radio 14 y fondo `$blanco`, a 8 px del título «Mis ganancias» (26/700), y 12 px hasta la banda;
  - la barra de pestañas se ve en Mis ganancias, con «Cuenta» como pestaña actual;
  - tarjetas con relleno 8/16, título de tarjeta sin relleno propio y filas de 12 px; los divisores solo van en «Hoy», no en «Depósitos anteriores»;
  - «Te depositamos» y «Queda por rendir» a peso 400.
  - Validador: APROBADO CON OBSERVACIONES (fidelidad sin desvíos); se quitó también el `role="status"` de la banda.
  - APROBADO por el usuario (2026-12-15), estados sin marco: la banda sin cuenta o en revisión ahora dice «Por depositar» (antes «Tienes Bs N por depositar», que repetía el importe); el error dice «No pudimos cargar tus ganancias. Revisa tu conexión y vuelve a intentar.» con «Reintentar» (antes mostraba el mensaje del servidor).
  - Pendiente de diseño: marcos de sin cuenta, cuenta en revisión, cargando, error y sin depósitos anteriores (hoy se oculta la tarjeta).
  - Fuera de esta revisión: `Cuenta para depósitos` (jqH7F, DJ4dq).
- Paso a código, revisión de `Cuenta para depósitos` (jqH7F) y `Cuenta para depósitos con corrección` (DJ4dq) (2026-12-15, rama `feat/driver-cuenta-depositos`). En el código es la vista `deposit` (`driver-payout-account.tsx`). Textos, campos y lógica LQ4a (enviar, corrección, reenvío, confirmación) ya coincidían. Corregido:
  - encabezado como en Mis ganancias: volver de 44 px con flecha, sin borde, radio 14 y fondo `$blanco`, y título «Cuenta para depósitos» a 24/700;
  - se quitó el enlace «Volver a Mi cuenta» del pie del formulario (el diseño solo tiene la flecha del encabezado);
  - etiquetas a 6 px del campo (sumaban 12) y el texto de las fotos del carnet a 13/400 (heredaba 14/500 de la etiqueta de campo);
  - en corrección (DJ4dq) el formulario se compacta: separación de 10 px, campos de 46 px y fotos de 56 px;
  - `aria-busy` en el botón de envío.
  - selector de tipo de cuenta con relleno de 2 px: 48 px de alto como en jqH7F, con opciones de 44 px; título de la banda de corrección a peso 600.
  - Desvío: en corrección el selector mide 48 px (el diseño pide 44) para no bajar el área táctil de 44 px.
  - Desvío: la API da un solo motivo de corrección; se muestra en la banda o, si el campo es el número de cuenta, solo bajo el campo para no repetirlo (el diseño muestra dos textos distintos). Validador: APROBADO CON OBSERVACIONES, todo corregido.
  - Pendiente de diseño: la cuenta en revisión y verificada (resumen con «Cambiar cuenta» y «Volver a Mi cuenta»), cargando y error; se mantienen como estaban.
- Paso a código, revisión de `Ruta` (cQlaX) (2026-12-15, rama `feat/driver-ruta`). En el código es la vista `route` (`driver-workspace.tsx`, con el mapa de `driver-tracking-map.tsx`, que no se tocó). Corregido:
  - sin título visible: «Ruta de entrega» queda como h1 `sr-only` solo en esta vista (antes, título compartido de 23 px), porque el encabezado de la app ya lleva nombre, tienda y «GPS activo»;
  - se quitaron la insignia GPS repetida y «Pedido #N» encima del mapa; arriba solo queda «Ampliar mapa»;
  - tarjeta de destino blanca con radio 20 20 0 0, relleno 18/20 y separación de 12, pegada bajo el mapa; dentro, la dirección (18/700), «Pedido #N para X, N km desde la tienda» (15) y «Abrir en Google Maps» primero;
  - píldora «GPS activo» de 36 px con borde `$linea`, como en cQlaX y XTuUb (también cambia en Entregas).
  - Desvío: se mantienen, debajo del botón de Maps, el estado del GPS (ahora con la hora de la última ubicación), «Iniciar GPS» / «Detener GPS», la acción del paso y las leyendas del mapa: son funciones que el .pen no dibuja.
  - Desvío: no se muestra «unos 6 min», porque la API no da el tiempo de viaje. Se mantiene la referencia del destino.
  - Desvío: el mapa tiene las esquinas de arriba redondeadas y margen de 16 px (en el .pen ocupa todo el ancho); se revisa junto con el margen global de 20 px.
  - Validador: RECHAZADO (tarjeta separada del mapa, «Pedido #N» repetido) y, tras corregir, APROBADO.
- Paso a código, revisión de `Avisos` (Qt6q8) (2026-12-15, rama `feat/driver-avisos`). En el código es la vista `notices` (`driver-workspace.tsx`). Textos, datos (GET /driver/notices) y «Ver entrega» (solo con entrega activa) ya coincidían. Corregido:
  - título «Avisos» a 26/700 (`fp-account-heading`, solo en esta vista; antes, título compartido de 23 px);
  - lista con separación 12 y ancho máximo de 680 px; tarjetas con relleno 16 y separación 8; insignia «Pedido #N» 13/600 con radio 8 y relleno 4/10; texto 15/1.4 `$tinta`; fecha y estado 13 `$piedra`;
  - «Ver entrega» de 48 px, radio 14 y 16/600;
  - «Actualizar avisos» de 48 px, radio 14, borde `$linea`, texto `$tinta` y el ícono `refresh-cw` de 18 px.
  - Desvío: el trazo del ícono es de 1,8 (lucide usa 2), como el resto de la app; el margen lateral es de 16 (global).
  - Pendiente de diseño: cargando, error y sin avisos; se mantienen como estaban.
- Paso a código de `Nuevo envío asignado` (itenH) (2026-12-15, rama `feat/driver-nuevo-envio`). En el código es el `alertdialog` a pantalla completa `fp-incoming full` (`driver-workspace.tsx`). Con esta pantalla queda alineada toda la App Repartidor. Corregido:
  - la cabecera de la app (nombre, negocio y píldora GPS) arriba del diálogo, reutilizada desde `driver-session-client.tsx` (prop `header`), con relleno 8/20/12;
  - cuerpo con relleno 4/20/16 y separación 16 (margen de 20 solo en esta pantalla);
  - «Aceptar entrega» con el ícono `check`; las dos acciones en una barra blanca fija abajo con borde superior `$linea` y relleno 14/20;
  - «Cobrar en efectivo» a 500.
  - Sin cambios: foco atrapado y devolución de foco, Escape = «Más tarde», sonido y vibración, apertura desde push y el aviso sin entrega (`fp-incoming-card`, sin diseño).
  - «Hace un momento»: resuelto en «datos del repartidor» (abajo). No se muestra «Listo en 5 min» (sin dato).
  - Desvío: se mantiene «Incluye N pedidos» en entregas compartidas; pendiente de sumar al .pen.
  - Desvío: ícono `bell` en lugar de `bell-ring`, trazo 1,8 (global).
  - Validador: APROBADO.
  - Validador: APROBADO CON OBSERVACIONES (ancho de la lista en escritorio, clase sin uso) y, tras corregir, APROBADO.
- Datos del repartidor (2026-12-15, rama `feat/driver-business-name-times`). La API da el nombre del negocio (`/driver/me`) y las horas de cada paso (`/driver/deliveries/active`); sin migración, las horas de recogida y llegada salen de `delivery_events`.
  - «Mr. Pollo, Sucursal Equipetrol» en el encabezado, «Recoger en», la tarjeta de envío nuevo, la leyenda del mapa y «Tienda». En un pedido de courier se muestra solo el cliente donde se recoge.
  - «Asignado hace N min» (XTuUb), «Recogido hace N min» (KYVJ2, zMuec), «Llegaste hace N min» (xyXI1) y «Hace un momento» (itenH). Se actualizan cada 30 s.
  - En el detalle de una entrega aceptada, el estado («Listo para recoger») pasa debajo de la sucursal, como en XTuUb.
  - Sigue pendiente: tiempo de viaje («unos 6 min») y «Listo en 5 min».
- Decisión tomada (2026-12-15, usuario): se acepta la píldora «GPS activo» de 36 px con borde `$linea` en Ruta (cQlaX) y en Mis entregas (XTuUb).

### Seguimiento, botón de ayuda (2026-12-13)
- «¿Problemas con tu pedido?» (WlBh0 en `Seguimiento`) y «¿Dudas con tu devolución?» (FeB1t / T99xqh, recreadas: las anteriores TFLOU / fuUGe se perdieron al recargar el documento) ya están en código: abren el WhatsApp de la tienda (Administración, Tienda) con un mensaje que nombra el pedido. Si la tienda no cargó su WhatsApp, el botón no aparece. Cierra el desvío de la parte 3 («no hay a dónde llevar») y el de LQ5.
- «Volver al pedido» queda debajo como botón con borde, ahora también en Pencil («Back Button Outline» en las tres pantallas). Sin borde en el botón de ayuda. Validador sección G: APROBADO CON OBSERVACIONES; corregido el foco visible y el aviso para lector de pantalla de que abre WhatsApp.

### Seguimiento, ubicación sin actualizar (2026-12-13)

- Pantalla `Seguimiento, ubicación sin actualizar` (upP4o), copia de `Seguimiento` (JoCwX).
- Regla: se muestra con el pedido «En camino» cuando la última ubicación del repartidor tiene más de 2 min. Los minutos se actualizan en vivo.
- Cambios:
  - marcador del repartidor en `$piedra`;
  - etiqueta «Ubicación de hace N min» arriba a la derecha del mapa (ftBBO, radio 8, solo informativa, sin foco);
  - aviso bajo la tarjeta del repartidor (tXkwj, 13 px `$piedra`): «El teléfono del repartidor no envía su ubicación desde hace N min. Puede estar sin señal; tu pedido sigue en camino.»
- Validador:
  - 1.ª pasada RECHAZADO (aviso sobre «Tu pedido», etiqueta cortada por el mapa). Corregido.
  - 2.ª pasada APROBADO CON OBSERVACIONES. Se bajó el pin de casa para separarlo de la etiqueta. La marca «partially clipped» de Pencil en tXkwj es una falsa alarma, confirmada por captura.
- Paso a código (2026-12-13):
  - Validador sección G: APROBADO CON OBSERVACIONES.
  - Desvío: la etiqueta queda a 16 px de la derecha (el diseño pide 20), simétrica con el botón volver, que ya estaba a 16.
  - Desvío ya existente: en el mapa real el repartidor es el marcador de Google con «R»; cuando la ubicación es vieja pasa a un círculo `$piedra`.
  - Comprobado en el código: el mapa no se rehace al cambiar a gris (se reutiliza `mapRef` y el encuadre se hace una sola vez), solo se redibujan los marcadores.

## Asistente de chat: lote en Pencil (2026-12-21, aprobado por el usuario)
- Decisiones del usuario: botón flotante en cada tienda y en el marketplace; el asistente de la tienda responde sobre sus productos y pedidos, y la ayuda de FastPay responde lo demás; la IA viene incluida en un plan o se vende como extra, con un límite mensual por tienda.
- Reglas del lote: se presenta como «Asistente virtual», sin foto de una persona; avisa que responde una IA que puede equivocarse; nunca paga por el comprador (el pago sigue en el checkout) ni promete devoluciones o regalos por su cuenta (en un reclamo decide la tienda); una persona de la tienda puede tomar la conversación sin que el comprador repita su problema.
- Pantallas (fila y=7700): `Asistente, inicio` FH3jl, `Asistente, te recomienda` mD0DH, `Asistente, agregado al pedido` Edfnr, `Asistente, estado del pedido` jZ6yS, `Asistente, reclamo` U1dq4, `Asistente, con una persona` KKmGJ, `Asistente FastPay` G8GzO (marketplace) y `Tienda, con asistente` G7xTXa (botón redondo de 52 px sobre la lista, a la derecha, encima de «Ver mi pedido»).
- Burbujas: el asistente en blanco, el comprador en `primario` con texto blanco y la persona de la tienda en blanco con un borde izquierdo `ok`. Las sugerencias son chips (radio 8), el campo tiene radio 12 y el botón enviar radio 14.
- Validación: APROBADO CON OBSERVACIONES, todas corregidas: el botón flotante tapaba «Papas fritas Bs 15» (pasó a ser solo un icono, encima de la foto); radios llevados a la escala; «te avisamos por WhatsApp» cambió a «aquí y con una notificación» (WhatsApp todavía no existe); el reclamo usa el pedido #66, ya entregado; «Enviar a Equipetrol» cambió a «Enviar a Casa» (la dirección guardada de Ana). Para el código: precios con `tabular-nums`, y el «escribiendo…» y la entrada de burbujas respetan reduced motion. El visitor marca recortes falsos en el Composer y en la Status Bar copiada; en las capturas no hay nada recortado.

## Lote MAPA: marca arrastrable al elegir la dirección (2026-12-21)

Decisión del usuario: la marca se arrastra (Google Advanced Marker, con Map ID) y el mapa se mueve libremente sin moverla. Tocar el mapa lleva la marca a ese punto, «Usar mi ubicación» la lleva al GPS y, si queda fuera de la vista, aparece «Ver la marca».

- Pantallas (página «App clientes», fila y=-330):
  - `Elegir dirección en el mapa` (WAE5d): marca puesta, pie con «Entregamos cerca de …» y «Seleccionar dirección»;
  - `Elegir dirección en el mapa, moviendo la marca` (Wa8Ng): la marca se levanta, el pie dice «Suelta la marca para ver la dirección» y el botón queda desactivado;
  - `Elegir dirección en el mapa, marca fuera de vista` (W9Vcs): botón «Ver la marca» bajo la ayuda.
- Maqueta del mapa: fondo #E8ECE4, manzanas #DDE2D8 y parque #D3E5CF. La sombra en el suelo de la marca es #14182059 (12 × 6); con la marca levantada, #14182040 (20 × 8).
- En la app se dice «marca»; en Administración, «punto» (ver design/web/PLAN.md).
- Validador: APROBADO CON OBSERVACIONES. Los avisos «clipped» de Pencil en WAE5d son un falso positivo: los límites salen corridos 50 px, pero la captura está bien.
- Paso a código (2026-12-22, rama `feat/map-draggable-marker`):
  - `delivery-address-map.tsx` (comprador) y `_shared/admin-branch-map.tsx` (sucursal) usan el módulo nuevo `lib/draggable-map-marker.ts`, con un Advanced Marker arrastrable.
  - La marca también se mueve con las flechas del teclado (24 px por tecla).
  - El Map ID sale de `NEXT_PUBLIC_FLASH_GOOGLE_MAPS_MAP_ID`; si falta, se usa `DEMO_MAP_ID`, solo para pruebas.
  - La dirección del pie se busca 400 ms después de soltar la marca. Un GPS tardío o pedido con «Usar mi ubicación» nunca pisa un punto movido a mano.
  - Desvío: en Administración, la ayuda de estado va en la barra bajo el mapa, que ya existía, y no en una tarjeta sobre el mapa.
  - Validador (código): APROBADO CON OBSERVACIONES. Se corrigieron el GPS que pisaba la marca, el aviso cuando la marca se mueve mientras se confirma, el doble nombre de la marca y la búsqueda por cada tecla. Quedan por revisar en staging las capturas con la clave de Maps (no hay clave en la copia local).

## Lote 7: app del repartidor, un envío en una sola pantalla (2026-12-29, aprobado por el usuario)

El repartidor ve el mapa, a dónde va, cuánto cobra y un solo botón: el siguiente paso. Antes repartía esa información entre la lista, el detalle y la pestaña «Ruta».

- Barra `Tab Bar Repartidor 2` (IEtbh): Entregas, Ganancias, Avisos y Cuenta. Reemplaza a czjne: «Ruta» desaparece porque el mapa vive en el envío, y «Ganancias» pasa a la barra.
- Pantallas (página «App repartidor»):
  - Entregas: MOaR7 (en turno) y gLJEl (fuera de turno).
  - El envío: tHkGi (nuevo), WJ8cs (la tienda prepara), HoyJI (recoger), m9df9 (salir), U16YSu (en camino) y vhzhs (sin señal).
  - En la puerta: dvnhx (cobro con montos rápidos), af4e9 (falta dinero), Zcgzf (el código no coincide) y aIhrz (entregado).
  - Problema: GSrHU, vEpg4 y PBd0X.
  - Lo demás: JbZV3 y KMg0S (Ganancias), e9BZz (Avisos), kRwl1 (Mi cuenta) y FeMV6 (ingreso incorrecto).
- Validador (diseño): 1.ª pasada RECHAZADO (faltaba llamar en el cobro, el paso 2 y el ancho de 360 px). Corregido. 2.ª pasada APROBADO.

### Paso a código (2026-12-29, rama `feat/driver-redesign-v2`)
- La API agrega `pickupAddress` a `/driver/deliveries/active`: la dirección de la sucursal. En un pedido de courier va `null`, porque se recoge en el cliente.
- Sin señal, el envío sigue a la vista y el botón espera. Un código incorrecto ya no obliga a revisar el estado de la entrega.
- «Problema» (GSrHU, vEpg4, PBd0X), en código desde el 2026-12-29 (`driver-problem.tsx`). El botón aparece solo después de recoger, y «Avisar a la tienda» se activa al elegir un motivo. Las vistas de cobro y de código no lo muestran: se vuelve a la entrega. El lado de Ops está en `design/web/PLAN.md`, T7b.
- Desvío: hasta la tienda se muestra la distancia en línea recta («A 700 m de ti»), sin minutos: la API solo calcula la ruta hacia el comprador.
- Desvío: en el envío nuevo, la distancia sale solo si el teléfono ya tiene ubicación, y la ruta no se dibuja antes de aceptar.
- Desvío: «Ganas por este envío» sale solo con pago fijo por envío. Con porcentaje, la app no conoce el monto y no lo muestra.
- Desvío: con varias entregas se mantiene la lista «Mis entregas», sin pantalla propia en Pencil.
- Desvío: «Trabajando con» y la tarjeta de flotas siguen en Mi cuenta.
- Desvío: sin señal (vhzhs), la ayuda bajo el botón dice «Puedes ver la dirección y llamar. El botón se activa cuando vuelva la señal.»
- Desvío: si no se pueden leer las entregas, sale «No pudimos cargar tus entregas» con «Reintentar», nunca «Esperando envíos». No tiene pantalla en Pencil; usa el patrón de MOaR7.
- Si un paso se guardó pero la lista no se pudo leer, la app lo dice, bloquea el botón y ofrece «Revisar estado». Así nadie registra dos veces un cobro.
- Se quitaron la ventana estimada del pedido y los mensajes de éxito después de cada paso: la pantalla ya cambia al paso siguiente.
- Validador (código): 1.ª pasada RECHAZADO (con mala señal, un paso guardado se veía como fallido y una lista que no cargaba decía «Esperando envíos»). Corregido. 2.ª pasada APROBADO CON OBSERVACIONES; las siete se corrigieron y se probaron en el navegador, sin una tercera pasada. El mapa real se revisó en producción con la S157: pines y ruta bien.
- «Cambiar de negocio» sale solo en el ingreso (2026-12-29). Antes quedaba debajo de todas las pantallas, incluso en el cobro. Con la sesión abierta, se cierra sesión para cambiar.
