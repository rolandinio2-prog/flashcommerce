# FastPay Marketplace: plan de diseño

Archivo: `design/marketplace/fastpay-marketplace.pen`, página «M1 Marketplace». Tokens: los mismos de FastPay (variables del documento, Poppins).

## Lotes
- **M1 Inicio del marketplace**: `Marketplace, inicio (computadora)` s8VQM (1440) y `Marketplace, inicio (celular)` Xt6TO (390). Estado: validado, esperando la aprobación del usuario.
- M2 Búsqueda y rubro, T1 Tienda personalizable, T2 «Personaliza tu tienda», T3 Subasta (comprador): pendientes.

## Estado (2026-12-10)
Todos los lotes fueron aprobados por el usuario: M1, M2, T1, T2 y T3.

| Lote | Computadora | Celular |
|---|---|---|
| M1 Inicio | s8VQM | Xt6TO |
| M2 Rubro y búsqueda | IPtaa | Z95o5L |
| T1 Tienda | jzwZf | k9wBu5 |
| T2 Personaliza tu tienda | vqJXY | pXA1x |
| T3 Subasta (comprador) | v0GVD | zMzv2 |

- T1: el validador lo aprobó con observaciones y ya están corregidas:
  - el mismo nombre para las acciones en las dos versiones;
  - el total del pedido en la barra superior de computadora;
  - el subrayado de la pestaña;
  - la etiqueta «Subasta» en el celular.
- T2: el validador lo rechazó y ya está corregido:
  - el alto de la pantalla de computadora, que cortaba la fila de Facebook;
  - el color de «Conectado»;
  - los nombres «Cambiar logo» y «Cambiar portada»;
  - el selector de 44 px.
- T3: el validador lo aprobó con observaciones y ya están corregidas:
  - la puja mínima siguiente en el celular;
  - la misma frase para la regla del QR en las dos versiones;
  - «Tú, vas ganando» en el historial del celular;
  - la regla puesta encima del botón Pujar;
  - cambié la foto principal de la computadora; todavía hay que confirmar que muestre la chaqueta.
- El color de la tienda (#7B2D8E y su tono suave #F3E8F6) es una excepción documentada: en código saldrá de la configuración de cada tienda.

## Paso a código: M1 + M2 (rama feat/marketplace-m1-m2)
- **API:**
  - `GET /api/v1/live/marketplace`: vivos al aire y subastas en curso (público);
  - `GET /catalog/stores` agrega `coverUrl` y `brandColor` publicados;
  - `GET /catalog/search` acepta `rubro` (con o sin término) y devuelve `categoryName` como subrubro.
- **Tienda:**
  - `/tiendas` muestra el inicio M1 (en el celular sigue la barra inferior de la app);
  - `/tiendas/buscar?rubro=…&q=…` es M2.
- **Desvíos:**
  - el collage de la portada usa las portadas de las tiendas hasta tener fotos reales de Santa Cruz, y se oculta si no hay ninguna;
  - no se muestra el precio anterior tachado (la API no tiene ese dato);
  - en «Cómo comprar» solo queda «En vivo ahora», porque la búsqueda no relaciona productos con subastas;
  - no hay «Ver más productos»: se muestran hasta 60 resultados;
  - el orden por defecto es «Más relevantes», porque la API no tiene ventas por producto;
  - faltan, a la espera de que existan esas páginas:
    - «Ver todos los vivos», «Ver todas las tiendas», «Ingresar» y «Comprando en Santa Cruz»;
    - los enlaces Ayuda, Términos y Privacidad;
  - la marca de s8VQM en Pencil está en tinta; el código la usa en rojo, como el resto de las pantallas.
- **Validación del código (sección G):** aprobado con observaciones. Ya corregido:
  - el pie de página también en M2;
  - el rubro OTROS se muestra como «Servicios», como en el diseño.
  - «Crear mi tienda» lleva a la franja «Vende» hasta que exista el registro de vendedores (`NEXT_PUBLIC_SELLER_SIGNUP_URL`).

## Lote M3 Enlaces pendientes (2026-12-14)
- Decisión del usuario: «Ingresar» de la cabecera pasa a ser «Mis pedidos».
- Pantallas (y=8000; vacíos en y=9300):

| Pantalla | Computadora | Celular |
|---|---|---|
| Todos los vivos (`/tiendas/vivos`) | TBrxg | oIQ5U |
| Todas las tiendas (`/tiendas/todas`) | mcas7 | CzXbP |
| Mis pedidos (`/tiendas/pedidos`) | alsdC | JrvCQ |
| Mis pedidos, sin pedidos | z0oWK | cL6rA |

- «Mis pedidos» junta lo que ya guarda cada tienda en el navegador (`flashcommerce.orderVault:v1:*`); «Ver pedido» abre `/track/{token}`.
- Validación: aprobado con observaciones. Ya corregido:
  - el nombre cortado en la tarjeta del vivo del celular;
  - el estado vacío de «Mis pedidos»;
  - el azul `#1F4E9C` unificado a `#1E4FA0`;
  - la fecha escrita igual («hoy, 10:15»);
  - «En camino» en tono neutro, distinto de «Preparando»;
  - el botón «Ver más tiendas» en el celular.
- Excepciones aceptadas, que vienen de M1: el amarillo `#FFD27A` del texto de puja sobre el degradado y el color `#B5527A` de Belleza Natural, que es el color de la tienda.
- En computadora, «Todos los vivos» usa una grilla de 4 columnas; con pocos vivos queda espacio libre a la derecha.

### Paso a código: M3 (rama feat/marketplace-links)
- Rutas:
  - `/tiendas/vivos`;
  - `/tiendas/todas` (de 12 en 12 con «Ver más tiendas»);
  - `/tiendas/pedidos`, que actualiza el estado de los 20 pedidos más recientes con `getOrderTracking`.
- En el inicio: «Ver todos los vivos» y «Ver todas las tiendas»; la fila de tiendas muestra hasta 8.
- Validación del código (sección G): aprobado con observaciones. Resuelto:
  - el texto dice «navegador» en los dos tamaños; JrvCQ y cL6rA se actualizaron en Pencil.
- Desvíos:
  - ~~«Mis pedidos» también está en la barra superior del celular~~ (reemplazado el 2026-12-14: ver «Ajuste de Todas las tiendas»);
  - el estado viene del pedido, no del envío: «Listo» en lugar de «En camino»;
  - «Subasta activa» en la tarjeta de tienda: la API no lo informa, así que se muestra «Abierto» o «En vivo ahora»;
  - la tarjeta de subasta en el celular incluye «termina en mm:ss»;
  - el pie de página sigue sin Ayuda, Términos y Privacidad hasta el lote de páginas legales;
  - «Todos los vivos» sin vivos muestra un estado vacío que no tiene pantalla en Pencil: «Ahora no hay ningún vivo» con el botón «Ver tiendas».
- Ajuste de «Todas las tiendas» (rama feat/marketplace-todas-tiendas, 2026-12-14), según mcas7 y CzXbP:
  - grilla con espacio de 16, 2 columnas desde 600 px y 4 desde 900 px; interior de la tarjeta de 12 (celular) y 16 (computadora); nombre de 16 px;
  - 56 px entre el filtro y la grilla, y botones del filtro con 16 de relleno en computadora;
  - el error trae el botón «Reintentar»;
  - desvío: sin tiendas muestra «Todavía no hay tiendas abiertas. Vuelve pronto.», que no tiene pantalla en Pencil;
  - ajuste de «Todos los vivos» (rama feat/marketplace-todos-vivos, 2026-12-14), según TBrxg y oIQ5U: en el celular, reels con el título arriba y la tienda debajo, sin espectadores, sin tienda en las subastas y etiquetas sin punto ni martillo (igual que Xt6TO, así que también cambia el inicio); secciones sin subtítulo y separadas 28 px; en computadora, etiqueta de 12 px con punto de 8 px y tienda en peso 500; el error trae «Reintentar». Validador: APROBADO CON OBSERVACIONES; corregido el peso de la puja en celular (400) y el color de «personas mirando» en computadora (#E4E6EB). Pendiente (ya existía): el velo de los reels no coincide con Ct3xK y J7UVq9 (paradas y sombra superior en computadora);
  - barra del celular (decisión del usuario, 2026-12-14): en las páginas con «Volver» (todos los vivos, todas las tiendas, mis pedidos y búsqueda) la barra es solo «Volver» y el buscador, en una fila, como oIQ5U, CzXbP, JrvCQ y Z95o5L. «Mis pedidos» y «Crear mi tienda» quedan solo en computadora y en el inicio. Esto reemplaza el desvío anterior de «Mis pedidos» en la barra del celular.
- Ajuste de «Mis pedidos» (rama feat/marketplace-mis-pedidos, 2026-12-14), según alsdC, JrvCQ, z0oWK y cL6rA:
  - etiquetas de estado como el diseño: «Por confirmar» y «Listo» con fondo gris y texto tinta; «Entregado» con fondo gris y texto verde; logo de radio 12 con inicial de 18 (celular) y 20 (computadora); tienda 16 y detalle 14 en computadora;
  - sin pedidos: ícono de bolsa de 32, relleno 32 y separación 12;
  - desvío: «Preparando» y «Confirmado» usan `--primario-texto` (#B71F1F) en vez de #D62828, porque #D62828 sobre #FBEAEA da 4.3:1 a 13 px; «Confirmado» y «Cancelado» (gris en piedra) no tienen diseño;
  - desvío: si falla la actualización del estado, se mantienen los pedidos guardados y aparece «No pudimos actualizar el estado de tus pedidos. Revisa tu conexión y vuelve a intentarlo.» con «Reintentar» (mismo patrón que Todos los vivos); no tiene pantalla en Pencil;
  - validador: APROBADO CON OBSERVACIONES; corregido el tamaño de la inicial del logo.

### Ajuste del inicio (rama fix/marketplace-home-fidelity, 2026-12-15), según s8VQM y Xt6TO
- Celular: barra en una sola fila desde 360 px; chips «Todo» (actual) y «En vivo»; portada, títulos de sección, tarjetas de tienda y franja «Vende» como Xt6TO.
- Computadora: contenido de 1360 px en 1440, portada de 520 px con fotos de 420 px, títulos y enlaces en tinta. Rubros en 3 columnas y beneficios en 2 por debajo de 1280 px.
- El inicio tiene `<main>` y «Reintentar» si no cargan las tiendas. «Mis pedidos»: el total termina donde termina el botón (JrvCQ).
- Términos y Privacidad aparecen en el pie cuando `LEGAL.draft` sea `false`. «Ayuda» todavía no tiene página.
- Desvíos que siguen:
  - portada sin foto propia (fondo tinta) hasta tener fotos reales; por eso en el celular mide lo que ocupa el texto y no 300 px;
  - marca en rojo sin ícono y barra igual a la de TBrxg en computadora;
  - el velo de los reels es más oscuro que en Pencil, para que el texto se lea sobre fotos claras;
  - hasta 8 tiendas en lugar de 4, sin «Subasta activa»;
  - las tiendas cerradas muestran «Cerrado por ahora» en el inicio del celular (decisión del usuario, 2026-12-16); en Xt6TO lo muestra Mr. Pollo;
  - «Mis pedidos» en la barra del celular (decisión del 2026-12-14), aunque Xt6TO no lo dibuja;
  - textos de la franja «Vende» en blanco y no en #FFE3E3, que sobre el rojo da 4.14:1; ya cambiado en Pencil (2026-12-16);
  - buscador de la portada con radio 14, que es el del token, y no 16.
- Validador: APROBADO CON OBSERVACIONES; corregidos el foco visible y el contraste de la franja, el tamaño de nombres, iniciales e íconos, el pie del celular y el toque de las migas.

## Notas de validación
### M2 (2026-12-10): RECHAZADO, luego corregido
- Pantallas: `Rubro Ropa y moda (computadora)` IPtaa y `Rubro Ropa y moda (celular)` Z95o5L.
- Corregido:
  - precio anterior tachado;
  - fila de filtros activos con «×» en el celular;
  - chips activos de 44 px;
  - «Entrar al vivo» con el mismo nombre en las dos versiones;
  - etiqueta «En vivo» en la franja del celular;
  - botón del vivo en blanco en el celular.
- El verde $ok sobre blanco tiene un contraste de 5.4:1 (pasa).
- M1 fue aprobado por el usuario el 2026-12-10.

### M1 (2026-12-10): APROBADO CON OBSERVACIONES
- **Corregido:**
  - el velo oscuro del hero y de los reels del celular, que estaba invertido y dejaba el texto sin contraste;
  - el botón «Buscar» del encabezado de computadora (Z4NbT), que ahora mide 44 px.
- **Decisiones:**
  - el hero del celular usa una sola foto en vez del collage;
  - las tiendas que no son Boutique Lisbeth llevan «(ejemplo)»;
  - los carruseles del celular se cortan a propósito.
- **Pendiente:**
  - ~~reemplazar las fotos de muestra por fotos reales de Santa Cruz~~ (hecho en M6; sin murales, por falta de una foto con licencia);
  - poner los productos reales de Boutique Lisbeth cuando el usuario recree la tienda;
  - decidir si se deja un solo buscador en la primera pantalla de computadora (ahora hay uno en el encabezado y otro en el hero).
- **Revisión de carga visual (2026-12-10, pedida por el usuario):**
  - espacio entre secciones de 96 px en computadora y 56 px en celular, con 24/16 px entre el título y su contenido;
  - fondos alternados: gris, blanco, gris;
  - en computadora se quitaron el buscador de la barra (queda el de la portada; el de la barra vuelve al bajar, en código) y los chips de rubros;
  - «Crear mi tienda» queda solo en la barra (en rojo suave) y en la franja final; se quitó la tarjeta del carrusel;
  - los rubros pasaron a tarjetas compactas con ícono, sin foto;
  - en computadora quedan 4 reels.
- **Paso a código:** precios y cuentas regresivas con `tabular-nums`.

## Paso a código T1 + T3 (2026-12-11)

- T1 (tienda): portada en celular, botón «Compartir», tarjeta de subasta activa bajo el banner del vivo.
  - Desvío: sin pestañas Inicio/Productos/Subastas/Vivos/Información; el catálogo mantiene sus pestañas de categoría.
  - Desvío: sin promoción de la tienda (necesita los datos de T2).
  - Desvío: en computadora se mantienen las portadas Vitrina/Mostrador/Libreta.
- T3 (subasta): puja actual, «Termina en», puja mínima, tres montos rápidos, regla de pago QR, «Pujar otro monto» e historial con «Tú, vas ganando».
  - Desvío: la subasta vive dentro de la página del vivo, no en una página propia; el ganador recoge en la tienda (sin envío).

## Paso a código T2 (2026-12-11)

- Ya existía en Administración, «Tienda» (P3): color de la marca, logo, portada, Facebook, borrador y «Publicar cambios».
- Nuevo: tarjeta «Promoción» (texto de hasta 80 letras y fecha de fin), que se publica con los demás cambios y se muestra en la tienda (celular) hasta que termina. Migración 79 `tenant_store_promotion_v1`.
  - Desvío: la promoción no lleva texto secundario ni botón «Ver jeans»; solo título y «Termina el 13 dic, 23:59».
  - Desvío: «Vivos en redes» no está en esta pantalla; el enlace del vivo (YouTube o Facebook) se sigue pegando en Operación, En vivo, al iniciar cada vivo.

### T2, ajuste de fidelidad (2026-12-14, rama feat/admin-personaliza-tienda)
- `admin-store-design.tsx` y su módulo, comparados con vqJXY y pXA1x:
  - cabecera «Personaliza tu tienda» con «Cambios sin publicar» / «Tu tienda está al día», «Ver mi tienda» (otra pestaña) y «Publicar cambios» en $primario; en el celular, «Vista previa» (abre la vista previa completa) y barra inferior blanca con «Publicar cambios» de 48 px;
  - tarjetas blancas de radio 20 sin borde (20/14 en computadora, 16/12 en celular), títulos 17/16;
  - «Color de tu marca»: las 5 muestras del diseño, redondas con check, y «Otro», que abre el código del color;
  - «Logo y portada»: logo 96 y portada 96 con radio 14, «Cambiar logo» y «Cambiar portada» con ícono de subir; en el celular, filas con detalle;
  - «Promoción»: campos «Título» y «Termina» con fondo $fondo; en el celular, fila con el título, «Termina el …» y «Editar»;
  - vista previa: portada 200 (110 en celular), logo 72 (48), nombre 22 (17), mensaje de bienvenida como descripción, «Seguir tienda» y franja de la promoción con el color de la tienda; selector Computadora/Celular. Se quitó la grilla de productos (no está en T2). En el celular, vista rápida arriba (portada 110, logo 48, nombre).
  - «Primeros pasos» no se muestra en esta sección (igual que Cobros y Mi plan), para no duplicar «Ver mi tienda».
- Desvíos:
  - vive en el shell de Administración: la cabecera es una tarjeta (padding 12/20, radio 20) y no una barra a todo el ancho con flecha «Volver»;
  - se mantienen, debajo de las tarjetas de T2, «Estilo en la computadora», «Mensaje de bienvenida» y «Horarios y contacto» (ya funcionaban, no tienen diseño en T2); también «Descartar» (en la cabecera; en el celular, en la barra inferior), los «Quitar» de logo y portada, y el aviso de contraste del color;
  - la promoción se guarda con «Guardar promoción» y se borra con «Quitar promoción» (no están en el diseño); «Termina» usa el selector de fecha y hora del navegador, que no se ve como «13 dic, 23:59»;
  - sin logo o portada, los botones dicen «Subir logo» / «Subir portada» (estado sin dibujo); sin portada se ve un bloque $fondo;
  - el motivo que bloquea la publicación (color ilegible, promoción incompleta) se muestra bajo la cabecera; no tiene dibujo;
  - corte del celular en 720 px; dos columnas (480 + vista previa) desde 1100 px; entre 720 y 1099 la vista previa va debajo.
- Validador (sección G): APROBADO CON OBSERVACIONES y luego APROBADO; corregidos la ayuda del color y de la promoción en el celular, el texto repetido bajo la cabecera y «Descartar» en el celular. Sin captura en el navegador.
- e2e: `catalog-setup.spec.ts` espera «Cambios sin publicar» y abre «Otro» antes de escribir el código del color.

### M3, correcciones de la revisión (2026-12-15), rama fix/marketplace-orders-and-lives
- **Mis pedidos:** un solo lector (`saved-orders.ts`) para la página y la pestaña «Pedidos» de la app: mismos nombres de estado, estado actualizado y guardado, y una lista dañada no oculta las demás. En la pestaña, PENDING pasa de «Recibido» a «Por confirmar».
  - Desvío de alsdC, JrvCQ y t1cYg: un pedido que la API ya no tiene dice «No disponible», sin «Ver pedido». Antes mostraba para siempre «Revisa tu conexión».
- **Subastas:** al llegar a cero la tarjeta dice «Subasta terminada en Bs X» y «Entrar al vivo», y la lista se vuelve a pedir (una puja tardía pudo extenderla). También en la tarjeta de la tienda.
- **Todos los vivos:** la API devuelve hasta 100 vivos y 100 subastas (antes 12); el inicio sigue mostrando 12 de cada uno.
- Una tienda sin el producto LIVE ya no sale «En vivo ahora» ni con subastas.
- Validador (2026-12-15): APROBADO CON OBSERVACIONES. Corregido: la lista se relee 1,5 s después del cierre (antes se adelantaba hasta 1 s), columnas alineadas con pedidos no disponibles y tarjeta de la tienda al terminar.

## Lote M4 Vivos y subastas en el inicio (2026-12-21)
Decisión del usuario: en el inicio, «En vivo ahora» y «Subastas» van en dos secciones separadas y siempre visibles, también sin vivos, para que siempre haya un camino a `/tiendas/vivos`. En computadora se agrega la fila de accesos (Todo, En vivo, Subastas y rubros) que antes solo tenía el celular. La franja «Tu tienda, tus colores, tu vivo» queda como está: es para vendedores.

| Pantalla | Computadora | Celular |
|---|---|---|
| Inicio con vivos y subastas | B5FWv | cOZ86 |
| Inicio sin vivos ni subastas | AT5Pf | z3HfcP |

Las pantallas aprobadas s8VQM y Xt6TO quedan como referencia anterior.

### Notas de validación M4 (2026-12-21): APROBADO CON OBSERVACIONES
- Corregido: la subasta del celular dice «Puja actual Bs 2450, termina en 04:12» en peso 600, igual que en computadora.
- Aceptado: el celular muestra una subasta de ejemplo (la fila es la misma con scroll horizontal) y los enlaces cortos «Ver todos» y «Ver todas»; en código su nombre accesible es el largo.
- En código: precios de las subastas con `tabular-nums`.

### Paso a código M4 (2026-12-21, rama design/home-lives-auctions)
- `marketplace-home.tsx`: dos secciones siempre visibles cuando el feed respondió o falló; en computadora cada una muestra 2 tarjetas, en el celular la fila se desliza. Fila de accesos también en computadora, con «Subastas» a `/tiendas/vivos#auctions`.
- Los rubros de la fila salen de las tiendas que existen, así que con pocas tiendas hay menos botones que en B5FWv.
- Validador (sección G): APROBADO CON OBSERVACIONES. Revisado: el espacio de 96 px sobre las secciones es el de eh9VO, el enlace va alineado abajo como en el diseño y la puja ya usa `tabular-nums`.

## Lote M5 Tiendas primero, «Así funciona» y páginas de presentación (2026-12-21)
Decisiones del usuario:
- En el inicio, «Tiendas en FastPay» va arriba y «En vivo ahora» y «Subastas» debajo, siempre.
- Sin vivos ni subastas, cada sección muestra «Así funciona»: video de ejemplo, 3 pasos y «Mira cómo funciona», que lleva a la página para compradores.
- Dos páginas de presentación: una para compradores y otra para tiendas (esta termina en «Crear mi tienda»).
- Todavía no hay videos: el marco del video es un lugar reservado. En código, sin video se muestran solo los pasos.
- Los ejemplos nunca parecen un vivo o una subasta real: sin tarjetas falsas, sin precio ni cuenta regresiva y sin negocios reales (Ley 453).

| Pantalla | Computadora | Celular |
|---|---|---|
| Inicio, tiendas primero | IV4OL | dYrWD |
| Inicio, tiendas primero, sin vivos ni subastas | UhTm5 | NCS3s |
| Cómo comprar en vivo y en subastas | Dxg7F | bsfna |
| Vende en vivo y con subastas | IEZUA | NyVhy |

Los textos se comprobaron en el código: solo paga quien gana la subasta; una puja al final alarga el tiempo; el ganador recoge en la tienda; el enlace del vivo se pega en Operación; al crear la tienda se ven los planes con su precio.

### Notas de validación M5 (2026-12-21): APROBADO CON OBSERVACIONES
- Corregido: la marca del video dice «Video de ejemplo» en 14 px y el título empieza con «Ejemplo:».
- Corregido: sin vivos ni subastas se ocultan «Ver todos» y «Ver todas»; queda «Mira cómo funciona».
- Corregido: en la página para compradores el botón principal es «Ver tiendas» y «Ver vivos» pasa a secundario.
- Corregido: el paso «Empieza tu vivo» usa el mismo ícono de vivo que las demás pantallas.

### Paso a código M5 (2026-12-21, rama design/home-stores-first-how-it-works)
- Inicio: «Tiendas en FastPay» antes de «En vivo ahora» y «Subastas». Sin vivos o sin subastas, la sección muestra «Así funciona» (`how-it-works.tsx`) y oculta su «Ver todos».
- Páginas nuevas: `/tiendas/como-comprar` (Dxg7F, bsfna) y `/vender/en-vivo` (IEZUA, NyVhy), en `marketplace-landing.tsx`.
- Desvío: todavía no hay videos, así que no se muestra el marco del video; la portada de cada página queda solo con el texto.
- Desvío: los íconos salen del juego de íconos del código («Pide» con bolsa, «Puja antes del final» con reloj, «Si ganas» con visto, «Personaliza» con destellos, «Elige un plan» con cuadrícula).
- Desvío: en el celular, la barra de las páginas nuevas es solo «Volver», igual que las demás páginas con «Volver».
- Agregado: en la franja «Tu tienda, tus colores, tu vivo», «Vende en vivo» y «Subastas» llevan a `/vender/en-vivo`.
- Validador (sección G): APROBADO CON OBSERVACIONES. Corregido: foco visible en los enlaces nuevos. Los «Ver todos» mantienen su aria-label porque en el celular el texto largo se oculta.

## Lote M6 Inicio con fotos de Santa Cruz (2026-12-28)
Pedido del usuario: portada con fotos reales de la ciudad y un aspecto más profesional.

| Pantalla | Computadora | Celular |
|---|---|---|
| Inicio con fotos de Santa Cruz (2 tiendas, sin vivos ni subastas) | GfNvP | arsBz |

- Las fotos anteriores de Pencil no eran de Santa Cruz. No se encontró una foto de murales con licencia de uso: en su lugar va Equipetrol.
- Con 3 tiendas o menos: tarjetas horizontales y sin «Ver todas». Sin foto de portada, el panel lleva el ícono del rubro.
- «Explora por rubro» se oculta con menos de 3 rubros (los chips ya los muestran). Secciones a 64 px (40 en celular).

Fotos (`design/marketplace/santa-cruz/`), todas de Parallelepiped09 en Wikimedia Commons, CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/), reducidas y recortadas. El crédito va en el pie de la página y es obligatorio:

| Archivo | Original en Wikimedia Commons |
|---|---|
| casco-viejo.jpg | File:Santa Cruz de la Sierra 3.jpg |
| catedral.jpg | File:Catedral Basílica Menor de San Lorenzo, Santa Cruz de la Sierra recorte.jpg |
| equipetrol.jpg | File:Skyline of the Equipetrol Neighborhood.jpg |
| plaza-24-de-septiembre.jpg | File:Plaza 24 de Septiembre, Santa Cruz de la Sierra.jpg |

### Notas de validación M6 (2026-12-28): APROBADO CON OBSERVACIONES. Aprobado por el usuario el mismo día
- Corregido: «Créditos de las fotos» en el pie, con enlace a cada original y a la licencia; enlaces del pie de 44 px; separación de 24 px en tiendas, vivos y subastas.
- Portada (decisión del usuario, 2026-12-28): «Te lo llevamos a la puerta» se cambió por «Si ganas, coordinas la entrega con la tienda.», porque lo ganado en una subasta se recoge en la tienda.
- Subastas (decisión del usuario, 2026-12-28): los textos dicen «Recoges en la tienda o coordinas la entrega.» en «Así funciona», la regla antes de pujar, el aviso al ganar y el pago recibido. La entrega se arregla con la tienda, fuera de FastPay: el pedido de una subasta sigue siendo de retiro, sin costo de envío.

### Paso a código M6 (rama feat/home-santa-cruz-photos)
- `marketplace-home.tsx`, `marketplace-shared.tsx`, `public/images/santa-cruz` (WebP). El celular carga solo su foto de portada.
- La barra de computadora (marca con ícono, «Comprando en Santa Cruz») queda igual en todas las páginas del marketplace.
- Desvío: «Créditos de las fotos» es un desplegable del pie, no una página aparte.

## Lote M7 Cada tienda en su dirección (2026-12-29), aprobado por el usuario
Pedido del usuario: desde la portada se entra a la dirección propia de la tienda, y los pedidos pertenecen a cada tienda, no al marketplace. Reemplaza la decisión del 2026-12-14 («Ingresar» pasa a ser «Mis pedidos», lote M3).

| Pantalla | Archivo | Computadora | Celular |
|---|---|---|---|
| Inicio sin «Mis pedidos» | `fastpay-marketplace.pen` | b4s4J | wbCXi |
| Tienda con «Volver a FastPay» | `fastpay-web.pen`, página «T4 Tienda y prenda» | Uthhx | G1dtl |

Reglas:
- **Enlaces a la tienda:** tarjetas, búsqueda y productos abren el subdominio de la tienda. Sin subdominio, el enlace actual.
- **Sin «Mis pedidos» en el marketplace:** se quita de la barra en todas las páginas, de la barra del celular (queda Inicio, Buscar, En vivo) y de «Mi cuenta». `/tiendas/pedidos` lleva al inicio. alsdC, JrvCQ, z0oWK y cL6rA quedan retiradas.
- **La tienda conserva «Mis pedidos»** y la recuperación con número y código.
- **«Volver a FastPay»** se muestra en el subdominio y en la ruta actual. No se muestra al pedir con el QR de una mesa ni en el dominio propio de un negocio.
- **Chat de la portada:** responde sobre FastPay; para un pedido, indica buscarlo en la tienda donde se compró.
- **Cada subdominio muestra solo su tienda;** los enlaces a otros negocios o a la lista van a FastPay.
- **La app instalada** conserva la dirección actual, porque los avisos solo funcionan ahí.
- Los QR y enlaces `/tienda/...` ya compartidos siguen funcionando.
- Efecto conocido: el navegador guarda pedidos y carrito por dirección. Los anteriores se ven con el enlace de seguimiento, el enlace antiguo de la tienda o el código de recuperación.

### Notas de validación M7 (2026-12-29): APROBADO CON OBSERVACIONES
- Corregido: «Mis pedidos» quitado de la barra de TBrxg y mcas7; pantallas retiradas marcadas; este plan.
- Decisión del usuario: el pie de la portada dice «Tus pedidos están en la tienda donde compraste.» (vzIb3, ZnvOk).

### Paso a código M7 (rama feat/store-own-address)
- `store-host.ts` (`storeOrigin`, `fastPayOrigin`), `store-address.ts` y `tiendas/layout.tsx`: en la dirección de una tienda, `/tiendas` y las rutas de otra tienda continúan en FastPay.
- `marketplace-shared.tsx` (`storeHref`, `resultHref`): con varias sucursales el enlace lleva `?branch=`; un producto lleva `?producto=`.
- «Volver a FastPay» también reemplaza la flecha en los otros estilos de tienda (Vitrina, Mostrador, Libreta).
- En el celular, «Volver a FastPay» no queda fija: al bajar solo se queda el buscador.
- Pendiente: los vivos y las subastas del marketplace siguen en la dirección de FastPay (`/live/...`), igual que los enlaces y QR de Ops.
- Validador sobre el código: RECHAZADO y corregido. Había 8 px libres entre el buscador fijo y las categorías en el celular; la frase del pie medía 15 px en computadora (ahora 14) y la flecha no era la del diseño. Medido después en 360, 390, 800, 1024 y 1440: sin hueco.
- Sin revisar en pantalla: estilos Mostrador y Libreta, QR de mesa, dominio propio y app instalada.

## Rubros del inicio (2027-01-01)

- Pedido del usuario: los botones de rubro del inicio y «Explora por rubro» abren «Todas las tiendas» con ese rubro elegido (`/tiendas/todas?rubro=ropa`), no los productos del rubro. Con una sola tienda por rubro, la lista de productos parecía la página de esa tienda.
- La dirección guarda el rubro elegido. Un rubro sin tiendas dice «Todavía no hay tiendas de …» (texto nuevo, sin dibujo).
- La lista de productos por rubro (`/tiendas/buscar?rubro=`) sigue y se abre desde «Busca por rubro», en una búsqueda sin resultados.
