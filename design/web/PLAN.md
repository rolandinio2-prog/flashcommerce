# Rediseño web de FastPay: Ops/Admin, consola de plataforma y tienda en computadora

Apartado hermano de `design/app/PLAN.md`. Valen sus tokens, reglas de calidad, validador y flujo por lotes; aquí solo va lo propio de la web.

- Archivo Pencil: `design/web/fastpay-web.pen`, con las mismas variables (`$primario`, `$tinta`, `$piedra`, `$linea`, `$fondo`, `$blanco`, `$ok`, `$primario-suave`, `$primario-texto`, `$font` = Poppins).
- Guías oficiales de Pencil: `guide/web-app.md` para Ops/Admin y la consola, y `guide/landing-page.md` para la tienda.
- Tamaños de pantalla: 1440 × 900 como base; se revisa a 1280 y 1024. La tienda también se revisa a 768.
- Capturas del estado actual (2026-12-05, stack local, 1440 px): `design/web/diagnostico/*.png`.

## 1. Inventario (estado actual)

| Pantalla | Ruta | Captura | Lo que se ve |
|---|---|---|---|
| Operaciones (KDS) | `/ops` | `ops.png` | Barra negra. Tarjeta «Enlaces y QR» encima del título. Pestañas Pedidos, Caja, Mesas, Reservas, Envíos y Videos. Tablero de 4 columnas sin límite: la página mide **24 649 px** de alto con 75 pedidos. Montos «BOB 360.00». |
| Seguimiento | `/tracking` | `tracking.png` | Rótulos en mayúsculas («EN REPARTO»), «Pago: PAID» en inglés, fechas «28/9/26, 11:22 a. m.», texto técnico «confirmados con POD». |
| Administración | `/admin` | `admin.png` | Una sola página de **7218 px**: catálogo, fotos de ~60 productos, operación de la sucursal, datos del local, usuarios y simulación de pagos QR, todo seguido. |
| Repartidores | `/admin/drivers` | `admin-drivers.png` | Formulario y lista lado a lado. Código en monoespaciada, enlaces azules fuera de la marca. |
| Operadores | `/admin/operators` (y `/ops/users`, que redirige aquí) | `admin-operators.png` | Mismo esquema que repartidores. |
| Consola de plataforma | `/platform` | `platform-login.png`, `platform.png` | Columna estrecha centrada en 1440 px, fuente del sistema (no Poppins), «FLASHCOMMERCE CLOUD» en mayúsculas, separadores « · ». |
| Tienda (menú) | `/`, `/menu/POLLO001/SUC001` | `store-home.png`, `store-menu.png` | La versión móvil estirada a 1100 px: lista de pollos con foto pequeña, sin portada ni carrito visible al lado. Jugos sin foto. «Jugo de maracuyá · Jarra». |
| Tienda (lista y marca) | `/tiendas`, `/menu/POLLO001` | `store-tiendas.png`, `store-menu-tenant.png` | Directorio y selección de sucursal. |
| En vivo y videos | `/live/...`, `/videos/...` | `store-live.png`, `store-videos.png` | Heredan la versión móvil. |

## 2. Brief: quién lo usa y qué le duele

**Cocina y caja (Ops, rol MANAGER/ADMIN).** Está de pie, frente a una pantalla o una tablet, con las manos ocupadas. Necesita ver en 2 segundos qué pedidos están esperando y cuál es el próximo.
- El tablero crece hacia abajo sin fin. Los pedidos antiguos «Confirmados» (61) tapan los nuevos.
- Cada tarjeta repite cuadros de colores (pago, cliente, origen): mucho texto antes del botón.
- Los montos usan «BOB 360.00» en lugar de «Bs 360».
- La tarjeta «Enlaces y QR» ocupa el primer lugar, aunque se usa una vez.

**Seguimiento (despachador).** Quiere saber qué envío va tarde y dónde está el repartidor.
- No hay mapa ni alerta de atraso; los estados aparecen en inglés («PAID») y las siglas no se explican («POD»).

**Administrador del negocio.** Entra pocas veces para cambiar el catálogo, los horarios, las fotos y el personal.
- Todo está en una sola página larga, sin navegación. Encontrar «Datos de la sucursal» obliga a recorrer 60 productos.
- La herramienta de desarrollo (simulación QR) se ve igual que lo demás.

**Operador de plataforma (FastPay).** Da de alta negocios, precios y suscripciones.
- Usa otra tipografía y otro estilo; parece otro producto. Hay mucho espacio vacío y ningún dato del estado de cada negocio.

**Comprador en la tienda web (computadora).** Llega desde un enlace o un QR, quiere antojarse y pedir rápido.
- La página es la app del celular estirada. No hay portada con la marca y la comida, el carrito no está a la vista y las fotos son pequeñas o faltan.

Tono común a todas las pantallas: español de Bolivia, «Bs 21», las mismas palabras que la app (pedido, envío, repartidor), sin mayúsculas sostenidas ni « · ».

## 3. Direcciones visuales (elige una)

Todas usan Poppins y los tokens actuales; cambian la estructura y el carácter, no la marca.

### A. Mostrador
Ops como una barra de pedidos de cocina. Una franja lateral de `$tinta` con la navegación (Pedidos, Caja, Mesas, Envíos, Catálogo, Equipo). Las columnas tienen alto fijo y su propio desplazamiento, y en cada una manda el número del pedido en grande con su tiempo de espera. Un pedido atrasado se pinta con `$primario-suave`. Admin pasa a secciones con su propio menú. La tienda abre con una portada a todo el ancho con la mejor foto del negocio, y tiene un carrito fijo a la derecha.
- Fuerte: lo más legible a 2 metros y el cambio más grande frente a hoy.
- Riesgo: requiere más trabajo de código en Ops (desplazamiento por columna, cálculo de atraso).

### B. Libreta
Claro y sereno: fondo `$fondo`, contenido en hojas blancas sin sombras, navegación superior delgada. Ops muestra una lista agrupada por estado, con la fila del pedido y su acción a la derecha, en lugar de un tablero. La tienda es una carta de dos columnas: categorías fijas a la izquierda y productos con fotos grandes a la derecha.
- Fuerte: es la más rápida de pasar a código y la más parecida a la app actual.
- Riesgo: es la menos «impactante» de las tres.

### C. Vitrina
La tienda es la protagonista. Tiene una portada oscura de `$tinta` con la foto del producto estrella, precio grande y un solo botón rojo. Los productos están en una cuadrícula de fotos grandes con diferentes tamaños (el destacado ocupa dos espacios) y el carrito se abre como panel lateral. Ops y Admin comparten la estructura de A pero en claro.
- Fuerte: lo más vistoso para los compradores, lo que pediste para las tiendas.
- Riesgo: depende de que cada negocio tenga buenas fotos; los productos sin foto necesitan un diseño propio.

**Recomendación:** C para la tienda y A para Ops/Admin y la consola. Comparten la franja de navegación y las reglas, y cada público recibe lo que necesita: impacto para el comprador y lectura rápida para la cocina.

### Decisión del usuario (2026-12-05)
- La dirección principal es **C. Vitrina**: tienda con portada oscura y cuadrícula de fotos; Ops, Admin y consola con el tablero y la franja lateral en claro.
- **Plus de configuración:** cada negocio elige en Administración el estilo de su tienda en computadora:
  - Vitrina (C), que es la predeterminada;
  - Mostrador (A): foto a todo el ancho con el pedido siempre a la derecha;
  - Libreta (B): carta en tarjetas con las categorías a la izquierda.
- Reglas del plus:
  - Los tres estilos usan los mismos datos, tokens y textos; solo cambia la composición.
  - El celular no cambia.
- Bocetos en `fastpay-web.pen`, página «Direcciones»: `A Mostrador, tienda`, `B Libreta, tienda`, `C Vitrina, tienda`, `A Mostrador, Ops`, `B Libreta, Ops` y `C Vitrina, Ops`.
- Lo que necesita en código:
  - un campo nuevo por negocio, `storeLayout`, con los valores `VITRINA`, `MOSTRADOR` y `LIBRETA` y `VITRINA` como predeterminado;
  - que la API lo entregue en el menú público;
  - un selector con vista previa en Administración.

## 4. Lotes
- W1: tienda en computadora, estilo Vitrina (portada, menú, producto, carrito, producto sin foto).
- W1b: los estilos Mostrador y Libreta sobre las mismas piezas de W1.
- W4 incluye «Estilo de la tienda» en Administración, con las tres opciones y su vista previa.
- W2: Ops (tablero de pedidos y detalle), Caja y Envíos.
- W3: Seguimiento con mapa y atrasos.
- W4: Administración por secciones (catálogo, sucursal, equipo).
- W5: Consola de plataforma. Pasó a su propio apartado: `design/platform/PLAN.md`.

Cada lote sigue el mismo ciclo: dibujar, validar con el validador, aprobación del usuario y paso a código.

## 5. Notas de validación

### W1 Vitrina (2026-12-05), primera pasada: RECHAZADO
Corregido:
- Las categorías miden 44 px de alto y tienen radio 12.
- Las fichas sin foto dicen «Jugo de maracuyá», «Jugo de piña» y «Limonada».
- El botón del carrito dice «Tu pedido, Bs 79».
- Cada línea del panel tiene −/+ de 44 px; la primera usa un ícono de papelera cuando la cantidad es 1.
- El diálogo del producto se acortó a 500 px.

Excepciones de color permitidas solo sobre la portada `$tinta`:
- `#C9CCD3`, texto secundario;
- `#7BD8A6`, «Recibiendo pedidos».

Los dos colores tienen contraste de 4,5:1 o más y no son tokens de la marca.

«desde Bs 21» en Broaster y Parrilla coincide con el menú actual.

Segunda pasada: **APROBADO CON OBSERVACIONES**, sin fallos nuevos.

Pantallas de W1 en la página «W1 Tienda Vitrina» (X89Vp2): `Vitrina, inicio` hwGfK, `Vitrina, producto` nM39E (diálogo BxrRW) y `Vitrina, tu pedido` hrhch (panel a0Otp).

Queda para el código:
- el foco visible;
- las cifras con `tabular-nums`;
- la revisión a 1280, 1024 y 768;
- que la pantalla de pago mantenga QR y «Efectivo al recibir».

### W1b Estilos tienda (2026-12-05): RECHAZADO, luego corregido
- Pantallas en la página «W1b Estilos tienda» (FcWgn): `Mostrador, inicio` JnXqw (pedido fijo Vfx81) y `Libreta, inicio` XRgqy.
- Corregido:
  - En Libreta, el precio y «Agregar» se tapaban. Ahora el precio va en su línea y debajo «Agregar» a todo el ancho, con 44 px de alto. Lo comprobé en la captura de Pollos y Bebidas.
  - El subtítulo del pedido en Mostrador dice «Revisa tu pedido antes de pagar.», igual que Libreta.
- Decisiones:
  - Los botones del pie son blancos con borde en Mostrador (fondo blanco) y grises sin borde en Libreta (fondo `$fondo`), para contrastar con el fondo de cada estilo.
  - Una tarjeta sola en su fila es aceptable.
  - El diálogo del producto es el de W1 en los tres estilos.

### W2 Ops (2026-12-06): RECHAZADO, corregido, APROBADO CON OBSERVACIONES
- Página «W2 Ops» (ANaSH):
  - componente `Ops Franja` ZPR7f;
  - `Ops, pedidos` Hdevd;
  - `Ops, pedido abierto` mmwm7 (panel DaPaB);
  - `Ops, caja` T8GitK;
  - `Ops, envíos` S189u.
- Corregido:
  - #70 ahora tiene «Entregar al repartidor» (p99NKp).
  - Caja tiene el campo «Referencia del terminal» (ueOu4) y el botón dice «Revisar cobro de Bs 123»; la confirmación del efectivo viene después, como hoy.
  - Subtítulo de «En preparación».
  - Contador de Pedidos en 10.
  - El #74 se ve igual en el tablero y en el panel.
  - Filtros y secciones a 44 px.
  - En Caja, el seleccionado se marca con borde `$tinta`; el rojo queda solo para el atraso.
  - En el resumen de Envíos, «En camino» pasó a «Con repartidor».
- Pendiente:
  - La columna «Cobro» de Envíos mezcla montos y estados.
  - Al pasar a código: foco visible y números tabulares.
- Decide el usuario:
  - si se queda «Cancelar pedido»;
  - si «Conductores» pasa a «Repartidores»;
  - si #E6F2EC se registra como `ok-suave`;
  - si el panel necesita una acción para aprobar el QR.

## 6. Paso a código

### W1 + W1b (2026-12-06)

**Datos**
- `tenant_branding.store_layout` admite `VITRINA` (predeterminado), `MOSTRADOR` y `LIBRETA`. Migración: `20261212000100_tenant_store_layout_v1.sql`.
- El cambio queda en la auditoría como `STORE_LAYOUT_SET`.
- La API entrega el estilo como `tenant.storeLayout` en el menú público. Administración lo cambia con `PATCH ops/branch-configuration/branding/store-layout`, que pide el permiso `configuration.write`.

**Tienda**
- Componentes nuevos en `store-desktop.tsx`:
  - `StoreCover`: la portada de Vitrina y la de Mostrador.
  - `DesktopOrder`: el pedido a la vista en Mostrador y Libreta.
- Los estilos están en `store-page.module.css` y `order-design.module.css`, solo a partir de 1024 px. El celular no cambia.
- Libreta pone 2 tarjetas por fila entre 1024 y 1279 px.

**Administración**
- «Estilo de la tienda» en «Catálogo de la tienda», debajo del logo.

**Pruebas**
- `catalog-setup.spec.ts` comprueba:
  - que el estilo predeterminado sea Vitrina;
  - que un valor inválido dé 400;
  - que el cambio llegue al menú público.

**Validación**
- El validador lo rechazó la primera vez. Corregido:
  - Libreta a 1024 px;
  - el logo en la portada de Mostrador;
  - en Mostrador, la portada se muestra aunque no haya producto con foto (queda en `$tinta`);
  - en Mostrador, el mismo margen izquierdo de 56 px;
  - más fondo oscuro detrás del texto de las tarjetas de Vitrina;
  - la fila del pedido en `1 / -1`.

**Desvíos aceptados por el validador**
- La cabecera actual se mantiene en los tres estilos, por los avisos de mesa y de pedido anticipado. En Mostrador, el logo y el nombre pasan a la portada.
- `#C9CCD3` y `#7BD8A6` también se usan en la cabecera oscura de Vitrina, que tiene el mismo fondo `$tinta`.
- Vitrina conserva la barra inferior y el carrito lateral que ya existían.
- El detalle del producto es la hoja que ya existía, centrada a 560 px, sin la columna de foto grande.
- En Mostrador:
  - las guarniciones y las bebidas siguen como fichas;
  - el precio va bajo la descripción.
- Libreta usa el «+» redondo en lugar de «Agregar» a todo el ancho.
- El producto estrella es el primer plato principal disponible con foto.
- En el pedido lateral, «−» con cantidad 1 quita la línea; no hay ícono de papelera.

### W2 Ops, primera parte (2026-12-06)
- Hecho en código:
  - La barra lateral clara (`ops-w2.module.css`). A partir de 1024 px es una columna fija; en pantallas chicas es una fila que se desplaza. Muestra Pedidos con su contador, las pestañas según los permisos, Seguimiento, Administración, «Enlaces y QR» (antes era un panel arriba; ahora es una pestaña) y el usuario con «Cerrar sesión».
  - El tablero «Pedidos de hoy»:
    - filtros Todos, Envío, Para llevar y En el local;
    - búsqueda por número o cliente;
    - cuatro columnas con subtítulo y contador;
    - «Ver N más» a partir de 6 tarjetas por columna.
  - En cada tarjeta, el tiempo de espera. A partir de 15 minutos sin estar listo, el pedido se marca como atrasado con borde `$primario`.
  - Dinero en «Bs N» con `tabular-nums` y foco visible.
  - En el diálogo de cobro, el campo se llama «Referencia del terminal». El flujo «Revisar cobro» y «Confirmar efectivo» se mantiene.
  - Se cargan los archivos de Poppins locales.
- Desvíos (pendientes para una segunda parte):
  - No hay panel lateral del pedido; la tarjeta sigue mostrando todo el detalle.
  - Caja y Envíos mantienen su diseño interno actual.
  - El contador de Envíos no se muestra porque no hay ese dato en Ops.
  - «Cancelar pedido» no se agrega porque no hay API.
  - «Conductores» sigue con su nombre actual.
- Validación del código (primera pasada): RECHAZADO. Lo que se corrigió:
  - El filtro «Para llevar» ahora usa TAKEAWAY.
  - Se quitaron los « · » y `font-mono`.
  - Se arregló la clase `font-boldst`.
  - Copy igual al diseño: «Envío», «En el local», «Marcar listo» y los textos de ayuda de las columnas.
  - La franja tiene íconos y mide 240 px; «Enlaces y QR» está al pie.
  - Los filtros van en un contenedor blanco; el buscador mide 260 px y tiene lupa.
  - La espera tiene reloj y se muestra en 14/600.
  - Los botones del diálogo miden 44 px y el total y el cambio usan `tabular-nums`.
  - A 390 px, la franja tiene un degradado que indica que se puede desplazar.
- Desvío: la marca muestra los códigos del negocio y de la sucursal, porque Ops no recibe sus nombres.
- Validación del código (segunda pasada): APROBADO CON OBSERVACIONES.
  - Corregido después: «Para llevar» ahora incluye también «Recoger programado» (PICKUP), y dos mensajes que decían «Delivery» ahora dicen «envío».
  - Pendiente para el panel del pedido: a 1440 px, el texto de las tarjetas se parte en dos líneas.

### W2 Ops, segunda parte (2026-12-06)
- Hecho en código:
  - **Panel del pedido.** La tarjeta muestra hasta 3 productos y «Y N productos más». El número del pedido abre un panel lateral con todo el detalle y todas las acciones. Se cierra con la X, con Escape o tocando fuera; mientras está abierto retiene el foco y al cerrarse lo devuelve al número que lo abrió.
  - **Caja.** Título propio, lista «Por cobrar» y el detalle del pedido con el botón «Revisar cobro de Bs N».
  - **Envíos.** Título, botón «Nuevo envío» y barra de secciones. Montos en «Bs N» y encabezados de tabla sin mayúsculas.
  - Se quitaron los « · » de Caja y Envíos.
- Validación: APROBADO CON OBSERVACIONES. Corregido después:
  - «Y N productos más» mide 44 px;
  - el panel retiene el foco y lo devuelve al cerrar;
  - el texto de los botones de Caja y de Envíos;
  - el subtítulo de Envíos;
  - en la tarjeta, «Pedido a las HH:MM».
- Desvíos aceptados:
  - El panel usa el contenido de la tarjeta, no la estructura de DaPaB. No hay datos de historial ni de dirección en Ops.
  - «Nueva venta» sigue en su tarjeta actual.
  - El efectivo se cobra en el diálogo existente.
  - Envíos no tiene el resumen de arriba porque no hay endpoint para eso.
  - Los nombres de producto con « · » vienen del catálogo.

### W3 Seguimiento (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- Página «W3 Seguimiento» (LHjqV):
  - `Seguimiento, en reparto` Z2KrLv, con la lista vGkCA, el mapa J9v1T6 y el detalle YAVbn;
  - `Seguimiento, entregados` t9YMUy;
  - los estados vacío, sin señal GPS y sin coordenadas en dGviB.
- Corregido:
  - botón «Actualizar» con la hora de la última actualización;
  - distancia cotizada, total Bs 140, forma de pago y teléfonos en el detalle;
  - en la leyenda, la tienda se marca con un cuadrado y «A tiempo» en `$ok`;
  - estados vacío y de error.
- Para el código hace falta ampliar la API de seguimiento:
  - coordenadas de la tienda, del último GPS y del destino;
  - teléfono del repartidor.
- Regla de atraso: un envío va tarde cuando han pasado más de `eta.maxMinutes` desde que se recogió (`pickedUpAt`), o desde la asignación si todavía no se recogió.
- El tiempo de entrega se cuenta desde `createdAt` hasta `deliveredAt`.

### W3 Seguimiento, paso a código (2026-12-06): RECHAZADO, corregido
- API: `GET /staff/tracking/deliveries` agrega `origin` (punto de salida de la sucursal), `destination.point`, `latestGps.point` y `driver.phone`, y lista también los envíos ASSIGNED y ACCEPTED. Prueba e2e: `staff-tracking.spec.ts`. Se agregó `/tracking` a las pruebas de humo.
- La franja lateral ahora es el componente compartido `ops-strip.tsx`. Ops abre directo una sección con `/ops?tab=`.
- Lo que rechazó el validador y quedó corregido:
  - «Ver seguimiento» es el botón principal (tinta) y «Llamar al repartidor» el secundario.
  - Tarjeta de la lista: número en 18/700, el cliente y luego una línea con la llegada, el repartidor y la antigüedad del GPS.
  - Columnas de entregados: Pedido, Cliente, Repartidor, Dirección, Entregado, Tiempo, Prueba. Se marca «N min, tarde» y se agregó «Ver los N envíos restantes».
  - Los pasos van en horizontal debajo del detalle, con «En destino» y «Pendiente».
  - Cabecera «Pedido #N, cliente» con un resumen en texto.
  - La hora en formato de 24 h.
  - Textos de los estados vacío y de error, y el subtítulo, iguales al diseño.
- Desvíos:
  - La franja de Seguimiento no muestra el contador de Pedidos. Para eso habría que traer también la lista de pedidos.
  - A 390 px la franja de arriba se desplaza en horizontal, igual que en Ops.
  - Un envío que va tarde también se marca en el chip de la lista («Va tarde»), además de en la línea de llegada.

### W4 Administración (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- Página «W4 Administración» (Swh83). La Administración pasa de una página larga a 4 secciones: Catálogo, Productos y precios, Sucursal y Equipo. Usa la franja de Ops con «Administración» marcada.
  - `Administración, catálogo` tFzhA: logo, «Estilo de la tienda» (Vitrina, Mostrador, Libreta, con vista previa y «En uso») y categorías con mostrar u ocultar. El menú «…» de cada categoría (y91cKk) tiene Renombrar, Subir y Bajar.
  - `Administración, productos` fexsz: tabla con foto, categoría, presentaciones y precios, interruptor de disponible y Editar. El menú «…» (N0u6B) tiene Cambiar foto y Eliminar.
  - `Administración, sucursal` r53Gm: retiro, delivery y mesas en Activo, Pausado o Apagado; efectivo al recibir; motivo del cambio; ubicación con mapa y coordenadas.
  - `Administración, equipo` ap7fh: tabla de operadores (y pestaña de repartidores) y el formulario «Nuevo operador» con carnet y correo.
  - `Administración, estados` Xzr6d: pagos de prueba (solo con la simulación QR encendida) con su resultado, encargado sin permiso, cambios sin guardar, error y conflicto.
  - `Administración, formularios` L8MXmo: nuevo producto con presentaciones, eliminación bloqueada y confirmada, credenciales generadas.
- `ok-suave` (#E6F2EC) quedó registrado como variable del documento.
- Corregido tras el validador: textos cortados en productos y en el mapa; las acciones que el código ya tiene (eliminar producto, ordenar y renombrar categorías, carnet y correo del operador, credenciales, resultado del pago simulado); los textos de error del código.
- Para el código:
  - los interruptores (44 × 26) tienen que ser pulsables en toda su celda o tener 44 px de alto;
  - los botones «…» llevan `aria-label` con el nombre de la fila;
  - «Pausado» equivale a DRAINING (deja de recibir pedidos nuevos y termina los pendientes);
  - un encargado solo ve Equipo con los repartidores.

### W6 En vivo, sala de control Ops (2026-12-07): APROBADO CON OBSERVACIONES, corregido
- Página «W6 En vivo» vKbEm: `Ops, en vivo` B6x8Zp (franja con «En vivo» marcado, transmisión, productos con fijado, subastas y chat con moderación), `Ops, en vivo formularios` vNgB2 (nuevo vivo, preparar subasta, lista de subastas), `Ops, en vivo estados` qp5Ht, `Ops, en vivo diálogos` N3q6Y (menú del mensaje y confirmaciones de terminar vivo, cancelar subasta y bloquear) y `Ops, en vivo chat estados` A7CD0i (chat vacío y cerrado).
- Corregido tras el validador: «Cancelar» en la subasta preparada; resultados de subasta con etiqueta (Esperando pago, Sin ofertas, Pagada con pedido, No pagada); texto de pago vencido; diálogos y estados del chat que faltaban.
- Decisiones: «Editar» un vivo programado se queda; en código se agrega `scheduledFor` a PATCH `live/sessions/:id`. «Pantalon» sin tilde es dato real del catálogo. Interruptores con `role="switch"` y fila completa pulsable.

### L4 Vivo en tiempo real (2026-12-08): APROBADO CON OBSERVACIONES, corregido
- Alcance: chat, producto fijado y subasta llegan al instante por Supabase Realtime (si se corta, vuelve a consultar cada 3 s). Único cambio visual: `En vivo, mensajes nuevos` CsRKV (copia de AeA89) con la píldora «3 mensajes nuevos» LR5zL debajo del chat cuando el cliente subió a leer mensajes anteriores.
- El aviso «Video Bottom partially clipped» de Pencil es un falso positivo (posiciones desfasadas); la captura no recorta nada.
- Corregido tras el validador: radio de la píldora a 22 (mitad de su alto) e ícono lucide `arrow-down` en vez de un trazo a mano.
- Para el código: botón con nombre «Ver N mensajes nuevos», singular «1 mensaje nuevo», desaparece al llegar al final, desplazamiento respeta `prefers-reduced-motion`.
- Paso a código (RECHAZADO, corregido): `lib/live-realtime.ts` (canal público `live:<id>`, señal sin datos, un socket por pestaña), `live-client.tsx`, `live-auction.tsx` y `ops-live-panel.tsx` dejan de consultar cada 1,5–3 s; migración `live_realtime_v1`. Corregido tras el validador: bucle de consultas de la sesión, contador de no leídos que se detenía a los 200 mensajes, baja del canal con 2 s de gracia, respuesta tardía de otra subasta, sin doble lectura al conectar, movimiento reducido leído al tocar, disparador del chat solo al insertar u ocultar.
- Relectura al conectar (2026-12-30, reemplaza «sin doble lectura al conectar»): una señal enviada entre la primera lectura y la primera conexión se perdía y la subasta tardaba hasta 30 s en aparecer. La página lee una vez en cada conexión, también en la primera.
- Canal privado (2026-12-08, resuelve el desvío anterior): la página pide un pase a la API (`POST live/sessions/:id/realtime`, JWT de 2 h con `live_topic`) y escucha `live:<id>` privado; la política `live_realtime_receive_v1` solo deja leer ese tema y no hay política de envío, así que nadie fuera de la base puede mandar señales falsas (probado en staging: sin pase «Unauthorized», un envío falso no llega). La política restrictiva del monitor de entregas ahora solo aplica a temas `delivery-monitor:` (B10 sigue pasando). Migración `live_realtime_private_v1`.

### L3 Seguir tienda y avisos de vivo (2026-12-07): APROBADO CON OBSERVACIONES, corregido
- App: `Tienda, seguir` udg0w (botón «Seguir»), `Seguir, estados` umUPa (Seguir/Siguiendo, aviso, confirmación «¿Dejar de seguir…?», casilla marcada), `Seguimiento, avísame vivos` LeSPP (casilla desmarcada al terminar la compra), `En vivo, programado` UlZsH («Avisarme cuando empiece» + «Ver la tienda»), `En vivo, programado, avisado` Ax72X, `Avisos de vivo` DVQQD (maqueta de notificaciones). Nuevo token de app `ok-suave` #E6F2EC (igual que web).
- Web: `Ops, en vivo` B6x8Zp muestra «Te siguen 240 clientes» y la ayuda del aviso.
- Reglas: solo con permiso explícito (Apple 4.5.4), la casilla empieza desmarcada; marcarla = seguir la tienda; máximo un aviso de vivo por tienda al día (el del primer vivo); «Avisarme» avisa 15 min antes y al empezar; dejar de seguir con confirmación; tocar «Te avisaremos» quita el aviso.
- Corregido tras el validador: horas coherentes en la maqueta, casilla con radio 8 y borde `$piedra`, estado marcado, «Cancelar» en la confirmación, ayuda de cómo quitar el aviso y del límite diario en Ops.
- Paso a código (APROBADO CON OBSERVACIONES, corregido): `live-follow.tsx` (FollowStoreButton en `store-header.tsx`, FollowFromOrder en el seguimiento, RemindButton en el programado), contador de seguidores en `ops-live-panel.tsx`. API: migración `live_follows_v1` (seguidores y avisos por celular), `POST live/follows/state`, `POST live/follows`, `POST live/sessions/:id/remind`, aviso al empezar (avisados siempre; seguidores solo el primer vivo del día en hora de Bolivia, con candado por tienda) y recordatorio cada minuto con los minutos reales. Solo dentro de la app FastPay con permiso de notificaciones. Corregido tras el validador: reprogramar vuelve a habilitar el recordatorio, estados ocupados en los botones, mensajes de error claros, `role="status"` siempre montado, foco visible en casilla y «Te avisaremos».

### L2 Vivo en la tienda (2026-12-07): APROBADO CON OBSERVACIONES, corregido
- App (`fastpay-app.pen`): `En vivo, programado` UlZsH, `En vivo, terminado` sXsKW, `Tienda, con vivo` f9PLgY (aviso ePEZh con miniatura y «128 mirando») y `Aviso próximo vivo (variante)` m0ZLj7. `En vivo` AeA89 ya mostraba «128 mirando».
- Web: `Tienda, en vivo escritorio` z4YfC en la página «W6 En vivo» (video a la izquierda con productos; subasta y chat a la derecha).
- Corregido tras el validador: color de marca de Boutique Lisbeth igual en app y web; el aviso dice «Empezó a las 19:00» en vez de repetir «En vivo»; tarjeta del producto en cámara más ancha; radio del campo de chat a 20; fecha corta en el aviso de próximo vivo.
- Decisión: «Avisarme cuando empiece» queda para L3 (notificaciones); por ahora el programado solo ofrece «Ver la tienda».
- Paso a código (APROBADO CON OBSERVACIONES, corregido): `live-client.tsx` (estados programado y terminado, «N mirando», escritorio ≥1024 en grilla con columna derecha `.side`), `live-banner.tsx` + `live-banner.module.css` (miniatura, hora de inicio, espectadores). API: `POST live/sessions/:id/watch` (latido cada 20 s por pestaña, cuenta en memoria con 45 s de vigencia), `thumbnailUrl` de YouTube y el último vivo terminado de la semana en `live/current`. Corregido tras el validador: solape de columna derecha en escritorio, «Empieza en cualquier momento» si se atrasó, `aria-label` del aviso, fecha sin coma.
- Desvíos: la miniatura solo existe para YouTube (Facebook y TikTok muestran fondo oscuro); mientras hay vivo, el título se reemplaza por «N mirando» (queda para lectores de pantalla).

### W6 En vivo, paso a código (2026-12-07): APROBADO CON OBSERVACIONES, corregido
- `ops-live-panel.tsx` rehecho con `ops-live.module.css`: «Tus vivos» por grupos, vivo actual, productos con interruptor y «Fijar», subasta en curso con cuenta regresiva, «Subastas del vivo» con resultados, chat con menú «…» y un diálogo de confirmación nativo para terminar, cancelar y bloquear. Se abre solo el vivo en curso (o el próximo programado).
- API: PATCH `ops/live/sessions/:id` acepta `scheduledFor` (vacío o null quita la fecha) solo mientras está programado; si no, 409.
- Desvíos aceptados: el detalle del producto muestra solo el precio; «Preparar subasta» se abre con un botón «Preparar»; el chat no aparece en un vivo programado; «Fijado» es un botón (quita el fijado) con aspecto de botón y no de etiqueta; etiquetas extra «En curso» y «Cancelada».
- Corregido tras el validador: selector «Ahora / Programar» a 44 px, tabular-nums en precios, menú con flechas, Home/End y cierre al salir, tamaños de ayuda/aviso/vacío, peso de etiquetas, radio del menú a 14, `aria-describedby` solo cuando hay mensaje, anuncio de solo el último mensaje del chat, error genérico con qué hacer.
- e2e `live-selling.spec.ts`: reprogramar, 409 tras iniciar, controles W6, diálogo y error de enlace de Instagram.

### W5 Administración, delivery (2026-12-07): APROBADO CON OBSERVACIONES, corregido
- Motivo: ninguna pantalla activaba el delivery de una sucursal (`branches.delivery_enabled`) ni creaba `delivery_zones`; se hacía a mano en la base.
- `Administración, delivery` yD5kn: pestaña «Delivery» nueva (después de Sucursal). Interruptor «Hacer envíos a domicilio», tabla «Zonas de envío» (zona, radio, tarifa, mínimo, tiempo, activa, «…»), mapa «Hasta dónde llegas» con un círculo por zona y el formulario «Nueva zona».
- `Administración, delivery estados` BLFIl: sin ubicación (interruptor bloqueado e «Ir a Ubicación»), sin zonas (vacío con «Nueva zona») y error al guardar.
- Decisión: cada zona es un radio en km alrededor de la ubicación de la sucursal (se guarda como polígono); no se dibujan zonas a mano.
- Corregido tras el validador: ayuda del mapa en plural, radio del punto de la tienda a 12, cabecera del menú de la tabla a 44.
- Para el código: interruptores con `role="switch"` y área táctil de 44 px (toda la fila pulsable); «…» con `aria-label` de la zona.

### W5 Administración, delivery, paso a código (2026-12-07): APROBADO CON OBSERVACIONES, corregido
- `/admin?section=delivery` (`admin-delivery-zones.tsx`). API `staff/delivery-zones`: GET, PUT `enabled`, POST, PATCH `:id`, DELETE `:id` (solo ADMIN). Una zona hecha aquí tiene código `R-…`, prioridad = radio en metros (gana la más chica) y su área es un círculo alrededor de la ubicación; si la ubicación cambia, los círculos se mueven con ella. No se puede eliminar una zona con envíos registrados (se apaga).
- Desvíos aceptados: el mapa es un esquema SVG a escala con una leyenda debajo (no un mapa de calles); el formulario está siempre visible («Nueva zona» o «Editar <zona>»); las zonas creadas fuera de esta pantalla muestran «Área propia» y no cambian su radio.
- Corregido tras el validador: interruptor y texto con la misma condición; «Sale desde <dirección>»; errores por campo con `aria-invalid` y `aria-describedby` y el aviso de BLFIl; nota de zonas apagadas con nombre y alcance; colores del mapa con tokens.
- Prueba e2e `admin-delivery.spec.ts`.

### W4 Administración, paso a código, parte 1 (2026-12-06): APROBADO CON OBSERVACIONES, corregido
- `/admin` usa la franja de Ops con «Administración» marcada y 5 secciones: Catálogo, Productos y precios, Sucursal, Equipo y Pagos de prueba. Cada una se abre directo con `?section=catalog|products|branch|team|tests`.
- Quién ve qué:
  - Pagos de prueba solo aparece cuando la API dice que la simulación QR está encendida.
  - Un encargado solo ve Equipo, con los repartidores.
- Archivos: `admin-home-client.tsx`, `admin.module.css`, `admin-catalog-setup.tsx` (también `RowMenu` y `FileButton`), `admin-products-section.tsx` (nuevo), `admin-branch-operations-panel.tsx` (solo servicios), `admin-dev-qr-payment-client.tsx`. `admin-product-lifecycle.tsx` cambió solo de estilo.
- Operadores y repartidores tienen un modo `embedded` para mostrarse dentro de Equipo.
- Corregido tras el validador:
  - las etiquetas de las presentaciones ya no empiezan con un separador;
  - el bloque del logo a 390 px;
  - la pestaña activa se desplaza hasta verse;
  - el foco de los menús;
  - el interruptor de disponible tiene un `title` que explica que pide un motivo.
- Desvíos aceptados:
  - Equipo conserva el estilo interno anterior; se rediseña en la parte 2.
  - El panel de ubicación conserva su módulo de estilos, con el título y los textos nuevos.
  - La API no entrega la descripción del producto, así que solo se ve «Sin foto todavía.».
  - El interruptor de disponible abre el panel de edición, porque todo cambio pide un motivo.
  - La franja no muestra el contador de Pedidos.
- Pendiente de decidir: el catálogo real tiene combos antiguos como productos sueltos (68 filas). Se podrían agrupar bajo su producto.
- La prueba `catalog-setup.spec.ts` ahora busca «Logo y estilo de la tienda» y el botón «Agregar».

### W4 Administración, paso a código, parte 2 (2026-12-06): Equipo
- Equipo › Operadores y Equipo › Repartidores usan el diseño `Administración, equipo` (ap7fh): tabla con persona, rol o vehículo y estado, el botón «Nueva clave» y el menú de la fila; el formulario a la derecha; las credenciales se muestran una sola vez.
- /admin/operators y /admin/drivers redirigen a `/admin?section=team&team=…`. Se quitaron los componentes viejos `ops-users-client.tsx` y `ops-drivers-client.tsx`.
- Nueva prueba `admin-team.spec.ts`. El fixture de e2e ahora borra también los usuarios que el admin de prueba creó desde la pantalla.

## V1. Tallas y colores (ropa, Boutique Lisbeth), 2026-12-09
- Pantallas:
  - App (`fastpay-app.pen`, «App clientes»): `Prenda, elegir talla` fiVZb y `Carrito, con tallas` V3GG5e.
  - Web (`fastpay-web.pen`, «W4 Administración»): `Administración, prenda con tallas` cPkel.
- Decisiones del usuario:
  - El precio es el de la prenda para todas las tallas; una talla puede tener su propio precio (ejemplo: la 44 a Bs 190).
  - Una variante agotada se muestra tachada y no se puede elegir. «Avísame cuando llegue» queda para más adelante.
- Validador: RECHAZADO y luego APROBADO. Lo corregido:
  - 42 tachada sobre `$fondo` (Pencil no dibuja el tachado del texto: va una línea);
  - foto del jean en el carrito;
  - áreas de 44 px en Ops;
  - casillas «0, agotada» y precio heredado en gris.
- Para el código:
  - Las variantes pueden apoyarse en las presentaciones (`presentation_parent_id`: productos hijos con su propio precio y stock por sucursal), con color y talla como datos propios.
  - Al elegir la 44 el precio pasa a Bs 190 en el botón y en el carrito.
  - Usar `tabular-nums`, `aria-disabled` con la etiqueta «42, agotada» y el tachado con CSS.
  - El botón principal sigue en `$primario`, igual que en las otras tiendas.

## V2. Catálogo de ropa (fotos y guía de tallas), 2026-12-09
- Decisiones del usuario: hasta 6 fotos por prenda; cada foto puede llevar un color y al elegir ese color en la tienda la galería salta a su foto (una foto sin color sirve para todos). La guía de tallas se define por categoría y se ve en todas las prendas de esa categoría.
- Pantallas:
  - App (`fastpay-app.pen`): `Prenda, guía de tallas` ygShx (hoja sobre `Prenda, elegir talla`, talla elegida marcada).
  - Web («W4 Administración»): `Administración, fotos de la prenda` FscXQ y `Administración, guía de tallas` B0jJnh.
- Validador: APROBADO CON OBSERVACIONES. Corregido: «Con guía» del chip activo en `$blanco` al 80 %. La flecha derecha de la última foto ya estaba desactivada. Para el código: `tabular-nums` en las tablas de medidas.

## V3. «Lo quiero» en el vivo, 2026-12-10
- Decisiones del usuario:
  - El apartado dura 10 minutos por defecto; la tienda lo cambia entre 5 y 30 minutos en la sala de control.
  - Para apartar basta nombre y celular, recordados en ese teléfono; sin cuenta.
  - Límite: 1 unidad por prenda, talla y color por clienta; puede apartar varias prendas distintas, que se juntan en un pedido.
  - Si no paga a tiempo el apartado se libera solo; desde la sala de control la tienda puede dar más tiempo o confirmar sin pago.
- Lote a diseñar:
  - App («App clientes»): vivo con la prenda fijada y «Lo quiero»; hoja para elegir talla y color y apartar (con nombre y celular la primera vez); apartado con cuenta regresiva y «Pagar»; apartado vencido.
  - Web («W6 En vivo»): lista de apartados en la sala de control (tiempo restante, pagado, vencido; dar más tiempo, confirmar sin pago) y el ajuste de minutos.
- Pantallas:
  - App («App clientes»): `En vivo, lo quiero` tN3UO, `En vivo, apartar` Vodmi (hoja FaegA), `En vivo, apartado` BZk94 y `En vivo, apartado vencido` lLy2s.
  - Web («W6 En vivo»): `Ops, en vivo apartados` eOgYP, con la tarjeta `Apartados` GQaNh en lugar de la subasta.
- Validador: APROBADO CON OBSERVACIONES. Corregido:
  - «XL, agotada» tachada (antes solo cambiaba el color);
  - el vencido dice «Vencido» en lugar de «0:00»;
  - en Ops, «6 min para pagar» y «Menos de 1 min» en lugar de «Quedan 6:12»;
  - la fila vencida dice «Venció, liberada», sin acciones: la prenda vuelve al stock y la clienta puede apartarla otra vez.
- Revisado a mano: texto de 12 px o más, botones de 44 px o más y sin colores sueltos, salvo el logo de la tienda y los velos del video, que ya existían.
- Paso a código:
  - Migración `20261220000100_live_holds_v3`: `live_sessions.hold_minutes` (de 5 a 30, por defecto 10), origen de pedido `LIVE_HOLD` y tabla `live_hold_orders`. Cada clienta tiene un pedido pendiente por vivo; cada «Apartar» agrega una línea y reserva su unidad con `stock_reserve_v1` hasta un plazo común. Al vencer, la API cancela el pedido y el trigger de stock devuelve las unidades.
  - API: `POST live/sessions/:id/holds` y `POST live/sessions/:id/holds/mine` (nombre, celular y un id propio del teléfono, del que se guarda solo el hash); en Ops `GET sessions/:id/holds`, `PATCH sessions/:id/hold-minutes`, `POST holds/:orderId/extend` (5 min más) y `POST holds/:orderId/confirm` (pedido CONFIRMED sin pago). `live/current` devuelve las tallas y colores de cada prenda.
  - Tienda: `live-hold.tsx` (tarjeta, hoja `<dialog>`, contador y pago con el QR de siempre). Ops: tarjeta `Holds` en la sala de control; la columna derecha pasa de 340 a 400 px.
  - Desvíos: el pedido es de retiro en el local (`TAKEAWAY`), igual que la subasta; el envío llega con V5. En la sala de control cada prenda es una fila, y los botones van en la primera prenda de cada clienta, porque actúan sobre su pedido completo.
  - Arreglo aparte: la barra del chat hacía la página más ancha que la pantalla (415 px en un teléfono de 390).
- Validador de código: APROBADO CON OBSERVACIONES. Corregido:
  - la talla agotada muestra solo la talla tachada y la frase dice cuál está agotada;
  - la tarjeta apartada lleva la foto, la talla y el color en su propia línea y el contador en rojo;
  - el vencido habla de la prenda apartada y ofrece «Apartar otra vez» solo si sigue fijada;
  - en Ops, el reloj se actualiza cada 2 s y el selector de minutos tiene 44 px.

## V5. Envío a todo el país (encomienda), 2026-12-10
- Decisiones del usuario:
  - Costo por ciudad: la tienda pone un precio por ciudad y apaga las que no atiende; la clienta ve el costo al elegir su ciudad.
  - Todo se paga por adelantado con QR (prenda y envío); sin pago no se despacha.
  - Datos para despachar: nombre, CI, celular y ciudad; la clienta recoge en la oficina de la empresa en su ciudad con su carnet.
  - Seguimiento: la tienda marca «Enviado» con la empresa, el número de guía y una foto del comprobante; la clienta lo ve en su seguimiento y recibe un aviso.
- Lote a diseñar:
  - App: checkout con «Envío a otra ciudad»; seguimiento «Enviado» con guía y comprobante; pagar un apartado del vivo eligiendo retiro o envío.
  - Web: Administración, tabla de ciudades y precios; Ops, pedido por encomienda y «Marcar como enviado».
- Pantallas:
  - `fastpay-app.pen`, «App clientes»: `Checkout, envío a otra ciudad` jMDsI, `Seguimiento, enviado por encomienda` PfRzd, `En vivo, pagar apartado con envío` R8Lon.
  - `fastpay-web.pen`: `Administración, envíos a otras ciudades` q6Z2u (W4, pestaña «Envíos») y `Ops, marcar encomienda como enviada` kIsb6 (W2, diálogo BAcaZ).
- Validador: RECHAZADO en la primera pasada. Lo corregido:
  - Los nombres de las opciones ahora son los mismos en todo el flujo, «Retiro en la tienda» y «Otra ciudad».
  - Los pedidos de fondo en Ops son ahora de ropa y hay un filtro «Encomienda».
  - En el panel, los precios van alineados en columna.
  - Ops usa el mismo pedido #954 que el seguimiento y el celular tiene el formato +591.
  - La pestaña se llama ahora «Envíos».
  - Interruptores de 44×26: en código, toda la fila de la ciudad responde al toque (zona ≥ 44 px).
- Paso a código:
  - Migración `20261221000100_national_shipping_v5.sql` con tres tablas:
    - `branch_shipping_settings` y `branch_shipping_cities` guardan la configuración de cada sucursal.
    - `order_shipments` guarda los datos de cada envío y el comprobante (bytea, privado).
    - El aviso al cliente dice «enviado» en lugar de «entregado» y no avisa «listo para retirar».
  - API `apps/api/src/shipping/`:
    - Ops: `ops/shipping/settings`, `ops/shipping/orders/:id` y `…/shipped` (foto en el cuerpo).
    - Público: `shipping/options`, `shipping/track/:token`, `…/receipt` y `…/choice` (elección en un apartado del vivo).
    - El checkout acepta `shipToCity` y `customerDocument` en TAKEAWAY y cobra el envío como `delivery_fee`.
    - Un pedido por encomienda solo se completa con «Marcar como enviado».
  - Tienda: «Otra ciudad» en el checkout, «Datos del envío» en el seguimiento y «¿Cómo lo recibes?» al pagar un apartado.
  - Ops: filtro «Encomienda» y diálogo «Marcar como enviado». Administración: pestaña «Envíos».
  - Staging v85: el flujo vivo → envío → Ops → seguimiento pasa en el navegador y la suite e2e pasa 36/36.
- Desvíos:
  - La pestaña «Envíos» muestra la tarjeta de delivery a domicilio encima de la de otras ciudades.
  - La lista de ciudades incluye Santa Cruz; la tienda la deja apagada.
  - Cuando el pedido está pagado y todavía no se despachó, el seguimiento dice «Preparando tu envío».

## V5 UX v2. Envío más fácil de entender, 2026-12-10
- Pedido del usuario: que todo el flujo del envío a otra ciudad sea fácil e intuitivo. Cada pantalla v2 está al lado de su original.
- Pantallas:
  - App («App clientes»):
    - `Checkout, envío a otra ciudad v2` fwQ6t: ciudades como lista para tocar, con plazo y precio, y «Ver 3 ciudades más». El bloque «Así llega tu pedido» explica el despacho y el recojo. El CI lleva una ayuda.
    - `Seguimiento, enviado por encomienda v2` sytUg: la tarjeta «Para recoger tu pedido» va arriba, con la guía grande, el botón Copiar y el carnet.
    - `En vivo, pagar apartado con envío v2` KcN78: ciudades como botones con precio. El CI recordado lleva «Guardado de tu compra anterior».
  - Web:
    - `Administración, envíos a otras ciudades v2` MPSBX: barra «¿Mismo precio para todas?» y vista previa «Así lo ven tus clientes».
    - `Ops, marcar encomienda como enviada v2` qeFYG: bloque «Escribe esto en el paquete» con botón Copiar, y la foto se toma con la cámara.
- Validador:
  - Primera pasada RECHAZADO por textos recortados en la web; se corrigieron con alto ajustado al contenido.
  - Observaciones aplicadas: un solo plazo claro, sin el paso del QR repetido, y se explica para qué es el carnet.
  - Segunda pasada: APROBADO CON OBSERVACIONES (avisos de recorte que no se ven en las capturas).
- Paso a código, 2026-12-09, rama feat/shipping-ux-v5:
  - Archivos: checkout-panel.tsx, tracking-page-client.tsx, live-hold.tsx, admin-shipping.tsx y ops-shipping.tsx, cada uno con su CSS.
  - El validador de código dio APROBADO CON OBSERVACIONES. Se corrigieron los textos, el formato del dinero en la vista previa, las 4 ciudades del checkout y el grupo de ciudades en vivo.
  - Desvíos:
    - El checkout no muestra el plazo de despacho («24 a 48 horas»), porque la API pública de opciones no lo envía.
    - El CI recordado en vivo se guarda solo en el teléfono (localStorage `fp-ship-ci`), no en el servidor.

## V4. Conectar YouTube (detectar el vivo), 2026-12-09
- Decisión del usuario: la tienda conecta su canal una vez con permiso de solo lectura (`youtube.readonly`); cuando transmite en YouTube, FastPay detecta el vivo y lo muestra en la tienda. Crear transmisiones desde FastPay queda fuera.
- Pantalla (`fastpay-web.pen`, «W6 En vivo»): `Ops, en vivo YouTube` c8rLB con `YouTube sin conectar` Ms8wZ, `YouTube esperando vivo` Wth6B, `YouTube vivo detectado` Am4Oz y `YouTube reconectar` rjriR.
- Validador: APROBADO CON OBSERVACIONES. Corregido: botón «Pegar enlace» (plan B de hoy) en reconectar, con los botones apilados, y la frase «Esto pasa si…». Para quitar el vivo de la tienda se usa «Terminar vivo» de la sala de control (W6).
- En modo prueba de Google el permiso dura 7 días: la tarjeta «Vuelve a conectar YouTube» cubre ese caso.
- Paso a código: tarjeta arriba del panel «En vivo» de Ops (`ops-live-panel.tsx`, `YoutubeCard`); API `ops/live/youtube` (estado, conectar, desconectar) y `ops/live/youtube/callback`; tabla `live_youtube_connections` (token cifrado AES-256-GCM). Cada minuto se consulta `liveBroadcasts` del canal: si hay un vivo programado se inicia con ese video, si no se crea uno con el título de YouTube; se termina tras dos consultas seguidas sin vivo. Si ya hay otro vivo en curso con otro enlace, no se toca.
- Desvío: la foto del canal sale de YouTube (con iniciales si no hay foto); la tarjeta se oculta si el servidor no tiene configurada la conexión.

## LQ. Liquidaciones a negocios y repartidores (opción B), 2026-12-10

Decisión del usuario: los clientes pagan con QR a la cuenta BCP de FastPay (contrato de CleanCode con el BCP) y FastPay deposita a cada negocio y repartidor en su banco al final del día. No es una billetera: el saldo no se gasta ni se transfiere, solo se liquida en plazo fijo.

Lotes (los nombres LQ evitan confusión con los lotes L de En vivo):
- **LQ1** Libro de movimientos y «Liquidaciones» en Administración; comisión descontada en cada venta.
- **LQ2** Cuenta bancaria del negocio, corte diario y archivo de pagos con doble aprobación en la consola.
- **LQ3** Conciliación con el extracto del BCP.
- **LQ4** Repartidores: ganancias, compensación del efectivo cobrado y pagos.
- **LQ5** Devoluciones y cambios descontados del saldo.

### LQ1, reglas
- Entra al libro solo lo cobrado por QR en línea (tienda y en vivo). Efectivo en caja y contra entrega no entran: ese dinero ya lo tiene el negocio.
- Por cada pedido pagado: un movimiento «Venta» (+ total) y uno «Comisión FastPay» (− tasa vigente del negocio, la misma de R4e). El neto es lo que se le depositará.
- Desde que LQ1 está activo, esas ventas ya no van a la cuenta mensual de comisiones (que queda para el historial y para ventas anteriores).
- Saldo por depositar = suma de movimientos sin liquidar. Mientras no haya cuenta bancaria (LQ2), la pantalla lo dice y ofrece registrarla.
- Movimientos agrupados por día, con el detalle por pedido; descarga CSV.
- Consola de plataforma: en la ficha del negocio, tarjeta «Saldo por depositar» con el resumen.

### LQ1, pantallas
- `fastpay-web.pen`, página «LQ1 Liquidaciones»: `Administración, liquidaciones` y `Administración, liquidaciones, sin cuenta bancaria`.
- `fastpay-platform.pen`, página «LQ1 Liquidaciones»: `Plataforma, negocio, saldo por depositar`.

### LQ1, validación (2026-12-10): APROBADO CON OBSERVACIONES, corregido
- Nodos: web `Administración, liquidaciones` (zUbzL) y `Administración, liquidaciones, sin cuenta bancaria` (yMfxZ); plataforma `Plataforma, negocio, saldo por depositar` (kU3v9, tarjeta byXkB).
- Corregido: la tarjeta de la consola se llama «Saldo por depositar», igual que Administración; el día en curso usa «Por depositar» en las dos pantallas; cada día tiene flecha para abrir su detalle (44 px); «Últimos depósitos» muestra a qué día de ventas corresponde cada depósito.
- En la consola las filas por día no se abren; el detalle por pedido sale en el CSV.
- «Registrar cuenta» y «Cambiar cuenta» abren el formulario de LQ2; en LQ1 se muestran solo si LQ2 sale junto.

### LQ2, cuenta bancaria y depósitos (2026-12-10): RECHAZADO, corregido
- Nodos: web `Administración, cuenta bancaria` (ugskz: formulario WCHLa, en revisión qMX12, rechazada XIdMh); plataforma `Plataforma, depósitos del día` (R3Va8, página «LQ2 Depósitos»).
- Reglas: cuenta de cualquier banco a nombre del dueño o del negocio, con CI o NIT; FastPay la confirma antes del primer depósito; un cambio de cuenta retiene ese día hasta confirmarla. Corte a las 23:59 con pagos QR confirmados por el BCP; depósito a la mañana siguiente; sin cuenta o en revisión, el monto queda «sin depositar» y se suma al siguiente corte. El corte necesita dos aprobaciones de personas distintas; recién ahí se descarga el archivo para el BCP; después se marca como depositado.
- Corregido: botón «Aprobar corte» y ayuda del orden de pasos; chips «Por depositar» como en LQ1 y «Sin depositar» en lugar de «Retenido»; «En revisión» en tono neutro (el rojo solo para sin cuenta o rechazada); opciones de tipo de cuenta de 44 px; estado «Cuenta rechazada» con motivo y «Corregir cuenta»; «Cambiar cuenta» en la cuenta en revisión.
- No es error: la comisión de Boutique Lisbeth (Bs 49.80 sobre Bs 750) mezcla 6 % en tienda y 7,5 % de una venta en vivo, como en LQ1.
- Desvío pendiente: el formato del archivo de pagos masivos lo define el BCP (CleanCode); mientras tanto se genera un CSV con banco, cuenta, titular, CI/NIT y monto.

### LQ1 y LQ2, paso a código (2026-12-10)
- Código: migración `20261223000100_settlements_lq1_v1` (libro por negocio llenado por trigger al confirmarse un pago QR, cuentas bancarias, cortes y sus filas); API `ops/settlements` (resumen y cuenta) y plataforma `payouts` (aprobar, archivo, depositado, revisar cuenta); vista «Liquidaciones» en Administración y «Depósitos» en la plataforma.
- Validador sección G: APROBADO CON OBSERVACIONES, corregido (CSV y pie con fecha en la tarjeta de la plataforma, rango de fechas, «del BNB», «hoy» en cuentas, chips de cortes anteriores). Queda «CI o NIT» como una sola etiqueta.
- Staging v93: `settlements.spec.ts` pasa (libro, saldo, cuenta en revisión, doble aprobación, archivo, depositado); suite completa en v92: 35 pasan y 1 falla, de una versión antigua de la prueba `platform-console` en la imagen de pruebas de staging; la versión del repositorio pasa en v92.
- Desvío: archivo CSV hasta recibir el formato de pagos masivos del BCP.

### LQ3, conciliación con el extracto del BCP (2026-12-10): RECHAZADO, corregido; revalidado APROBADO CON OBSERVACIONES
- Nodos (plataforma, página «LQ3 Conciliación» MYYVA): `Plataforma, conciliación del día` (B8jqJP), `Plataforma, formato del extracto` (oEMKb), `Plataforma, vincular diferencia` (K79RB, diálogo KTWKb), `Plataforma, explicar diferencia` (rnEGy, diálogo ZAJas).
- Reglas: no hay un extracto de ejemplo del BCP, así que se carga un Excel o CSV y se indica qué es cada columna (fecha, hora, glosa, referencia, egreso, ingreso o monto con signo); el formato se guarda con nombre y se reutiliza. Cada pago con QR confirmado debe coincidir con un ingreso del mismo monto y cada depósito a un negocio con un egreso. Las diferencias son «Falta en el extracto» o «Solo en el extracto»; se resuelven vinculando un movimiento del mismo monto que no esté vinculado, o explicándolas con motivo y detalle de al menos 5 caracteres (queda en la auditoría). Decisión del usuario: mientras haya diferencias sin resolver, el corte de ese día no se puede aprobar.
- Corregido: la opción elegida en los diálogos va en tono neutro (el rojo solo para problemas); la explicación es una pantalla completa con la conciliación detrás; líneas largas limitadas a 720 px.
- Para el código: montos con `tabular-nums` y alineados a la derecha; foco visible como en LQ2.

### LQ4, repartidores: decisiones del usuario (2026-12-13)
- **Quién paga:** FastPay, del saldo del negocio. Cada envío entregado de un pedido pagado con QR descuenta del saldo del negocio lo que gana el repartidor según su regla de pago (`delivery_drivers.pay_mode`/`pay_value`, la misma de courier), y FastPay se lo deposita al repartidor en el corte diario, igual que a los negocios.
- **Efectivo sin rendir:** el efectivo cobrado contra entrega que el repartidor no rindió al negocio se descuenta de su depósito y se suma al saldo del negocio. Si debe más de lo que gana, ese día no se le deposita y la deuda pasa al día siguiente. La rendición en «Efectivo de conductores» sigue igual: lo rendido ya no se descuenta.
- **Cuenta bancaria:** la registra el repartidor en su app («Mi cuenta»): titular, CI, banco, tipo y número de cuenta, con foto del CI. FastPay la verifica una vez antes del primer depósito, como la de los negocios (A3).

### LQ3, paso a código (2026-12-10)
- Código: migración `20261224000100_settlements_lq3_reconciliation_v1` (formatos, extractos, movimientos, vínculos y explicaciones); API `platform/reconciliation` (día, vista previa, formato, cargar extracto, vincular, explicar); pestañas «Corte del día» y «Conciliación» en «Depósitos». «Aprobar corte» responde 409 si el día no tiene extracto o le quedan diferencias.
- Emparejamiento automático: primero los vínculos a mano; luego la glosa o la referencia que contiene el número de transacción del pago (o el nombre del negocio, en los depósitos); luego el mismo monto con la hora más cercana, a 10 minutos o menos para los pagos con QR. Lo que queda se vincula a mano o se explica.
- Desde 2026-12-29: el corte exige la conciliación de cada día con dinero en el lote, no solo la del día elegido, y también al dar la segunda aprobación. Todos los cortes usan un mismo bloqueo.
- Desde 2026-12-29: un pago «Revisar pago» que el BCP confirma sin fecha se registra con la hora de la consulta, o con el vencimiento del QR si ya pasó. Si el QR nunca llegó a mostrarse, al vencer el pedido se puede cobrar de nuevo.
- Desvío: solo se cargan archivos CSV (en Excel: Guardar como, CSV) hasta conocer el archivo real del BCP; el diseño muestra un .xlsx.
- Desvío: los diálogos «Vincular» y «Explicar» usan el panel lateral de la consola (como «Rechazar cuenta»), no un diálogo centrado.
- Desvío: el selector de día es el campo de fecha del navegador y va arriba de la tarjeta del extracto, no junto al título.
- Validador sección G (2026-12-10): APROBADO CON OBSERVACIONES, corregido (resumen «Una de Bs 48 y una de Bs 120», títulos «Vincular el…» y «Explicar el…», ayuda con la hora de confirmación del BCP, aviso visible cuando no hay movimiento del mismo monto, montos a la derecha en la tabla de formato).

### LQ4, validación del lote (2026-12-13)

design-validator: RECHAZADO en la primera pasada (card recortada, columnas Ventas/Comisión mal usadas para el repartidor, estado de cuenta en revisión, título recortado), APROBADO CON OBSERVACIONES en la segunda. Se corrigieron además: número de cuenta coherente, fechas unificadas al 10 de diciembre, rojo solo para deuda, «Pedir corrección» como verbo único. Regla: mientras la cuenta del repartidor está en revisión, su pago se descuenta igual del negocio y queda retenido en «Sin depositar» hasta confirmarla. Nodos en design/app/HANDOFF.md.

### LQ4, paso a código (2026-12-13)

LQ4a (cuenta del repartidor y revisión en plataforma) en producción S76. LQ4b (ganancias, descuento del efectivo, corte) validado en sección G tras corregir: subtítulos reales en «Mi cuenta», textos del formulario de repartidor, nombre de la tienda en «Mis ganancias», pesos de montos.
Desvíos:
- Las ganancias y el descuento se registran cuando la plataforma abre el día cerrado en «Depósitos» (idempotente), no exactamente a las 23:59; antes se muestran como proyección.
- El efectivo se descuenta por cobro completo, del más antiguo al más nuevo, mientras las ganancias lo cubran; si queda efectivo sin cubrir, el depósito del repartidor se retiene (estado «Debe efectivo»).
- Estado extra en la app: «Tienes Bs X por depositar» con «Registrar mi cuenta» cuando no hay cuenta confirmada; sufijo «, en camino» en depósitos aún no pagados.
- Equipo: columna «Estado» se mantiene; el pago se elige con modo + monto; la regla se guarda con el permiso de Envíos (courier.manage).

### LQ5, devoluciones: decisiones del usuario (2026-12-13)
- **Quién la inicia:** solo el negocio, desde el pedido en Ops («Registrar devolución»), con motivo. El cliente no la pide desde la app; ve el estado «Devolución en proceso» y luego «Devuelto».
- **Plazo:** hasta 7 días desde la entrega (o desde el pago si no hubo envío). Pasado el plazo, el botón no aparece.
- **Alcance:** pedido completo o algunos productos (cantidad por línea). Solo pedidos pagados con QR en línea: el efectivo lo devuelve el negocio en caja, fuera del libro.
- **Libro del negocio:** movimiento «Devolución» (− monto devuelto) y «Comisión devuelta» (+ parte proporcional de la comisión de FastPay). Si el pedido aún no se depositó se descuenta en ese corte; si ya se depositó, del siguiente. Saldo negativo pasa a los días siguientes, como la deuda de efectivo de LQ4.
- **Pago al cliente:** transferencia de FastPay a la cuenta del cliente en el corte diario. El negocio registra los datos de la cuenta del cliente (titular, CI, banco, número) al registrar la devolución; la plataforma la incluye en el archivo de pagos del día y la marca pagada.
- **Envío:** la ganancia del repartidor no se toca; el viaje se hizo.
- **Cambio de producto:** mismo valor, sin movimiento; con diferencia, devolución parcial (no hay cobro adicional en LQ5).

### LQ5, pantallas y validación (2026-12-13)
- `fastpay-web.pen`, página «LQ5 Devoluciones» (Pk589): `Ops, pedido entregado con QR` hbQQN, `Ops, registrar devolución` EN8v4, `Ops, pedido con devolución registrada` aJ6AY, `Administración, liquidaciones con devolución` dF1yC.
- `fastpay-platform.pen`, LQ2 Depósitos: `Plataforma, depósitos del día con devolución` WBuKW (fila del cliente QMOmD).
- `fastpay-app.pen`, App clientes: `Seguimiento, devolución en proceso` FeB1t, `Seguimiento, devuelto` T99xqh (antes TFLOU / fuUGe).
- design-validator: APROBADO CON OBSERVACIONES. Corregido: botón del tablero de fondo que había cambiado a «Volver»; nota al cliente de qué se devuelve y qué no (envío). En código, la fila completa del producto es el objetivo táctil (≥44 px), no solo la casilla de 22 px. «¿Dudas con tu devolución?» mantiene el estilo de ayuda de la app.

### LQ5, paso a código (2026-12-13)
- Código: migración `20261231000300_order_refunds_v1` (`order_refunds`, movimientos REFUND/REFUND_FEE, `payout_items.refund_id`); API `ops/orders/refunds` (lista) y `ops/orders/:id/refund` (registrar, permiso `orders.refund`: administración y gerencia); el corte de la plataforma suma las devoluciones como transferencias al cliente (siempre se pagan: FastPay ya tiene el dinero); el seguimiento del cliente devuelve `refund`.
- Una devolución por pedido. El monto es la parte de los productos tras el descuento del pedido; la comisión devuelta es proporcional a la base con la que se cobró.
- Desvío: Ops solo lista pedidos activos, así que los entregados con QR de los últimos 7 días se abren desde el filtro «Devoluciones» del tablero (lista con número, cliente, hora de entrega y total).
- Desvío: el texto dice «en el próximo depósito» en vez de «esta noche», porque el dinero sale en el depósito del corte, a la mañana siguiente.
- Desvío: el banco del cliente se elige de una lista de bancos de Bolivia; el tipo de cuenta queda en caja de ahorro.
- Validador sección G (2026-12-13): RECHAZADO en la primera pasada, APROBADO CON OBSERVACIONES en la segunda. Corregido: fila de producto entera como objetivo táctil con el precio a la derecha, cantidad de 44 px, campos en 13 px, ayuda cuando «Registrar devolución» está deshabilitado, historial con los textos del diseño, «Te los transferimos» y banco sin el prefijo «Banco», nota de lo que no se devuelve, lista «A depositar» con una sola «y». No aplican (el diseño aprobado ya ocultaba esas partes): mapa y repartidor en el seguimiento, secciones del pedido en el formulario, «Cobrar en efectivo».
- Desvío: el seguimiento del cliente aún no tiene el botón de ayuda («¿Problemas con tu pedido?» / «¿Dudas con tu devolución?»), igual que antes de LQ5; queda pendiente con el canal de contacto de la tienda.
- 2026-12-13: el historial ya dice «Entregado por {repartidor}» (la API de devoluciones envía el nombre del repartidor que completó la entrega; si el pedido no tiene el estado COMPLETED en el historial, se usa la hora de la entrega).

### LQ5, pedidos cancelados (2026-12-18), rama feat/refund-cancelled-orders
- Decisión del usuario: si un pedido pagado con QR se cancela, se devuelve el 100 %, con el envío. El negocio recupera toda la comisión, así que el pedido le queda en cero.
- «Cancelar pedido» en el panel de Ops, con confirmación: solo en pedidos pagados con QR y antes de la preparación. La API ya lo permitía para administración, gerencia y caja; faltaba el botón.
- El pedido cancelado aparece primero en «Devoluciones», con «Falta devolver» y sin plazo, hasta que administración o gerencia registra la cuenta del cliente. No se eligen productos ni motivo.
- El comprador ve en el seguimiento que se le devuelve lo que pagó y que la tienda le pedirá su cuenta.
- Solo se listan los pedidos cuyo dinero entró al libro de liquidaciones, o los de tiendas de prueba.
- Sin pantalla propia en Pencil: son variantes de S0bhFh, hbQQN, EN8v4, aJ6AY y FeB1t.
- Validador (2026-12-18): APROBADO CON OBSERVACIONES, sin comparar con Pencil porque los archivos estaban cerrados. Corregido: acciones ocultas mientras se confirma, aviso y foco al cancelar, montos sin partir, fila en dos líneas en el celular y textos para el comprador. No volvió a revisar.
- Decisión del usuario (2026-12-18): administración y gerencia también cancelan un pedido en preparación; caja no. Solo si está pagado con QR, y nunca cuando ya está listo. Las unidades vuelven al stock solas: si ya se usaron, hay que corregirlo a mano.
- Queda fuera: cancelar un pedido listo, un pedido cobrado en efectivo, o uno con QR sin pagar. Un pago que llega después de cancelar entra a «Devoluciones» (ver la revisión de pedidos, 2026-12-29).

### Revisión de pedidos (2026-12-29), rama fix/order-high-findings
- **QR abierto:** un pedido pendiente no se cancela mientras su QR se pueda pagar (vencimiento más 2 minutos) o su pago esté en revisión. Vale para Ops, los apartados del vivo y las reservas con pedido anticipado. El QR de un apartado vence con el apartado.
- **Pago tardío:** si el banco confirma el pago de un pedido ya cancelado, el pago queda `PAID`, el pedido sigue cancelado y sale en «Devoluciones» con «Falta devolver».
- **Subasta:** al iniciar aparta una unidad. Pasa al pedido del ganador hasta el plazo de pago; sin pujas o cancelada, vuelve al stock. Sin control de stock funciona como antes.
- **Dos pedidos en un envío:** la entrega completa los dos. Si se cancela uno antes de que salga, el otro sigue con el mismo envío.
- **Envío que no se pudo entregar:** administración y gerencia pueden desbloquear el código (`POST ops/deliveries/:id/unlock-code`, hasta 3 veces) o cerrarlo como devuelto (`POST ops/deliveries/:id/returned`). Al cerrarlo se libera al repartidor, se cancelan los pedidos del envío y vuelven las unidades. Permiso nuevo: `delivery.recover`.
- Los botones de esas dos acciones están en el panel del aviso de «Problema» (T7b, «Recuperar un envío»).

## V6. Delivery externo en el plan Tienda, 2026-12-14
- Pedido del usuario: una tienda con el plan Tienda vende con envío a domicilio usando su propio delivery externo (Yango, PedidosYa, motos propias u otro). Si después quiere los repartidores de FastPay, se pasa a Tienda + Envíos pagando la diferencia.
- Decisiones del usuario (2026-12-14):
  - **Pago:** con delivery externo solo se paga por adelantado con QR; no hay efectivo contra entrega.
  - **Costo de envío:** por zonas, con las mismas zonas de delivery de Administración.
  - **Pasar a Tienda + Envíos:** se activa al pagar, sin esperar el próximo mes. Se cobra la diferencia de precio por los días que quedan del periodo pagado.
  - **En paralelo:** con Tienda + Envíos, la sucursal puede seguir usando delivery externo en un pedido cuando no hay repartidores.
- Reglas:
  - Cada sucursal tiene un modo de envío a domicilio: sin envío, delivery externo (plan Tienda) o delivery FastPay (Tienda + Envíos).
  - Un pedido con delivery externo es un pedido con envío, pero no entra a la cola de repartidores ni al monitor.
  - En Ops, «Entregar con delivery externo» pide la empresa (Yango, PedidosYa u Otro) y, opcionalmente, el nombre y celular del conductor y el link de seguimiento. Después la tienda marca Enviado y Entregado.
  - El costo de envío es todo para la tienda; no hay ganancia para los repartidores de FastPay.
  - Seguimiento del cliente: muestra los estados y la empresa; no hay mapa en vivo y, si existe, aparece el link de seguimiento de la empresa.
- Lote a diseñar:
  - Web (`fastpay-web.pen`):
    - Administración: pestaña «Envíos» con el modo de envío y las zonas con precio.
    - Ops: pedido con delivery externo y diálogo «Entregar con delivery externo».
    - Ops (Tienda + Envíos): opción de delivery externo en el despacho.
    - Mi plan: «Activar repartidores FastPay» con la diferencia a pagar.
  - App (`fastpay-app.pen`):
    - Checkout con envío a domicilio pagado con QR.
    - Seguimiento «En camino con Yango».
- Pantallas:
  - `fastpay-web.pen`, página «V6 Delivery externo» (CfJrr):
    - `Administración, delivery con tu propio delivery` rvLBw: bloque «¿Quién lleva tus pedidos?» mKoQY.
    - `Ops, entregar con tu delivery` kj7kT.
    - `Ops, pedido en camino con tu delivery` S0bhFh.
    - `Ops, elegir quién lleva el pedido` FZbKz.
  - `fastpay-marketplace.pen`: `Mi plan, activar repartidores FastPay (computadora)` yCD7H.
  - `fastpay-app.pen`, «App clientes»:
    - `Checkout, envío con el delivery de la tienda` wHyvG.
    - `Seguimiento, en camino con el delivery de la tienda` f2hmP.
- Validador (2026-12-14): APROBADO CON OBSERVACIONES. Lo corregido:
  - El tablero de fondo de kj7kT ahora es el de la pollería.
  - La tienda se llama igual en todo el lote: Pollos Piloto, Sucursal Piloto.
  - El checkout muestra 20–35 min, el tiempo de la zona Cerca.
  - El pedido #83 tiene otra dirección, en la zona Media.
  - El checkout dice «Envío a domicilio».
  - El texto de ejemplo del link usa $piedra.
  - Se quitaron de f2hmP los restos de la encomienda.
- Notas:
  - La pestaña de Administración sigue llamándose «Delivery», como en W5, para no repetir el «Envíos» de la barra lateral.
  - En código, toda la fila de cada opción (radio) se puede tocar (≥44 px).
  - «Activar» en Administración y «Activar ahora» en Mi plan abren la misma tarjeta de pago.

### V6, paso a código (2026-12-14), rama feat/store-own-delivery
- Migración `20261231000800_store_own_delivery_v1`:
  - `tenant_platform_delivery_v1(tenant)`: la tienda tiene repartidores FastPay (producto DELIVERY activo).
  - `deliveries.carrier` (FASTPAY o STORE) y los datos del delivery propio: `store_carrier_name`, `store_driver`, `store_tracking_url` y `store_sent_at`.
  - Un envío nuevo de una tienda sin repartidores FastPay nace como STORE (trigger al insertar).
  - `flashdelivery_bundle_dispatchable_v1` nunca despacha un envío STORE a los repartidores.
  - `tenant_plan_payments.kind` (MONTH o UPGRADE). Un pago de mes puede tener 0 meses si es un UPGRADE: no mueve la fecha de pago.
- API:
  - `ops/store-delivery/orders/:id/send`: «Marcar en camino». Solo pedidos pagados con QR que no van junto con otro pedido y no tienen un repartidor FastPay asignado. El envío pasa a EN_ROUTE y el pedido a READY.
  - `PATCH ops/store-delivery/orders/:id`: cambia los datos del envío.
  - `ops/store-delivery/orders/:id/delivered`: el envío pasa a DELIVERED y el pedido a COMPLETED.
  - Público: `store-delivery/track/:token`.
  - El efectivo contra entrega exige repartidores FastPay, en el marketplace, en los servicios públicos y al cobrar.
  - Los envíos STORE no aparecen en el monitor ni en la asignación manual.
  - Ops muestra el pedido en camino con el delivery propio hasta que se marca entregado.
- Mi plan:
  - `upgrades` trae, por cada plan más caro, la diferencia por los días que quedan del mes ya pagado.
  - `payments` con `upgrade: true` cobra esa diferencia y el plan se activa al pagar.
- Desvíos:
  - **FZbKz:** en lugar de los dos radios, Ops muestra «Buscando repartidor» y el botón «Mejor envíalo con tu delivery», porque el despacho a FastPay es automático cuando el pedido está listo.
  - **Checkout:** la opción sigue diciendo «Delivery», porque la comparten todas las tiendas, y la nota dice «La tienda».
- Las 3 tiendas de producción tienen el producto DELIVERY activo, así que hoy ninguna cambia de comportamiento.
- Validador sección G (2026-12-14): APROBADO CON OBSERVACIONES. Corregido: la ayuda de Administración dice «Delivery», igual que el checkout; Mi plan dice «Desde el {fecha} pagas…»; Ops dice «ve el link de seguimiento de {empresa}»; se quitaron los colores de respaldo de los tokens. Sin probar todavía en el navegador ni en staging.

### V6, Mi plan contra yCD7H (2026-12-14), rama feat/admin-plan-repartidores
- `admin-plan.tsx` se ajustó a yCD7H (y a MbQhP en una columna):
  - dos columnas desde 1024 px: plan actual y «Tus pagos» a la izquierda (440), «Cambiar de plan» y la tarjeta a la derecha;
  - banda del plan actual en $tinta, chip verde, botón blanco «Pagar mi plan» con icono QR;
  - filas de plan sin borde, con «Tu plan» en $fondo y «Cambiar» / «Activar ahora» en $primario-suave;
  - «Tus pagos» en tarjeta, con el texto «{fecha}: Bs X, plan Y, pagado con QR.»;
  - botón «Pagar Bs X con QR y activar» de ancho completo y 48 px.
- «Activar» en Administración, Envíos, abre Mi plan con la misma tarjeta ya abierta (prop `openDrivers`), la del plan más barato que suma DELIVERY.
- Gating: el título «Activar repartidores FastPay» solo sale si el plan actual no tiene DELIVERY y el destino sí. Los productos de cada plan vienen en la API de Mi plan (`plans[].products`, de `platform_plans.products`). Con una API anterior sin ese dato, la tarjeta dice «Activar {plan}». Ya no se decide por el código COMPLETO.
- Desvíos (pendientes de decisión del usuario):
  - ~~**Productos por plan:** se leían de `/signup/plans`~~. Resuelto el 2026-12-14 (decisión del usuario): `seller-plan.service.ts` devuelve `products` en cada plan y Mi plan ya no llama a signup.
  - **«Cancelar»** bajo el botón de pago de la tarjeta: no está en yCD7H; es la única forma de cerrarla.
  - **«Activar ahora»** en $primario-texto en lugar de $rojo: $rojo sobre $primario-suave da 4.4:1 a 13 px.
  - **#c9cdd6** para el texto secundario sobre $tinta, fuera de tokens (igual que el .pen y que `admin-first-steps`). Propuesta: un token nuevo.
  - La barra superior con flecha no se programa: la sección vive en el shell de Administración.
- Validador (2026-12-14): APROBADO CON OBSERVACIONES en dos pasadas. Corregido: el error ya no se muestra dos veces; «Pago vencido» sigue en verde como antes. Sin probar en el navegador.

### V6, correcciones de la revisión (2026-12-15), rama fix/store-delivery-and-plans

- **Pedido adicional:** con el delivery de la tienda cada pedido sale en su propia entrega (antes se unían y no se podían enviar).
- **Subir de plan:** «Activar ahora» no cambia nada hasta que el QR se paga, y el QR abierto solo se reutiliza para el mismo plan. La migración `plan_upgrade_payment_dates_v1` corrige la regla que rechazaba todo pago de la diferencia.
- **Sin el producto Delivery:** Equipo no muestra «Repartidores», Sucursal no muestra «Efectivo al recibir» y la API responde 409 a ambos. Un encargado no ve Administración, porque allí solo gestiona repartidores.
- **Seguimiento:** los envíos con el delivery de la tienda muestran la empresa, el conductor y el link, sin GPS ni «Sin repartidor».
- **Seguimiento del cliente:** el conductor y el link que se agregan después aparecen en la siguiente actualización.
- **Plataforma:** «Delivery» se puede ofrecer sin el producto; la etiqueta dice «Con su propio delivery» o «Con repartidores FastPay».
- Desvío: el precio «Bs 100 más al mes» de rvLBw se calcula con los precios de los planes; si no se pueden leer, no se muestra.
- Desvío: el texto para el conductor (kj7kT) agrega la línea «Referencia: …» con la nota del cliente.
- Desvío: en la prueba gratis, el cambio de plan agrega «Se activa al confirmar y sigues con tu prueba gratis hasta el …».
- Validador (2026-12-15): APROBADO CON OBSERVACIONES. Corregido: leyenda del mapa y textos de la ubicación sin repartidores, foco al cancelar, mención de los repartidores en la prueba gratis y texto neutro si no se sabe quién entrega. rvLBw, kj7kT, S0bhFh y FZbKz siguen SIN VERIFICAR contra Pencil.
- Decisión del usuario (2026-12-15): la diferencia al subir de plan cubre todos los días ya pagados, también con varios meses por adelantado (antes, un mes como máximo). Desvío de yCD7H: el texto dice «por los días que ya tienes pagados», y con más de un mes la fila muestra «62 días» en lugar de «N de 31». «Primeros pasos» deja de decir «prueba gratis» después del primer pago.

### V6, comparación con Pencil (2026-12-16), rama design/sync-marketplace-delivery
- rvLBw, kj7kT, S0bhFh y FZbKz comparados con el código. Corregido:
  - kj7kT: diálogo de 520 px, «Para: …» en negrita de 16 px, botón «Copiar» con ícono y etiquetas «(opcional)» en el mismo tono;
  - S0bhFh: «Envío con tu delivery. En camino desde las HH:MM.» (la API de pedidos de Ops agrega `store.sentAt`) y botones con radio 12;
  - panel del pedido: muestra la dirección del cliente en los pedidos con envío (antes no salía);
  - rvLBw: 12 px entre opciones.
- Desvíos que siguen:
  - ~~el panel del pedido no tiene «Historial» ni los botones fijos abajo~~ (hecho el 2026-12-16, ver abajo);
  - el radio apagado usa $piedra y no #8A909C; «Activar» mide 44 px de alto;
  - FZbKz: sigue el desvío del despacho automático, ya anotado arriba.

### Panel del pedido en Ops: historial y botones fijos (2026-12-16), rama feat/ops-order-history
- Según S0bhFh (RRPSr y CM3Sv), para todos los tipos de pedido.
- API `GET /ops/orders/:id/history` (permiso `orders.read`, solo pedidos de la sucursal): junta las horas guardadas del pedido, sus pagos, su envío y su encomienda. No se inventa ningún paso.
- «Confirmado» no se repite si el pago lo confirmó en ese momento, y «Entregado» sale una sola vez.
- Los pasos de otro día llevan la fecha: «21/11, 18:04».
- Los botones quedan fijos abajo; si no entran en una fila, se apilan. El aviso «En camino con …» sube al inicio del panel.
- Estados sin pantalla en Pencil: «Cargando historial…» y «No pudimos cargar el historial.» con «Reintentar».
- Desvío: donde el diseño dice «Pedido recibido desde el menú», el historial y Devoluciones dicen «Pedido recibido desde la tienda en línea», porque sirve para todos los rubros (decisión del usuario, 2026-12-16).
- Desvío: los pagos en revisión o fallidos no tienen hora guardada, así que no salen en el historial; se ven en el recuadro «Pago».
- Desvío: el panel sigue sin los títulos «Cliente» y «Productos» ni la línea «Total pagado con QR»; el total está arriba, junto al número.
- Validador (2026-12-16): APROBADO CON OBSERVACIONES. Corregido: foco al reintentar y bajo la barra fija, espacio antes de la barra, horas alineadas y contraste de la acción apagada.
- 2026-12-17: en pantallas de 400 px de alto o menos (un celular de costado), la barra de botones deja de estar fija y va al final del panel, para no tapar el pedido.

## V7. Tienda de ropa con tarjetas (aprobado por el usuario), 2026-12-19
Pedido del usuario: fotos más pequeñas, tarjetas y más productos para mostrar el avance.
- `fastpay-web.pen`, página «V7 Tienda de ropa» (A91W1): `Ropa, inicio` aT6JE (1440) y `Ropa, inicio en celular` KRMHc (390).
- Portada clara de 280 px, categorías, 4 tarjetas por fila en computadora (foto de 340 px) y 2 en celular (foto de 208 px). 16 prendas de ejemplo en 4 categorías, con fotos de Unsplash.
- Cambia también el celular, solo con este estilo: se aparta de la regla «El celular no cambia» de W1b. La tienda de comida no cambia.
- Se activa con un estilo de tienda nuevo, `TARJETAS` (`tenant_branding.store_layout`), que cada negocio elige en Administración. Sin ramificar por rubro ni por negocio.
- Validador (2026-12-19): APROBADO CON OBSERVACIONES. Corregido después, sin volver a pasar el validador: «Seguir» con texto en celular, Pantalones, Shorts y faldas y «Mis pedidos» en celular, fotos de tres prendas, «Ver video» abajo a la izquierda, «Pago con QR» en celular y «Ver mi pedido» en las dos pantallas.
- Para el código: `tabular-nums`, foco visible, `aria-label` en cada «+», nombre accesible de cada color y categorías con desplazamiento a 360 px.

### V7, paso a código (2026-12-19), rama feat/store-cards-layout
- Migración 20261231001500: `store_layout` acepta `TARJETAS`. Los negocios existentes no cambian de estilo.
- `store-cards.tsx` (barra con buscador y pedido, fotos de la portada), variante `card` de `ProductRow`, bloque V7 en `store-page.module.css` y `order-design.module.css`.
- En computadora, la barra y las categorías quedan fijas al bajar, para tener siempre a mano «Ver mi pedido».
- La portada usa la foto del negocio; si no tiene, hasta tres fotos de productos de categorías distintas.
- Desvío: «desde» sale solo si los precios de la prenda varían, y «Seguir» solo si la tienda tiene En vivo.
- Desvío: los datos de ejemplo usan «Shorts» y «Faldas» por separado, para no cambiar el nombre de una categoría ya creada por la tienda.
- Desvío: «Mis pedidos» usa el componente que ya existía, y «Pago QR» conserva su texto.
- «Ver video» abre los videos de la tienda. La barra negra «Mira los productos en video» no sale con este estilo.
- Validador del código (2026-12-19): APROBADO CON OBSERVACIONES. Corregido en la rama fix/store-cards-details, sin volver a pasar el validador: categoría marcada en computadora, texto del buscador a 360 px, «Compartir» alineado, buscador fijo con y sin pedido, tamaños de letra de la portada, precio de la prenda agotada y nombres alineados en celular.
- En la misma rama, la hoja de la prenda: márgenes laterales en celular y foto más baja desde 640 px, para que se vean el color, la talla y el botón sin bajar.
- Aceptado: el ícono de volver es el ángulo que ya usa la app.

### V7b. «Mis pedidos» en la barra fija (aprobado por el usuario y en código), 2026-12-19
Pedido del usuario: entrar a «Mis pedidos» desde la barra que queda fija al bajar, al lado del buscador, como en `/tiendas`.
- Ropa (`TARJETAS`): junto al buscador en computadora (`Ropa, inicio` aT6JE, grupo W0SWL) y en celular (KRMHc, v2djw9 a 360 px). En celular la barra del buscador pasa a quedar fija, y «Compartir» baja junto a los datos de la tienda (MTciE).
- Los demás estilos no se rediseñan: va a la derecha de las categorías, que ya quedan fijas, en `Vitrina, inicio` hwGfK (dj3FS), `Mostrador, inicio` JnXqw (EIj3G) y en celular (`Comida, al bajar en celular` B4NtTK). En `Libreta, inicio` XRgqy va al final de la columna (wgkyG).
- Se aparta de «El celular no cambia» de W1b solo por este botón. La entrada del pie sigue, y las dos abren el mismo diálogo de la tienda.
- Validador: APROBADO CON OBSERVACIONES. Corregido después, sin volver a pasarlo: fondo blanco en las barras fijas, el mismo ícono en el pie y borde derecho alineado.
- Para el código: solo las categorías se desplazan y el botón queda quieto; el buscador se encoge a 1024 px; `aria-label` «Mis pedidos»; `scroll-margin-top` de 132 px (ropa) y 64 px (comida) en celular; en ropa con el celular de costado queda fijo solo el buscador con «Mis pedidos»; tiendas con una sola categoría muestran igual la barra; en Libreta la lista larga se desplaza sin esconder el botón.
- Código en la rama feat/store-orders-in-bar. Validador del código: APROBADO CON OBSERVACIONES; corregido después, sin volver a pasarlo: salto y categoría marcada con el celular de costado y en iPhone con muesca, y barra de desplazamiento visible en Libreta.

### V7c. «Ver mi pedido» abajo también en computadora, 2026-12-19
Pedido del usuario: en la tienda de ropa, y en cualquier otra, la misma barra flotante del pedido que ya tiene la tienda de pollos.
- `Ropa, inicio` aT6JE: el botón rojo de arriba pasa a la barra de abajo (fFgbC), para no repetir el mismo botón. Es el componente que ya usan `VITRINA` y todos los estilos en celular.
- `MOSTRADOR` y `LIBRETA` en computadora no la llevan: ya muestran el pedido completo y fijo a la derecha, con «Continuar al pago».

## Lote MAPA: punto arrastrable en «Ubicación de la sucursal» (2026-12-21)

- `Administración, sucursal` (r53Gm), sección `Ubicación` (He3Zb):
  - texto de ayuda: «Arrastra el punto hasta la puerta de salida o toca el lugar en el mapa»;
  - «Mover el punto» pasa a «Usar mi ubicación»;
  - el punto de la tienda mide 44 px con radio 12;
  - mapa de maqueta en #E8ECE4.
- Estados que no se dibujaron: al arrastrar y con el punto fuera de la vista se usan los de la app de clientes (WAE5d, Wa8Ng y W9Vcs, en design/app/PLAN.md). Al arrastrar, «Guardar ubicación» queda desactivado. «Dirección completa» no se rellena sola: la escribe la tienda.
- Término: en Administración se dice «punto»; en la app de clientes, «marca».
- Validador: APROBADO CON OBSERVACIONES. Se corrigieron el radio, el color del mapa y el largo de línea de la ayuda.

## W2. El cobro en efectivo solo en Caja (2026-12-26)

Decisión del usuario en el ciclo de pruebas de Boutique Lisbeth: el dinero entra en la caja física, así que quien prepara los pedidos no cobra.

- La tarjeta del pedido en Pedidos ya no tiene «Cobrar en efectivo». Muestra «Falta el pago. Se cobra en Caja.» a todos, y a quien puede cobrar le agrega «Cobrar en Caja», que abre Caja con ese pedido elegido.
- El cobro sigue igual en Caja: «Por cobrar», «Revisar cobro» y la misma ventana.
- Desvío: cambio chico sobre la pantalla W2 aprobada, sin lote nuevo en Pencil; el aviso usa los tokens de la tarjeta.
## W2b. Caja rediseñada (2026-12-26), por aprobar

Página «W2b Caja» (CVr5G). Guía: Square POS (grilla y carrito en vivo), Shopify POS (sesión con fondo y cierre ciego), Loyverse (resumen del turno).

- `Caja, por cobrar` w51WWY: encabezado con fondo de cambio y «Cerrar caja», cuatro cifras del día («Por revisar» solo si hay algo), pestañas, lista y detalle con «Cobrar con QR» y «Cobrar en efectivo», «Movimientos de hoy».
- `Caja, nueva venta` uB9oW: buscador, categorías, grilla de productos y carrito fijo con cantidades y total.
- `Caja, cerrar caja, contar` i7bFQ: conteo ciego; el esperado se ve después.
- `Caja, cerrar caja, resultado` oPucG: fondo, efectivo, debería haber, contado y diferencia; explicación obligatoria si no coincide.
- `Caja, por cobrar, 1024` R0aXM.
- Fuera del lote: ingresos y retiros de efectivo (falta API). La franja muestra el nombre del componente.

### Notas de validación
- 2026-12-26: APROBADO CON OBSERVACIONES. Corregido: chips de categoría a 44 px, texto de la cifra a 1024 («Fondo y efectivo»), mismo orden de botones de cobro en las dos pestañas (QR a la izquierda, efectivo principal a la derecha, sin monto en la etiqueta), «Cerrar caja» igual en todo el flujo, hora con ancho fijo en «Movimientos de hoy». Queda: espacio libre en el detalle a 1440 (botones anclados abajo).

### W2b, paso a código (2026-12-26)
- Aprobado por el usuario el 2026-12-26 (las 5 pantallas).
- Código: `ops-caja-summary.tsx` (encabezado, cifras, pagos por revisar), `ops-caja-close-dialog.tsx` (cierre en dos pasos, conteo ciego), pestañas en `ops-orders-client.tsx`, `ops-cash-workbench.tsx` y `ops-pos-checkout.tsx` con el nuevo estilo. Se quitaron `ops-cash-panel.tsx` y `ops-cash-closing.tsx`.
- Desvío: no se muestra el fondo de cambio. El cierre de la API compara solo el efectivo de las ventas y no guarda el fondo; el conteo pide dejarlo aparte.
- Desvío: sin «Movimientos de hoy». La API no lista los cobros del día uno por uno.
- Desvío: sin «Cobrar con QR» en «Por cobrar». El QR de caja solo sirve para las ventas de mostrador; un pedido en línea se paga con QR desde el enlace del cliente.
- Desvío: el resumen es solo del día; ya no se consulta otra fecha desde Caja.
- Desvío: «Nueva venta» conserva su flujo (revisar pedido, modalidad, nombre) dentro del nuevo diseño; el carrito no cobra directo desde la grilla.

## I1. Inventario (2026-12-26)

Pedido del ciclo de pruebas de Boutique Lisbeth: el stock no bajaba porque ningún producto tenía cantidad, y solo se podía poner en «Tallas y colores». Página «I1 Inventario» (AoEON).

- `Inventario, productos con stock` L8sTZW: columna Stock (unidades, «Quedan pocas», «Agotado», «Sin control de stock»), filtros «Quedan pocas» y «Agotadas», y en «⋯» las opciones «Ajustar stock» y «Movimientos de stock».
- `Inventario, ajustar stock` P1YRCi: «Entró mercadería» suma, «Corregir conteo» reemplaza, «Merma o daño» resta; muestra «Quedará en» y una nota opcional.
- `Inventario, nuevo producto con stock` jbyFN: «Controlar stock» y «Unidades que tienes hoy». Las prendas con tallas siguen en «Tallas y colores».
- `Inventario, movimientos de stock` GScWf: fecha, qué pasó, cambio y lo que queda.
- «Quedan pocas» es 3 unidades o menos, igual para todos los productos.

### Notas de validación
- 2026-12-26: RECHAZADO por un fallo y corregido: el texto de «Controlar stock» chocaba con el interruptor (jbyFN). Además: un solo texto para la reserva («Cada pedido aparta sus unidades») y «Pedido #91, cobró Carla R.» en el historial.

### I1, paso a código (2026-12-26)
- Aprobado por el usuario el 2026-12-26 (las 4 pantallas).
- API: tabla `stock_movements` (migración 20261231002700). Los movimientos de pedidos los escribe un trigger sobre `stock_reservations`; los ajustes, el alta con stock y «Tallas y colores» los escribe la API. Rutas `POST products/:id/stock` y `GET products/:id/stock-movements`.
- Código: `admin-product-stock.tsx` (ajustar y movimientos), columna y filtros en `admin-products-section.tsx`, stock inicial en `admin-product-lifecycle.tsx`.
- Estados que no se dibujaron y se programaron: la etiqueta del campo cambia según el tipo («Unidades que contaste», «Unidades perdidas»); aviso «No puedes restar más de las N unidades que tienes»; «Dejar de controlar stock»; historial vacío; «Pedido sin pagar» cuando una reserva vence; en una prenda con tallas, «Ajustar stock» abre «Tallas y colores».
- Desvío: el ajuste y el historial se abren como paneles sobre la lista, igual que «Editar» y «Nuevo producto» hoy, y no como ventana con velo ni panel lateral.
- Desvío: en el historial, «Venta en Caja» dice «vendió Carla R.»: es quien hizo la venta de mostrador; no se guarda quién cobró.
- Desvío: «Controlar stock» es una casilla, como «Disponible para nuevos pedidos» en el mismo formulario, y no un interruptor.
- Validación del código 2026-12-26: APROBADO CON OBSERVACIONES. Corregido: «vendió» en vez de «cobró», sin coma suelta en el detalle, `aria-invalid` y ayuda en «Unidades que tienes hoy», regla `.num` repetida.

## R1. Ventas en Caja (2026-12-26)

Pedido del ciclo de pruebas de Boutique Lisbeth: un listado de ventas con reporte, que diga si se pagó con QR o efectivo y si fue en el local o por delivery. Página «R1 Ventas» (gHzAf).

- `Caja, ventas de hoy` Y0YvNg, `Caja, ventas del mes con filtro` rEy5x, `Caja, ventas, sin ventas` dXeq7 y `Caja, ventas, 1024` ZAoOO.
- Solo entran pedidos con el pago confirmado, por el día en que se pagaron.
- El total incluye el envío; lo devuelto se muestra aparte y no resta.
- El efectivo del repartidor se ve en el reporte, pero no suma al efectivo esperado de la caja.
- Decisión del usuario: las pestañas de Caja quedan debajo del título en las tres secciones, y las cifras del día debajo. Cambia w51WWY, uB9oW y R0aXM.

### Notas de validación
- 2026-12-26: APROBADO CON OBSERVACIONES. Corregido: fuente `$font`, envío visible en la venta con devolución, nota en dos líneas, periodo junto al total, «Hora» en la vista de un día, fecha elegida en `$tinta`.

### R1, paso a código (2026-12-26)
- Aprobado por el usuario el 2026-12-26 (las 4 pantallas y las pestañas arriba).
- API: `GET ops/payments/sales` (`sales-report.service.ts`), permiso `payments.read`, sin migración. Periodo de un año como máximo, 50 ventas por página y hasta 10 000 en el archivo.
- Código: `ops-caja-sales.tsx` y `lib/xlsx.ts`. La descarga es .xlsx y no CSV: Excel en español abre un CSV con comas en una sola columna.
- Estados que no se dibujaron: «Ver más ventas», elegir fechas (Desde y Hasta), «No hay ventas con estos filtros», error con «Reintentar» y «Cancelado, falta devolver».
- Orígenes que no se dibujaron: «Mesa» y «Solicitud de envío»; el filtro los ofrece solo si la tienda usa esos servicios.
- Desvío: sin «Fondo de cambio» en el encabezado; la API no lo guarda (ver W2b).
- Desvío: los filtros son los selectores del sistema.
- Celular (sin pantalla en Pencil): cada venta es una ficha con número y total, pago y entrega, y origen y hora.
- Validación del código 2026-12-26: APROBADO CON OBSERVACIONES. Corregido: avisos junto a su botón, fichas en el celular, foco conservado, aviso de cierre sobre las pestañas, total en una línea y error de fechas unido a los campos.

### Cierre de caja con efectivo del repartidor (2026-12-26)
- Decisión del usuario: el efectivo que cobra el repartidor no bloquea «Cerrar caja». La API lo separa como `DRIVER_CASH`; no entra en el efectivo esperado y sí en «Ventas de hoy», igual que en la pestaña «Ventas».

## CV1. Comprobante de venta (2026-12-26), aprobado por el usuario

Pedido del ciclo de pruebas de Boutique Lisbeth: un comprobante con los datos de la empresa y el detalle de la venta. Página «CV1 Comprobante de venta» (vPZoC).

- Documentos: rollo de 80 mm jzH2d, rollo con devolución KfAdi y hoja carta aJ56c. Se imprimen en negro.
- Pantallas: `Administración, comprobante` H1nZ9y, `Administración, comprobante, faltan datos` t22uFi, `Caja, venta cobrada` pBoDZ y `Caja, ventas, ver comprobante` az1Gz.
- Alta de la tienda, en `fastpay-marketplace.pen`: Tsofy (celular) e IQA4D (computadora), con razón social y NIT.
- Decisión del usuario: todas las tiendas tienen NIT, así que razón social y NIT son obligatorios.
- Se llama «Comprobante de venta» y dice «Este documento no es una factura». La factura fiscal necesita un sistema autorizado por Impuestos y queda para otra etapa. Un contador revisa la leyenda.
- Solo ventas pagadas. Número correlativo por sucursal. Guarda una copia de los datos de la tienda: los emitidos no cambian. Una devolución se marca, no se borra.

### Notas de validación
- 2026-12-26: RECHAZADO y corregido: hoja carta en negro, otra venta para el rollo con devolución, precio del pantalón (Bs 40), cifras del día en Caja, titular del alta, mensaje vacío en la vista previa y alto de H1nZ9y. También: total después de la devolución, pestañas completas de Administración y un solo título «Vista previa».
- 2026-12-26, segunda revisión: APROBADO CON OBSERVACIONES. Corregido: «Total después de la devolución» y la barra lateral de la cajera sin Administración.
- Sin dibujar, se resuelven en el código: rollo con envío, nombres y precios largos, panel de una venta devuelta y error al imprimir.

### CV1, paso a código (2026-12-26), rama feat/sales-receipt
- Migración 20261231002900: `tenant_receipt_settings`, `branch_receipt_counters`, `sale_receipts`, y razón social y NIT en `seller_signups`.
- API: `GET/PUT ops/payments/receipt-settings` (guardar, solo ADMIN) y `GET/POST ops/payments/sales/:orderId/receipt`. Emitir dos veces devuelve el mismo comprobante. El monto en letras lo escribe la API.
- Código: `sale-receipt.tsx` (documento, impresión, venta cobrada y panel), `sale-receipt-pdf.ts` y `lib/receipt-pdf.ts` (PDF sin librerías), `admin-receipt.tsx`, alta en `seller-signup.tsx`.
- El número se asigna al imprimir o descargar por primera vez, no al cobrar. El PDF siempre es hoja carta; al imprimir se usa el formato de la tienda.
- Un pedido cancelado sin comprobante ya no lo puede emitir. Una solicitud de envío no lleva comprobante.
- Estados que no se dibujaron: panel de una venta sin emitir (pide los datos del cliente), pedido cancelado sin devolver, cajero sin acceso para completar los datos, logo en gris, varias hojas en carta.
- Desvío: el PDF usa Helvetica, la fuente que trae todo lector, y recuadros rectos.
- Desvío: el panel dice «emitido el 26/12/2026, 17:25» en vez de «hoy a las».
- Privacidad: al eliminar la cuenta del comprador se borran su nombre y su documento de los comprobantes. El texto cambió a la versión 2026-12-27.
- Validación del código: RECHAZADO por 5 fallos, corregidos (foco del panel al reintentar, foco al confirmar el cobro, contraste de los ejemplos, «Reintentar» en Administración y aviso del NIT incompleto).
- Desvío: en Administración, la vista previa de la hoja carta es una miniatura, no se lee.

### CV2. El comprobante para quien compra en línea (2026-12-26), aprobado por el usuario
- En `design/app/fastpay-app.pen`, página «App clientes»: `Seguimiento, con comprobante` G8LoFX, `Comprobante, tus datos` n8VCk y `Comprobante, listo para descargar` m0oH09.
- La fila aparece solo con el pedido pagado y si la tienda completó su razón social y NIT. Si el comprobante ya existe, se abre directo.
- El nombre viene del pedido y se puede cambiar antes de crearlo; el CI o NIT empieza vacío. Después no cambian. Usa la misma numeración que Caja.
- El enlace de seguimiento no pide ingreso: quien lo tenga puede ver o crear el comprobante. Las pantallas lo avisan.
- Validación del diseño: APROBADO CON OBSERVACIONES; corregidos el número repetido, el espacio bajo el logo y los avisos.
- Código: `track/[trackingToken]/comprobante`, API `GET/POST orders/track/:trackingToken/receipt`. El documento pasó a `app/_shared` para que lo usen la tienda y Caja.
- Desvío: la fila va debajo de la caja del pedido, con borde, porque en el código esa caja es gris.
- Desvío: la app instalada no guarda archivos. En iPhone se comparte el PDF; en Android se copia el enlace para abrirlo en el navegador.
- Estados sin dibujar: cargando, error con «Reintentar», creando, tienda sin datos, pedido cancelado y comprobante con devolución (usa el recuadro de KfAdi).
- Validación del código: APROBADO CON OBSERVACIONES. Corregidos el error de red en inglés, el tamaño de la ayuda, el foco de «Reintentar» y el PDF preparado antes de compartir. Falta probar en un iPhone y un Android reales.
- Privacidad: el texto dice quién ve el comprobante. Versión 2026-12-28.

## T4. Tienda y prenda (2026-12-28), aprobado por el usuario
Pedido del usuario: trabajo más profesional de UX/UI en todas las pantallas; este es el lote 2.
Página «T4 Tienda y prenda» (hP6OS) de `fastpay-web.pen`:

| Pantalla | Nodo |
|---|---|
| Tienda con pocas prendas (computadora) | d69kxx |
| Tienda con pocas prendas (celular) | xgr63 |
| Prenda con tallas (computadora) | lpCqu |
| Prenda sin tallas (celular) | JDXOm |

Problemas de hoy: con pocas prendas, cada categoría deja casi toda la fila vacía; una prenda sin tallas no se puede abrir.

Reglas (estilo `TARJETAS`):
- Con menos de 9 productos, una sola cuadrícula «Todos los productos». Las categorías filtran, con «Todo» primero, y el título pasa a ser el de la categoría. Con 9 o más sigue V7 (aT6JE, KRMHc).
- Tarjetas del tamaño de V7: 4 por fila y foto de 340 px en computadora; 2 por fila en celular, con foto de 232 px. No se estiran si hay menos.
- Sin foto de portada, portada compacta, sin repetir las fotos de los productos. Con foto, sigue V7.
- Tocar la foto o el nombre abre siempre la prenda. «+» agrega directo; si hay que elegir talla o color, abre la prenda.
- «Compartir prenda» copia un enlace que abre la tienda con esa prenda. Avisa «Enlace copiado».
- «Entrega y pago» sale de los datos de la sucursal: solo muestra lo que la sucursal ofrece.
- Los productos sin tallas en computadora usan la misma ventana, sin los bloques de color y talla.
- Ventana: en pantallas bajas se desplaza el contenido y «Agregar al pedido» queda fijo. Se cierra con Escape y el foco vuelve a la tarjeta. Precios con `tabular-nums`.
- El pie «Mis pedidos» es el que ya está en producción.
- Colores fuera de los tokens: muestras de color de las prendas (los pone la tienda) y velo #141820 sobre fotos y detrás de la ventana.
- Las fotos se mezclan («multiply») con `$fondo`. Una foto con fondo gris propio se ve algo más oscura.
- «Jean mom fit» es un ejemplo (V1); las otras tres prendas y sus fotos son de la tienda.

### Notas de validación
- Validador (2026-12-28): APROBADO CON OBSERVACIONES. Corregido después, sin volver a pasarlo: foto de 340 px, el jean en la tienda de atrás, botones sobre la foto como en fiVZb, 6 datos en filas completas, «Envío en 15–30 min» y este registro.
- Paso a código (2026-12-28), rama `feat/store-and-garment`. Validador: APROBADO CON OBSERVACIONES, con 4 FAIL ya corregidos y revisados en el navegador, sin volver a pasarlo: Escape en la guía de tallas cierra solo la guía, fotos centradas en la tarjeta, precio en una línea a 360 px y margen de las miniaturas en tablet. También: foco visible en la galería, 5 tallas por fila en computadora y aviso si no se puede copiar el enlace.
- Desvíos: «Volver» usa el ángulo de los iconos de la app. Con el celular de costado, el nombre queda debajo de la foto y se llega desplazando.
- Sin probar: hoja de compartir en iPhone y Android reales.

## T5. Carrito, pago y seguimiento, aprobado por el usuario el 2026-12-28
Lote 3 del trabajo de UX/UI. Página «T5 Carrito, pago y seguimiento» (Wc06S) de `fastpay-web.pen`:

| Pantalla | Nodo |
|---|---|
| Carrito (computadora / celular) | IEXVn / b7C8B |
| Confirmar pedido (computadora / celular) | gWo3J / DrpXG |
| Pago QR (computadora / celular) | yc6So / GB5Qf |
| Seguimiento (computadora / celular) | GahaN / w5w9c |

Problemas de hoy: en computadora, el pago es una ventana angosta que no muestra qué se compra y el seguimiento es una columna de celular; el QR explica lo mismo en celular y en computadora, aunque en el celular no se puede escanear la propia pantalla; la entrega se llama de formas distintas según la pantalla.

Reglas:
- **Carrito:** foto de 88 × 108 px con `$fondo`; cantidad y «Quitar» en la misma fila. «Quitar» es un ícono con nombre accesible. «¿Algo más?» muestra hasta 4 productos disponibles que no están en el pedido; si hay que elegir talla, «+» abre la prenda. En comida sigue con guarniciones, bebidas y jugos.
- **Confirmar pedido:** en computadora, formulario a la izquierda y resumen fijo a la derecha; el formulario se desplaza. En celular, una columna con el botón fijo abajo. «Cambiar» vuelve al carrito. Solo se muestran las formas de entrega y de pago que la sucursal ofrece.
- **Pago QR:** en computadora se escanea con el celular. En celular, «Guardar QR» es el botón principal y el paso 1 ofrece también la captura de pantalla. Requisito del paso a código: que el QR se pueda guardar o compartir en las apps de Android y iPhone (hoy es una descarga del navegador), con un mensaje si falla. La barra de vencimiento necesita la vigencia total; sin ella, solo la cuenta regresiva.
- **Seguimiento:** en computadora, dos columnas: mapa y entrega, y estado y pedido. Sin mapa (retiro, encomienda o delivery de la tienda), una sola columna centrada.
- Mismo nombre en todo el recorrido: «Envío a domicilio», «Retiro en la tienda», «Retiro programado», «En el local» y «Envío a otra ciudad».
- Con efectivo, el seguimiento dice «Pagas Bs 78 en efectivo al repartidor» en lugar de «Total pagado con QR».
- El aviso bajo el botón depende del pago: con QR, «No se cobra nada hasta que pagues el QR.»; con efectivo, «Pagas Bs 78 al recibir.».
- Bajo la dirección se conservan la zona, «Mínimo de productos» y «Se suma a tu envío anterior». Si no se llega al mínimo, se dice cuánto falta.
- La línea de envío del carrito: «Envío desde Bs 3», «Envío gratis» o «Envío» si no hay tarifa; no aparece si la sucursal no hace envíos.
- «Total pagado con QR» solo si se pagó con QR. «Llega en unos N minutos» solo con ruta; sin ella, el mensaje del estado, como hoy.
- A 360 px, los pasos del seguimiento miden lo que su texto y la banda reduce su margen, sin bajar de 12 px.
- «Comprobante de venta» va dentro de la tarjeta del pedido, con `$fondo`; en CV2 (G8LoFX) era una tarjeta aparte.
- Se conserva todo lo que ya existe y no está dibujado: **código de entrega**, «Envío por {flota}», nota del pedido, descuento, «Volver al pedido», «Hacer pedido adicional», mesas y reservas, otra ciudad, salsas, promociones por WhatsApp, código de recuperación, QR vencido y por revisar, devoluciones, comprobantes, «Seguir la tienda» y ubicación sin actualizar.
- Datos de ejemplo: pedido #84, Ana Gutiérrez, dirección, envío de Bs 3, Carlos, placa y QR (no se puede escanear).
- Colores fuera de los tokens: velo #141820, borde de campos #8A909C (el de los demás campos de la app), paso pendiente #FFFFFF55 y dibujo del mapa (el real es Google Maps).

### Notas de validación
- Validador (2026-12-28): APROBADO CON OBSERVACIONES. Corregidos después, sin volver a pasarlo: los 3 FAIL (promesa de guardar en la galería, «Programar retiro», pasos a 360 px) y las observaciones, en el dibujo o en estas reglas.

### Paso a código (2026-12-28)
- Carrito: `order-cart.tsx` y `cart-suggestions.ts`. Confirmar: `checkout-panel.tsx`, `checkout-mode-selector.tsx`, `checkout-contact.tsx` y `delivery-quote-summary.tsx`. QR: `order-confirmation.tsx`, `qr-payment-panel.tsx`, `qr-countdown.tsx` y `lib/save-qr.ts`. Seguimiento: `tracking-page-client.tsx`; sus estilos van dentro de `.track` porque el comprobante usa el mismo módulo.
- Las palabras del QR dependen del dispositivo (`pointer: fine` y 900 px o más), no solo del ancho: una tableta tampoco puede escanear su propia pantalla.
- La dirección encontrada solo se repite bajo el campo si dice algo distinto: un punto del mapa, una ubicación aproximada u otra dirección.
- Con el carrito vacío no hay totales ni botón. Al quitar un producto, el foco pasa al título.
- Desvío: «Ver resumen» sigue en la pantalla del QR; no está dibujado, pero es la única forma de ver allí los productos.
- Desvío: el botón «Ampliar mapa» del celular se conserva.
- «Guardar QR» en las apps usa los plugins Share y Filesystem, y necesita una versión nueva de la app. En las versiones instaladas se pide tomar una captura de pantalla. Falta probarlo en teléfonos reales.
- Revisado en el navegador con datos simulados a 1920, 1440, 1024, 390 y 360 px: sin desbordes, textos de menos de 12 px, toques de menos de 44 px ni errores. También Escape, foco, carrito vacío, QR vencido y comprobante. El mapa real no se carga en esta prueba.
- El comprobante usa los mismos nombres de entrega que el resto del recorrido. Ventas de Caja conserva los suyos («Delivery», «Encomienda»).
- En comida con envío, el campo se llama «Referencia o indicaciones (opcional)»: es el único lugar para pedir algo a la cocina.
- Validador sobre el código (2026-12-28): APROBADO CON OBSERVACIONES. Corregidos después, sin volver a pasarlo: los 4 FAIL (fotos cortadas, envío gratis a otra ciudad mostrado como retiro, aviso de dirección cuando faltan nombre o celular, nombres distintos) y las observaciones de dinero, tildes, pasos a 360 px, aviso del QR y consulta del pago en efectivo.
- Se dejan: «¿Cómo pagas?» queda más abajo a 1440 × 900 (el botón dice con qué se paga) y el ícono de volver de Confirmar.

## T6. Búsqueda, en vivo y subastas, aprobado por el usuario el 2026-12-28
Lote 4 del trabajo de UX/UI. Página «T6 Búsqueda, en vivo y subastas» (X6oFy) de `fastpay-web.pen`:

| Pantalla | Nodo |
|---|---|
| Buscar (computadora / celular) | fEaAa / qFCK0 |
| Buscar, sin resultados (celular) | Q3cOd |
| En vivo y subastas (computadora / celular) | B0LjpW / A5jGo |
| En vivo, sin vivos ahora (celular) | f0bA6 |
| En vivo, Lo quiero (computadora / celular) | H545Uz / yYaJN |
| Subasta, vas ganando (computadora) | tQYyZ |
| Subasta, te superaron (celular) | oSzo5 |
| Subasta ganada (celular) | S57o2K |

Problemas de hoy: la búsqueda no muestra las tiendas encontradas, y tocar un producto abre la tienda y no el producto; sin resultados no hay por dónde seguir. «En vivo y subastas» queda en blanco si no hay vivos. En el vivo del celular, la subasta, la prenda, el chat y los productos se apilan y tapan el video. Nada avisa a quien fue superado en una subasta.

Reglas:
- **Buscar:** muestra las tiendas y los vivos que coinciden, y los productos. Un producto abre la tienda con ese producto (`?producto=`). Mismos nombres de entrega que en T5. «Desde Bs» solo si el producto tiene varios precios.
- **Sin resultados:** rubros con tiendas y las tiendas de FastPay.
- **En vivo y subastas:** un vivo ocupa el lugar grande; con varios, van en cuadrícula. Las secciones vacías no se muestran. «Avisarme» solo aparece donde el teléfono permite avisos; donde no, «Ver el vivo» abre la página del vivo programado, que es donde aparece el video; el texto «te mandamos un aviso» se oculta también. Una subasta en curso siempre es de una tienda que está al aire.
- **Durante el vivo:** una sola tarjeta a la vez. Una subasta en curso, o ganada sin pagar, va antes que la prenda en pantalla; la prenda sigue en «Productos». Un apartado sin pagar se ve siempre, con su tiempo.
- En el celular, los productos se abren con el botón «N productos», junto al mensaje. En computadora van en una fila bajo el video.
- **Lo quiero:** la talla se elige en la tarjeta. Los datos se piden después, solo la primera vez. Si hay color, se elige en la misma ventana que hoy. Los minutos del apartado son los que puso la tienda. «Quedan N» es de la talla elegida; sin talla, del modelo. Una talla agotada lo dice con texto y en su nombre accesible, no solo con el gris.
- **Subasta:** precio y tiempo grandes, tres montos y «Otro», que abre el campo para escribir el monto. Los montos salen de la puja mínima y del incremento. Quien va ganando ve un botón suave, para no pujar contra sí mismo sin querer. Con montos de cinco cifras a 360 px, los botones van en dos filas de dos. Las pujas muestran solo el primer nombre, como hoy.
- **Pantallas bajas o con el teclado abierto:** primero se oculta el chat, después el producto de la tarjeta se reduce a una línea y al final la tarjeta se desplaza. El precio, el tiempo y el botón quedan siempre a la vista.
- El título del vivo no se ve en el celular; se conserva para lectores de pantalla.
- «Te superaron» aparece cuando la puja más alta deja de ser la propia. Se anuncia a lectores de pantalla. Es un aviso en pantalla, no una notificación.
- **Subasta ganada:** la fecha límite sale de `paymentDeadline`. El botón abre la pantalla del QR de T5.
- Se conserva lo que no está dibujado: vivo programado y terminado, TikTok, chat cerrado, ingresar para pujar o comentar, mensajes nuevos, apartados (vencido, pagado, varias prendas, envío a otra ciudad), subasta sin pujas, perdida, pagada o con el plazo vencido, y las últimas pujas en el celular.
- Datos de ejemplo: precios, tallas, personas mirando, pujas, el pedido #91 y las tiendas marcadas «(ejemplo)».
- Colores fuera de los tokens: velos #141820 sobre el video.

Necesita la API:
- los próximos vivos en `/api/v1/live/marketplace` (hoy solo devuelve los que están al aire);
- saber si un producto tiene varios precios en la búsqueda;
- saber si la puja más alta es de la persona (hoy solo lo recuerda la pestaña que pujó).

### Notas de validación
- Validador (2026-12-28): APROBADO CON OBSERVACIONES. Corregidos después, sin volver a pasarlo: los 4 FAIL (subastas de tiendas que no están al aire, «Próximos vivos» llevaba a un lugar sin video, contraste del encabezado sobre el video, productos con nombre o precio distinto entre pantallas) y las observaciones, en el dibujo o en estas reglas.
- Sin dibujar: varios vivos en cuadrícula, «Otro» abierto, filtros abiertos y apartado con tiempo.

### Paso a código (2026-12-28)
- Código en `apps/customer/app/(tienda)/components`: `marketplace-browse`, `marketplace-pages`, `marketplace-shared`, `live-client`, `live-auction`, `live-hold` y `live-qr-payment`.
- API: `upcoming` en `/live/marketplace` y `priceFrom` en `/catalog/search`. Sin migraciones.
- Desvío: la API no dice si la puja más alta es de la persona. El navegador recuerda la última puja propia, así que en otro teléfono no salen «Vas ganando» ni «Te superaron». El ganador lo decide siempre el servidor.
- Desvío: «Últimas pujas» va plegada en el celular y no sale en computadoras de menos de 820 px de alto.
- Desvío: quien ya dio sus datos aparta con un toque. La ventana solo se abre si faltan los datos o hay que elegir color.
- Desvío: el chat dice «Pregunta algo» también en computadora.
- Desvío: entre 1024 y 1239 px la fila bajo el video muestra dos productos.
- Los montos de puja van en dos filas de dos cuando no entran en una: cinco cifras o centavos, en cualquier ancho.
- El apartado propio, pagado o vencido durante una subasta, se ve 2 minutos.
- Validador sobre el código: APROBADO CON OBSERVACIONES, 5 FAIL corregidos después y comprobados en el navegador, sin volver a pasarlo: confirmación del apartado pagado durante una subasta, fila de la subasta a 360 px, fotos cortadas en los productos del vivo, botón de pagar siempre a la vista y montos de cinco cifras. También «Reintentar» en la búsqueda y la frase de entrega del apartado.
- Probado con la API simulada a 360, 390, 1024, 1440 y 1920 px. Las dos consultas se corrieron en la base de staging, solo leyendo.
- Sin probar: e2e (necesitan staging), pago QR real, video real detrás del encabezado y «Avisarme» dentro de la app.

## T7. Ops y Caja, aprobado por el usuario el 2026-12-28

Lote 5 del rediseño. En `fastpay-web.pen`, página «T7 Ops y Caja» (z2lzdR).

- Pedidos: `Ops, pedidos` Y7mCX, `Ops, pedido abierto` zMWzf, `Ops, pedidos, 1024` ou2VD, `Ops, pedidos, celular` JJXML, `Ops, pedido abierto, celular` yxhrX y `Ops, sin pedidos, celular` FjF8e.
- Caja: `Caja, por cobrar` r1cMe, `Caja, nueva venta` BjLxS, `Caja, elegir talla` u03Yo, `Caja, cobrar en efectivo` EEBA5, `Caja, cobrar con QR` yDd0C, `Caja, nueva venta, celular` F8HSo, `Caja, venta, celular` LJQzT y `Caja, cobrar en efectivo, celular` L9xpR.

Qué cambia:
- La tarjeta del pedido vuelve a lo dibujado en W2 (número, espera, pago en una etiqueta y un botón) y suma la foto y la talla de cada prenda.
- Por debajo de 1280 px se ve un estado a la vez, con contadores y un aviso del pedido más atrasado.
- En el celular, las secciones van en una barra inferior.
- «Nueva venta» cobra directo desde la venta: ya no pasa por «Revisar pedido» y «Crear pedido». La talla se elige con botones que dicen cuántas quedan.
- El efectivo se confirma en un paso, con el cambio a la vista y montos rápidos. La misma ventana sirve para «Por cobrar» y «Nueva venta».
- Las cifras del día se ven en «Por cobrar» y no en «Nueva venta».

Reglas para lo que no se dibujó:
- La barra del celular sale de los permisos: caben tres secciones y el resto va en «Más». «Mensajes» se conserva en la franja y en «Más» cuando el asistente está activo.
- En «Nueva venta», la modalidad se muestra solo si la tienda atiende en el local, y el teléfono para el QR solo si el proveedor lo pide.
- El QR en el celular es la misma ventana a pantalla completa. La X hace lo mismo que «Dejar por cobrar». Si el QR vence o falla, la ventana lo dice y ofrece «Generar otro QR» y «Cobrar en efectivo».
- «Confirmar» queda desactivado hasta que el efectivo cubra el total, y el aviso dice cuánto falta.
- El aviso de atraso está siempre visible por debajo de 1280 px. Con varios atrasados muestra el más antiguo y cuántos hay.
- «Por cobrar» ordena del más antiguo al más nuevo. En el celular, la lista abre el detalle a pantalla completa.
- Caja a 1024 px: productos en dos columnas y la venta fija a la derecha.
- Una tarjeta muestra hasta tres productos y luego «Y N productos más». Una ficha sin pedidos dice «Sin pedidos».

### Paso a código (2026-12-28)
- API: cada producto de un pedido de Ops trae su foto y su talla; el pedido trae envío y descuento; `/ops/access` trae nombre, sucursal y logo de la tienda. Sin migraciones.
- La ventana de efectivo (`ops-cash-dialog.tsx`) es la misma en «Por cobrar» y «Nueva venta». Cada pedido usa una sola clave de cobro: reintentar no cobra dos veces ni crea otro pedido.
- Una venta que se deja sin pagar pasa a «Por cobrar» y la caja queda libre para la siguiente.
- Un corte de red breve ya no borra la pantalla ni saca a la cajera de una venta a medias.
- La barra del celular también se usa en Administración y Seguimiento, porque comparten la franja.
- Prueba e2e nueva: `counter-sale.spec.ts`.
- Desvío: «Compartir mi tienda» abre «Enlaces y QR» y solo sale a administración y encargados, que son quienes pueden abrirlo.
- Desvío: «Por cobrar» cobra solo en efectivo, como antes. El QR se genera desde «Nueva venta».
- Desvío: en el celular el título mide 20 px (18 en el diseño), y los íconos de Caja, Envíos y Seguimiento son los que ya usaba la franja.
- Desvío: en «Más», «Cerrar sesión» va arriba, junto al nombre, para que un doble toque en «Más» no cierre la sesión.
- Desvío: a 360 px, «Cancelar pedido» va encima de «Iniciar preparación», porque no caben juntos.

### Notas de validación
- 2026-12-28: APROBADO CON OBSERVACIONES, con 7 fallos corregidos y sin volver a pasar el validador: «Cerrar caja» y la venta en el celular, la barra de la cajera sin «En vivo», «Agotado» legible, y tiempos, pagos QR y contadores que no coincidían. También: categorías en el celular, «Cancelar pedido» con menos peso, «Por confirmar pago» en las fichas y el pedido más antiguo primero en «Por cobrar».
- 2026-12-28, código: APROBADO CON OBSERVACIONES. Se corrigieron los 5 fallos: fotos cortadas, foco detrás de la venta y del detalle en el celular, foco en el aviso del cambio, etiqueta de atraso a 1280 px y tamaños de la venta en el celular. También el foco al buscar y el borde de los campos. Medido otra vez en el navegador, sin volver a pasar el validador.

## T7b. Aviso de «Problema» del repartidor en Ops, aprobado por el usuario el 2026-12-29

Lado de la tienda del botón «Problema» de la App Repartidor (GSrHU, vEpg4 y PBd0X en `fastpay-app.pen`). En `fastpay-web.pen`, página «T7 Ops y Caja» (z2lzdR), tercera fila:

- `Ops, pedidos con un problema` FOR2n, `Ops, problema abierto` XSxVV y `Ops, pedidos con un problema, 1024` uIZmL.
- `Ops, pedidos con un problema, celular` VKXcd, `Ops, problema abierto, celular` pnFIJ, `Ops, problema abierto, sin conexión, celular` oJ5Kz y `Ops, problema resuelto, celular` YKk81.

Por qué es así: cuando el repartidor recoge el pedido, este sale del tablero, y la tienda ya no puede reasignarlo ni cancelarlo. El aviso trae el pedido consigo y ofrece solo lo que se puede hacer: llamar a las dos personas, ver el mapa y marcarlo como resuelto.

Título y consejo de cada motivo:

| Motivo | Título | Consejo |
|---|---|---|
| No encuentro la dirección | Rolando no encuentra la dirección | Llama a Ana, confirma la dirección y pásasela a Rolando. |
| Ana no contesta | Ana no le contesta a Rolando | Llámala tú también y dile a Rolando qué hacer. |
| Ana ya no quiere el pedido | Ana ya no quiere el pedido | Llama a Ana para confirmarlo y dile a Rolando qué hacer con el pedido. |
| Tuve un percance en el camino | Rolando tuvo un percance en el camino | Llama a Rolando y avísale a Ana si el pedido va a demorar. |

Reglas para lo que no se dibujó:
- El aviso se ve en todas las secciones de Ops, no solo en Pedidos. No tiene sonido.
- Con varios problemas se muestra el más antiguo y «Hay N pedidos con problemas». Al resolverlo aparece el siguiente.
- El número de «Pedidos» en la franja sigue contando solo el tablero.
- «Ver en el mapa» abre Seguimiento y se oculta sin ese permiso; «Ya lo resolví» ocupa entonces todo el ancho.
- «Ya lo resolví» quita el aviso en Ops y la línea verde en la app del repartidor. No cambia el pedido. Mientras guarda dice «Guardando…» y queda desactivado.
- El aviso también se cierra solo cuando el pedido se entrega.
- La confirmación y el error son iguales en computadora.
- En código, los botones se leen «Llamar a Ana» y «Llamar a Rolando».
- Cliente y Repartidor van antes que Productos, porque lo primero es llamar.

### Notas de validación
- 2026-12-29: APROBADO CON OBSERVACIONES. Corregidos: el botón y su confirmación usan la misma palabra, el error dice qué falló, la dirección es idéntica a la que ve el repartidor y las reglas quedaron escritas aquí. No se volvió a pasar el validador. Sin verificar: 360 px y foco de teclado (se miden en código).

### Paso a código (2026-12-29)
- Datos: tabla `delivery_problems` (migración `20261231003000`). Cada entrega tiene como máximo un aviso abierto. Avisar otra vez actualiza el mismo; si el motivo no cambia, conserva la primera hora. Un disparador lo cierra cuando la entrega termina.
- API: `POST driver/deliveries/:id/problem`, `GET ops/delivery-problems` y `POST ops/delivery-problems/:id/resolve`.
- Permisos, sin ninguno nuevo: `delivery.read` para ver, `delivery.assign` para resolver y `delivery.monitor` para «Ver en el mapa».
- El repartidor puede avisar solo después de recoger (recogido, en camino o en la puerta).
- Con una flota externa, la flota y la tienda ven el aviso, cada una con su pedido, y cualquiera lo resuelve. La tienda ve el nombre del repartidor y «Trabaja con <flota>», sin su teléfono, y el consejo dice que llame a la flota.
- Un envío de courier muestra la descripción del paquete en lugar de los productos.
- Con una API anterior no aparece el aviso ni el botón «Problema».
- Desvío: la banda va debajo del título solo en Pedidos, como en FOR2n y VKXcd. En las demás secciones, que no se dibujaron, va encima.
- Desvío: el consejo dice «Llama tú también a Ana» en lugar de «Llámala tú también», para no suponer el género.
- Desvío: en «no contesta» y «percance» la banda termina en «, pedido #N»; en «ya no quiere», «… ya no quiere el pedido #N».
- Desvío: el mensaje de resuelto lleva el botón «Cerrar».
- Desvío: si fallan dos lecturas seguidas, Ops dice «No pudimos revisar los avisos de los repartidores. Seguimos intentando.».
- Si otra persona cierra el aviso con el panel abierto, el panel se queda, con los teléfonos, y dice «Este aviso ya se cerró: alguien lo resolvió o el envío terminó.». El botón pasa a «Cerrar».
- Si el repartidor ya llegó, el mensaje de resuelto omite «El pedido sigue en camino.».

### Recuperar un envío (2026-12-29), rama feat/ops-delivery-recovery
- Desvío: sin pantalla propia en Pencil. Son variantes de XSxVV y pnFIJ, y la pregunta usa el patrón de «Cancelar pedido».
- El código bloqueado sale solo como aviso («Se bloqueó el código de entrega del pedido #N»), sin que el repartidor lo reporte. No lleva «Ya lo resolví»: se cierra al desbloquearlo.
- «Desbloquear código» aparece solo con el código bloqueado. «Cerrar como devuelto» aparece en todo aviso, porque el pedido ya salió, y pide confirmar: dice qué pedidos se cancelan y si hay que devolver dinero.
- Las dos piden `delivery.recover` (administración y gerencia). Si el envío lo lleva una flota externa, la tienda no las ve: las tiene la flota.
- Con una API anterior no aparecen.
- Desvío: el error del panel y el botón «Avisar a la tienda» usan las piezas comunes de cada app (14 px con ícono de 20, y 19 px con ícono de 24).
- Límite: una flota no tiene teléfono de contacto para otras tiendas; el consejo dice que la llamen, sin botón.
- Validador del código, 2026-12-29: APROBADO CON OBSERVACIONES, 5 fallos menores. Corregidos: el ícono del mensaje de resuelto, la ayuda que contradecía el error y el nombre corto en el historial. Los otros dos son el desvío anterior. No se volvió a pasar.
- Límite que ya existía: un pedido recogido no se puede cancelar ni reasignar. Va en otro cambio.

## T8. Administración, aprobado el 2026-12-29

Lote 6 del rediseño. En `fastpay-web.pen`, página «T8 Administración» (shcQw).

- Computadora: `Administración, productos` yK52D, `Administración, producto abierto` apGYM, `Administración, categorías y tallas` e6r0N, `Administración, sucursal` gkqL6, `Administración, envíos` dUsro, `Administración, equipo` WeCE8, `Administración, agregar persona` zthgU y `Administración, liquidaciones` O2iCY0.
- 1024: `Administración, productos, 1024` YCSEI.
- Celular: `Administración, índice, celular` E337Cd, `Administración, productos, celular` O3i7Y, `Administración, producto abierto, celular` SCEve, `Administración, equipo, celular` GsKGy y `Administración, liquidaciones, celular` jXhto.

Qué cambia:
- Las 14 pestañas en fila pasan a cuatro grupos: Productos, Tienda, Clientes y Dinero. Cada sección tiene su propio título en vez de «Administración».
- En computadora, los grupos van en una columna junto a la franja. Por debajo de 1280 px, la columna se abre con el botón «Secciones». En el celular, Administración es una lista y cada sección se abre con un botón para volver.
- Una prenda se edita en una sola página: tallas y stock, fotos, datos, disponibilidad, movimientos y eliminar. Reemplaza las 8 acciones del menú de cada fila. Todo se guarda con un solo «Motivo del cambio».
- «Catálogo» pasa a «Categorías y tallas»: a la izquierda las categorías y a la derecha la guía de la elegida.
- «Agregar persona» abre un panel; el formulario ya no ocupa la pantalla todo el tiempo.

Reglas de lo que no está dibujado:
- El gating no cambia: cada sección se muestra con las mismas condiciones de hoy y un grupo sin secciones no aparece. El encargado ve Equipo (repartidores), Contactos y Promociones. La tienda suspendida solo ve Mi plan. «Clientes» de una empresa de envíos va en el grupo Clientes como «Tiendas que te contratan».
- Primeros pasos va arriba de la primera sección, y arriba de la lista en el celular, mientras falte algún paso (HSxk6 y WWYV8).
- Los enlaces `?section=` de hoy siguen sirviendo.
- Un producto sin tallas muestra una tarjeta «Stock» con «Ajustar stock» (P1YRCi) en vez de la tabla. Uno con tamaños con precio muestra sus tamaños.
- «Nuevo producto» usa la misma página, vacía, con los campos de jbyFN.
- Encender o apagar «Disponible» desde la lista pide el motivo en una ventana corta.
- El orden de las categorías se cambia arrastrando o con «Subir» y «Bajar» del menú. El de las fotos, arrastrando o con «Mover antes» y «Mover después».
- Diseño de la tienda, Comprobante, Contactos, Promociones, Cobros, Mi plan y Envíos a otras ciudades conservan su contenido aprobado dentro del armazón nuevo.
- Las tablas pasan a tarjetas en el celular, también en las secciones no dibujadas.
- «···» de cada foto abre «Mover antes», «Mover después» y «Quitar foto».
- «Disponible» no oculta la prenda: apagada, se ve como agotada, igual que hoy. En el celular se cambia dentro del producto.
- En «Agregar persona», Cocina y Mesero aparecen solo si la tienda ofrece «Comer en el local» (`offers(capabilities, "DINE_IN")`), nunca por rubro. La pantalla dibuja los cinco roles.
- «Efectivo al recibir» aparece en Sucursal solo con repartidores FastPay.
- «Repartidores» en Equipo conserva pago por entrega, placa, invitaciones con «Reenviar» y el límite del plan.
- Liquidaciones conserva «Pagos a repartidores», «Envíos por [empresa]» y «Efectivo de tiendas» cuando corresponden, y los estados de la cuenta: sin registrar, en revisión y por corregir.
- «Pagos de prueba» conserva su condición de hoy y va en el grupo Dinero.
- En el celular, «Cambiar tallas, colores y precios» abre una pantalla con los colores, las tallas y el precio de cada talla; vuelve a la prenda sin guardar, porque guarda la barra de la prenda.
- Los cambios de la tabla quedan en los movimientos como «Cambio en tallas y colores» (hoy el código dice «Tallas y colores»).
- Las tallas de la guía salen de las prendas de la categoría.
- Los círculos del mapa de zonas van a escala.
- Las pestañas elegidas van en negro, como en Ops y Caja.
- La comisión se calcula sobre los productos, no sobre el envío. Las ventas del ejemplo son las seis cobradas con QR en la Caja de T7: Bs 474, comisión Bs 25.50 y neto Bs 448.50.

Lo que necesita la API:
- Hoy no se puede cambiar el nombre, la categoría ni la descripción de un producto ya creado. Esta pantalla lo necesita, con el mismo permiso y con registro del cambio.
- Guardar la prenda completa en una sola transacción, para que no quede a medias.

Validación (2026-12-29): `design-validator`, RECHAZADO en la primera revisión (10 puntos), un punto nuevo en la segunda (faltaba la talla XL en la guía) y APROBADO en la tercera. Para el código: revisar foco visible, 360 px y números tabulares; en Liquidaciones, la fila completa del día se puede tocar.

Cambio del usuario (2026-12-31): en el grupo Productos va primero «Categorías y tallas» y después «Productos y precios». Es también la primera sección que se abre. «Nuevo producto» queda inactivo hasta que haya una categoría encendida, y una tarjeta lleva a crearla. Las 9 pantallas de Pencil que tienen el menú ya muestran este orden: las 8 de computadora y el índice del celular (E337Cd). El aviso «Primero crea una categoría» se hizo directo en código y no está dibujado.

### Paso a código

En la rama `feat/admin-redesign`. No hay migración.

- API: `GET` y `PATCH ops/branch-configuration/products/:id/sheet` (`product-sheet.service.ts`) leen y guardan la prenda completa en una transacción, con motivo y registro. Una copia vieja recibe 409 y no se guarda nada. El stock que cambió por una venta también responde 409.
- Web: el armazón está en `admin-shell.tsx`; la prenda, en `admin-product-sheet.tsx`. Al salir con cambios sin guardar, la página pregunta.
- La prenda abierta va en la dirección (`?section=products&product=<id>`), así el botón Atrás del navegador vuelve a la lista.
- Desvío: Contactos, Envíos a otras ciudades y Cobros pasan a una sola columna (Cobros, a dos) cerca de 1280 px, porque la columna de secciones les quita 216 px y sus tablas se cortaban.
- Desvío: en el celular, «Descargar CSV» y «Ver en la tienda» son botones con ícono; el lector de pantalla lee el nombre completo.
- Desvío: en Sucursal salen los servicios que tiene la API (nuevos pedidos, delivery, retiro en local, retiro programado y, en Comida, mesas y reservas), con sus nombres de siempre y una línea que explica cada uno. «Envío a otras ciudades» no tiene estado por sucursal: se maneja en Envíos.
- Desvío: los nombres de las zonas van en la leyenda, debajo del mapa, porque sobre los círculos se tapan cuando dos radios son parecidos.
- Desvío: en la guía, una talla que ya no tiene ninguna prenda se puede quitar con «×». Las demás no llevan ese botón.

Validación del código (2026-12-29): `design-validator`, RECHAZADO en la primera revisión (10 puntos) y APROBADO CON OBSERVACIONES en la segunda. Después se corrigieron sus dos observaciones: la guía sin tallas conserva «Quitar guía», y la fecha de una promoción programada va junto a su etiqueta en el celular. Sin verificar: el mapa de Google, la barra fija de Mi plan en el celular (usa la misma regla que Cobros) y el guardado contra la API real, que se prueba en staging.

## Arreglos de la revisión de pantallas

En la rama `fix/screen-high-findings`. Migración `20261231003500_screen_review_fixes_v1.sql`.

- «Paga con QR», QR vencido: ya no dice «No se cobró nada», porque el banco puede avisar tarde. Pide a quien ya pagó que no pague otra vez.
- «Paga con QR», pago en revisión: gana al vencimiento, también en el vivo. No ofrece otro QR.
- Un QR anterior pagado tarde cuenta para el pedido y cierra el nuevo. Si el pedido ya no puede recibirlo (otro pago, otro total), queda como `PAYMENT_UNAPPLIED` y la Conciliación lo muestra como «Pago para devolver»; el corte espera hasta que alguien lo resuelva.
- Desvío: en el vivo, un apartado con QR ya generado muestra la entrega elegida en una línea, sin las opciones de R8Lon y KcN78, porque ya no se puede cambiar. Mientras carga dice «Preparando el pago…» y, si falla, ofrece «Reintentar».
- En el vivo, cuando se acaba el tiempo del apartado no se ofrece otro QR: se pide a quien ya pagó que escriba a la tienda con su número de pedido.
- Desvío: el menú de cada categoría suma «Pedir arroz blanco o chaufa» en negocios de Comida (lo decide la API, `canRequireRice`). Reemplaza la regla que dependía del nombre «Pollos». Un producto nuevo empieza sin precios sugeridos.
- El precio fijo de las salsas vale solo en la sucursal con las dos salsas incluidas, no en toda categoría «Salsas». En los demás negocios esa categoría se muestra como cualquier otra (`saucePromotion` del catálogo).

### Problemas medios

En la rama `fix/screen-medium-findings`. Migración `20261231003600_subscription_payment_request_v1.sql`.

- Pedidos, Mesas y Reservas separan dos errores: el de la actualización automática se va cuando la siguiente funciona; el de una acción se queda hasta la próxima acción o hasta tocar «Cerrar».
- Los textos técnicos en inglés de la API se dicen en español en un solo lugar, `lib/api-message.ts`. El texto original queda en `FlashApiError.detail`: para comparar se usa ese, nunca `message`.
- Al confirmar un pedido con envío, «No pudimos calcular el envío» sale solo al calcularlo. Un fallo del pago, del stock o de la conexión dice lo que pasó.
- «Registrar pago» de la consola manda el mismo `requestId` mientras el panel está abierto: repetirlo tras perder la respuesta no suma otro mes.
- En el vivo, «Dar 5 min más», «Confirmar sin pago» y el tiempo para pagar se bloquean mientras se guarda.
- Desvío: si no cargan los productos en En vivo o en Videos, sale el error con «Reintentar»; antes la lista quedaba vacía sin aviso.

## Arreglos medios de la revisión de dinero

En la rama `fix/money-medium-findings`. Migración `20261231003700_money_medium_fixes_v1.sql`.

- Dos pedidos simultáneos del mismo QR hacen una sola solicitud al banco: el segundo espera el resultado del primero (`provider_call_at`).
- El cobro en efectivo cancela el QR del BCP fuera de la transacción: revisa y marca, pregunta al banco y vuelve a revisar antes de registrar el efectivo.
- Al revisar una cuenta para depósitos (negocio, repartidor o «Por verificar»), la aprobación vale solo para la versión que el operador tiene en pantalla. Si cambió, responde 409.
- La comisión mensual cuenta la venta en el mes en que se pagó, no en el que se pidió.
- La liquidación con el repartidor usa el mismo bloqueo que el corte (`CUT_LOCK`): una entrega no se paga por los dos lados.
- «Simular pago» del plan solo existe para tiendas de prueba (`tenants.payment_test`), igual que en los pedidos.

## Arreglos medios de la revisión de accesos

En la rama `fix/access-medium-findings`. Sin migración ni pantallas nuevas.

- Toda escritura del personal exige JSON y un origen propio. La regla vive en `StaffSessionGuard` y es la misma de Operaciones (`core/http/staff-write.ts`): una ruta nueva queda cubierta sola.
- Conectar YouTube solo termina en la misma sesión que lo pidió. Si no coincide, Ops lo dice y pide volver a conectar.
- Cambiar la contraseña (personal y repartidores) pide la actual, salvo al reemplazar una temporal, que es lo único que ofrecen las pantallas hoy. Los intentos fallidos cuentan junto con los del ingreso.
- Restablecer o cambiar la contraseña, recuperar al administrador y desactivar a una persona cierran sus sesiones en todas las sucursales.

## Arreglos medios de la revisión de pedidos

En la rama `fix/order-medium-findings`. Migración `20261231003800_branch_product_removed_v1.sql`.

- Un pedido confirmado dos veces con el mismo carrito (respuesta perdida, doble toque) devuelve el pedido que ya se creó, durante 15 minutos. Desvío: si los datos cambiaron, la confirmación avisa «Este pedido ya se había creado.». Guardar el permiso de promociones ya no puede hacer fallar el pedido.
- En el vivo no se suma otra prenda a un apartado que ya tiene un QR abierto: cambiaría el total de un QR que se puede estar pagando.
- Una mesa elegida en la web es una preferencia: no la ocupa. Se ocupa al escanear su QR o cuando el personal la asigna en «Mesas», donde sale ya elegida. Desvío: «Mesa opcional» lo explica y el pedido sin asignar dice «El cliente pidió la mesa …»; en Pedidos se lee «pidió la mesa …» hasta que se asigna.
- Quitar una talla o un color vale solo en esa sucursal (`branch_products.removed_at`). El producto se desactiva cuando ninguna sucursal lo tiene.
- Desvío: Pedidos muestra «No alcanza el stock: …» en la tarjeta y en el pedido abierto, hasta que está «Listo», cuando la reserva venció antes del pago y ya no había unidades.
