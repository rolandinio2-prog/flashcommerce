# Modelos de tienda por rubro

Archivo: `design/modelos/fastpay-modelos.pen`. Estado: **Fogón aprobado por el usuario** y en código (2026-12-30). **Colección: idea aprobada por el usuario (2026-12-30); las pantallas que faltaban ya están dibujadas y esperan su aprobación antes de pasar a código.** Los demás modelos nuevos siguen por diseñar.

## Pedido del usuario

- Crear un modelo nuevo de tienda de comida, con FastPay como base, inspirado en casperscaviar.com.
- El dueño crea su tienda (ejemplo: El Churrasquero), elige un modelo y lo personaliza.
- Los modelos se agrupan por rubro: Comida (5), Ropa (10), Electrodomésticos (5) y así con los demás.

## Dirección

- **Público:** quien compra comida desde el celular y quiere antojarse y pedir rápido; y el dueño, que quiere una tienda con carácter sin diseñar nada.
- **Idea de Fogón:** el plato en tres piezas: el corte en el fuego, el nombre con su precio y el plato servido. Es lo único llamativo de la página; la carta de abajo es una lista rápida.
- **Tokens:** los de `.claude/skills/fastpay-pencil/tokens.json`, con Poppins. `marca-tienda` (#9A3412) es el color de El Churrasquero, no un token de FastPay. En la consola del dueño los botones son `$primario`; en la tienda, del color del negocio.
- **Radios:** 14 botones y tarjetas, 12 chips y campos, 8 fotos. Sin sombras.
- **Colores sobre foto o `$tinta`:** `#7BD8A6` y `#C9CCD3`, ya aceptados en W1, y velos oscuros para que el texto se lea.
- **Revisión contra lo genérico:** se descartaron el video de portada, el menú escondido, la segunda tipografía y el desplazamiento animado de la referencia. No se usa ninguna foto, texto ni marca de Casper's.

## Pantallas

| Página | Pantalla | Nodo |
|---|---|---|
| Modelo Fogón | `Fogón, inicio en computadora` (1440) | m13DS |
| Modelo Fogón | `Fogón, inicio en celular` (390) | JzoK0 |
| Elegir modelo | `Elige tu modelo, computadora` | oZsfm |
| Elegir modelo | `Vista previa del modelo, computadora` | Zsl1X |
| Elegir modelo | `Elige tu modelo, celular` | AFrBQ |
| Elegir modelo | `Vista previa del modelo, celular` | dkl6v |
| Elegir modelo | `Vista previa del modelo, en tamaño celular` | QTGXu |
| Elegir modelo | `Color y fotos, celular` | ghH21 |
| Elegir modelo | `Elige tu modelo, primera entrega` (los cuatro de Comida, sin rubros; en celular es AFrBQ sin pestañas ni Al paso) | Fd5w9 |
| Personalizar Fogón | `Personaliza tu tienda, Fogón, computadora` | W92ti |
| Personalizar Fogón | `Personaliza tu tienda, Fogón, celular` | b7cPVr |
| Modelo Fogón | `Fogón, con pocas fotos, computadora` (fragmento) | CCRMK |
| Elegir modelo | `Mapa de modelos por rubro` (documento interno, no es una pantalla) | obWuT |

Las vistas previas usan capturas de Fogón (`images/m13DS.jpeg` y `images/JzoK0.jpeg`). Si Fogón cambia, hay que volver a exportarlas.

## Modelos

| Rubro | Ya existen en la tienda | Dibujado aquí | Por diseñar (solo miniatura) |
|---|---|---|---|
| Comida | Vitrina, Mostrador, Libreta | Fogón | Al paso |
| Ropa | Vitrina, Tarjetas (V7) | | Pasarela, Conjunto, Temporada, Calzado, Básicos, Taller, Remate, En vivo |
| Electrodomésticos | Vitrina | | Ficha, Comparador, Por ambiente, Ofertas |

Son 18 modelos distintos: Vitrina se cuenta en los tres rubros. Las pantallas muestran el estado final (5, 10 y 5), que es la meta del usuario. En cada entrega, al dueño solo se le muestran los modelos terminados. El número de cada rubro sale de los que existan ese día.

## Colección (aprobada, 2026-12-30)

Pedido del usuario: un modelo inspirado en livelarq.com/es para ropa, electrodomésticos y otros rubros, que también sirva para comida.

- **Idea:** el producto se elige en la misma tarjeta. Se toca el color, cambia la foto; se toca la talla o el tamaño y se agrega, sin abrir otra pantalla. Es lo único llamativo; el resto es tranquilo.
- **Orden:** portada de campaña, productos nuevos para elegir (hasta 8), entradas por categoría (hasta 3), pieza destacada y catálogo completo con filtros.
- **De la referencia se tomó:** el orden, los colores en la tarjeta y las entradas por uso. **Se descartó:** cinta de texto en movimiento, fondo degradado, videos, reseñas y precio tachado (la tienda no tiene esos datos). No se usa ninguna foto, texto ni marca de LARQ.
- **Rubros:** ocupa el lugar de «Temporada» (Ropa), «Por ambiente» (Electrodomésticos) y «Al paso» (Comida) del mapa.
- **Datos que ya existen:** fotos por color, color con su tono, y tallas con precio y stock propios.
- **Datos nuevos:** productos elegidos, categorías con foto y frase, y pieza destacada (foto, título, texto).
- La palabra «Talla» o «Tamaño» no puede depender del rubro en el front: la decide el servidor.
- Con «Elige tu talla», el botón lleva el foco a las tallas. Sin color ni talla, la tarjeta solo tiene «Agregar».
- `marca-ropa` y `marca-electro` son los colores de dos tiendas inventadas, Casa Tajibo y Voltio Hogar. No son tokens de FastPay.
- Las fotos nuevas son de Unsplash y solo sirven de ejemplo en el diseño: hay que cambiarlas antes de pasarlo a código.

| Página | Pantalla | Nodo |
|---|---|---|
| Modelo Colección | `Colección, ropa en computadora` (1440) | hzMku |
| Modelo Colección | `Colección, ropa en celular` (390) | bIwE5 |
| Modelo Colección | `Colección, electrodomésticos en computadora` (1440) | YLsy9 |
| Modelo Colección | `Colección, electrodomésticos en celular` (390) | j7fvRP |
| Modelo Colección | `Colección, comida en celular` (390) | gcRvS |
| Modelo Colección | `Colección, estados de la tarjeta (fragmento)` | cgOq4 |
| Modelo Colección | `Colección, más estados de la tarjeta (fragmento)` | n3WI5Z |
| Modelo Colección | `Colección, con pocas fotos, computadora` (fragmento) | pNvwl |
| Modelo Colección | `Colección, con pocas fotos, celular` (fragmento) | r2BBXB |
| Personalizar Colección | `Vista previa de Colección, computadora` (1440) | h4k5L |
| Personalizar Colección | `Vista previa de Colección, celular` (390) | nInue |
| Personalizar Colección | `Personaliza tu tienda, Colección, computadora` (1440) | x7rvi |
| Personalizar Colección | `Personaliza tu tienda, Colección, celular` (390) | C1F593 |

Reglas de las pantallas nuevas:

- Sin foto de portada, la portada es más baja y usa el color del negocio.
- Un producto sin foto muestra un recuadro gris con un ícono.
- Una categoría sin foto usa la de su primer producto. La pieza destacada sin foto o sin título no aparece.
- Con más de cuatro tallas se ven tres y «Más», que abre la ficha del producto con todas. Al volver, la talla elegida ocupa uno de los tres lugares.
- La tarjeta crece si el nombre es largo o hay un error: nada se encima.
- Al llegar al stock, «+» se apaga y se avisa: «Ya tienes las 2 que quedan».
- Mientras agrega, el botón muestra un indicador y los colores y tallas se bloquean.

### Barra de categorías con foto (aprobada por el usuario, 2026-12-31)

Pedido del usuario: una barra como la de mammut.com, con la foto de cada categoría además del nombre. No se usa ninguna foto, letra ni marca de Mammut.

- **Dónde:** en el catálogo completo («Todas las prendas», «La carta»). Reemplaza a los botones de solo texto y filtra igual que ellos. Las 5 pantallas completas de Colección ya la tienen (hzMku, bIwE5, YLsy9, j7fvRP y gcRvS).
- **Foto:** la de la categoría si la tienda la eligió en «Compra por categoría»; si no, la de su primer producto con foto, como ya hace esa sección. Sin ninguna foto, la casilla muestra solo el nombre.
- **Medidas:** 220 × 80 con foto de 48 × 56 en computadora; 172 × 68 con foto de 40 × 48 en celular. El nombre usa hasta dos líneas. La elegida lleva borde `tinta` de 2 px.
- **Si no entran todas:** en celular se desliza y se desvanece a la derecha; en computadora aparecen además los botones «Ver más categorías» y «Ver categorías anteriores».

| Página | Pantalla | Nodo |
|---|---|---|
| Colección, barra de categorías | `Barra con fotos, ropa en computadora` (1440) | LgVTP |
| Colección, barra de categorías | `Barra con fotos, ropa en celular` (390) | dDhRs |
| Colección, barra de categorías | `Barra con fotos, comida en celular` (390) | r7VwT |
| Colección, barra de categorías | `Barra con fotos, estados (fragmento)` | rbo2c |

Validación (2026-12-31): `design-validator`, APROBADO CON OBSERVACIONES. Después se agregaron a rbo2c los estados que pidió: foco de una categoría y de una flecha, nombres largos y el celular ya deslizado. No se volvió a correr.

Para el código:
- Con menos de dos categorías, la barra no se muestra: «Todo» y una sola casilla filtran lo mismo.
- Cada flecha y cada desvanecido aparecen solo si queda contenido hacia ese lado; en medio de la barra van las dos flechas.
- La casilla elegida o con foco se lleva a la vista, sin quedar bajo la flecha ni el desvanecido (`scroll-padding`).
- El foco es un anillo hacia adentro, separado del borde de la elegida, para que la casilla vecina no lo tape.
- Los nombres largos se parten con guion y se cortan con «…» en la segunda línea.
- En celular, la barra llega hasta el borde de la pantalla a propósito.
- Si la foto no carga, queda la casilla sin foto. La foto lleva `alt=""`, porque el nombre ya está escrito.
- El desvanecido usa el token `blanco` y no recibe toques. El desplazamiento suave respeta `prefers-reduced-motion`.

Paso a código (2026-12-31): `category-bar.tsx`, usada por `store-coleccion.tsx`.
- Desvío: una palabra larga («Electrodomésticos») no se parte con guion, porque no todos los navegadores saben dividir en español. La casilla crece hasta 260 px en computadora y 220 px en celular.
- Desvío: el desvanecido es una máscara sobre la barra, no una capa `blanco` encima.

## Escaparate (aprobada por el usuario, 2026-12-31)

Pedido del usuario: otro modelo a partir de livelarq.com/es, la misma referencia de Colección. Toma lo que Colección dejó fuera. No usa ninguna foto, texto, letra ni marca de LARQ.

- **Idea:** la vitrina. Una sola fila de productos sobre el color suave de la tienda; las pestañas cambian lo que se ve. «Ver todo» abre esa misma vitrina como lista completa: no hay un segundo catálogo más abajo.
- **Orden:** franja de aviso, portada de lado a lado, vitrina con pestañas, cinta de frases y videos de productos. En celular, además, una barra fija abajo.
- **Cambio frente a la referencia:** fondo liso con el color suave de la tienda en vez del degradado. Sin reseñas ni precio tachado: FastPay no tiene esos datos.
- **Cinta de frases:** se mueve despacio, se puede pausar y queda quieta con `prefers-reduced-motion`.
- **Datos que ya existen:** portada, categorías, colores, tallas y videos de productos. **Datos nuevos:** texto y destino del aviso, productos de «Nuevo», frases de la cinta y título de la vitrina.
- «Videos» (sección y botón de abajo) solo aparece si la tienda tiene videos publicados. El cuadro de cada video es su `posterUrl`, que la API ya entrega.
- `marca-cosmetica` y `marca-cosmetica-suave` son de una tienda inventada, Pitahaya. No son tokens de FastPay. En código, el tono suave sale del color de la tienda y hay que comprobar su contraste.
- Las fotos son de Unsplash y solo sirven de ejemplo: hay que cambiarlas antes de pasarlo a código.

| Página | Pantalla | Nodo |
|---|---|---|
| Modelo Escaparate | `Escaparate, cosmética en computadora` (1440) | d22xaZ |
| Modelo Escaparate | `Escaparate, cosmética en celular` (390) | BQwTj |
| Modelo Escaparate | `Escaparate, «Ver todo» en computadora` (1440) | XZiYQ |
| Modelo Escaparate | `Escaparate, «Ver todo» en celular` (390) | selPl |
| Modelo Escaparate | `Escaparate, estados de la tarjeta (fragmento)` | i7D5Wa |
| Modelo Escaparate | `Escaparate, con pocas fotos y sin videos, computadora` (1440) | hX9Fv |
| Modelo Escaparate | `Escaparate, con pocas fotos y sin videos, celular` (390) | EARs5 |
| Modelo Escaparate | `Vista previa de Escaparate, computadora` (1440) | KIH48 |
| Modelo Escaparate | `Vista previa de Escaparate, celular` (390) | NAvMB |
| Modelo Escaparate | `Personaliza tu tienda, Escaparate, computadora` (1440) | DH9B5 |
| Modelo Escaparate | `Personaliza tu tienda, Escaparate, celular` (390) | GFSvT |

Reglas de las pantallas nuevas:

- «Ver todo» suma la pestaña «Todo» y cambia a «Ver menos». Las pestañas siguen filtrando la lista.
- La primera opción con stock viene elegida, así «+» siempre agrega algo. Con más tonos de los que entran, «+3» abre la ficha del producto.
- Sin foto de portada, la portada es más baja y usa el color de la tienda. Un producto sin foto muestra un recuadro gris con un ícono.
- Sin aviso, frases o videos, esa parte no aparece. Con una sola categoría no hay pestañas.
- El botón de la portada siempre dice «Ver la vitrina»: no es un campo.
- En celular, el aviso pasa a dos líneas si no entra.

Paso a código, parte 1 de 3, base y API (2026-12-31):

- Migración `20261231004800_store_model_escaparate_v1.sql`: `ESCAPARATE`, aviso (texto, enlace y categoría), título de la vitrina, hasta 4 frases de 40 letras y título de los videos. Todo pasa por el borrador que ya existía.
- La pestaña «Nuevo» usa `picks`, la misma lista de Colección: al cambiar de modelo, el dueño no la pierde.
- La API pública entrega `showcase` solo con el modelo publicado. Las palabras las decide el servidor (`showcaseWords`): en comida, «Nuestra carta» y «Destacados».
- El aviso solo sale con su texto; su categoría, solo con texto de enlace. Sin categoría, el enlace baja a la vitrina.
- Los videos salen de `GET /catalog/videos`, que ya existe. Esa parte necesita que FastPay le active los videos a la tienda.

Paso a código, parte 2 de 3, la tienda que ve el comprador (2026-12-31):

- `store-escaparate.tsx` y su `.module.css`. Usa de Colección la ficha del producto, los datos de stock y el pie.
- Cada tarjeta muestra hasta 5 tonos y 4 tamaños. Si hay más, el último lugar es «+2» y abre la ficha.
- Si la opción elegida se agota al agregarla, la tarjeta lo dice y no cambia sola a otra.
- El video se ve en su mismo cuadro. Sin `posterUrl`, el cuadro usa la foto del producto.

Desvíos:

- El enlace «Lo nuevo» de la barra dice el título de la vitrina, porque ese texto lo escribe el dueño.
- La cinta tiene un botón para pausarla, que no está dibujado.
- La fila muestra 12 productos y después «Ver los N». La lista abierta crece de 12 en 12 con «Ver más productos».
- Hay una flecha para volver cuando la fila ya se movió.
- Si la sucursal está cerrada, una franja bajo la barra dice «No recibe pedidos por ahora».
- Con el pedido vacío, el último botón de la barra de celular dice «Mi pedido», sin color.
- Con más de 4 videos hay un enlace a la página de videos.

Paso a código, parte 3 de 3, lo que ve el dueño (2026-12-31):

- `EscaparatePreview` y `EscaparateCards` en `admin-store-models.tsx`. Al elegir Escaparate, el borrador empieza con hasta 4 productos que ya tengan foto.
- Las fotos de ejemplo son las mismas de Colección (`public/models/coleccion`), propias y sin marcas. Ninguna foto de Unsplash pasó al código.
- Los videos de la vista previa son los del negocio. Si no tiene, van cuadros con la etiqueta «Ejemplo».

Desvíos:

- El texto dice «Mostramos los 4 primeros» y no «los 4 más recientes»: el orden se cambia en Videos.
- En la vista previa del modelo no está «Otro» color: se elige después, en «Color de tu marca».
- Logo, portada, título y mensaje siguen en tarjetas separadas, como en Fogón y Colección.
- «A dónde lleva» aparece cuando el enlace del aviso tiene texto.
- Las flechas, «Ver todo» y los precios no se dibujan en la vista previa.
- En la vista previa de celular, «Usar Escaparate» va arriba y la tienda después de las tarjetas, igual que en Fogón y Colección.

Las vistas previas usan `images/d22xaZ.jpeg` y `images/BQwTj.jpeg`. Si la portada cambia, hay que volver a exportarlas.

`design-validator` (2026-12-31, código de la tienda y del panel): APROBADO CON OBSERVACIONES. Corregido después y sin volver a pasarlo: foco del botón del pedido y de los videos, barra entre 900 y 1279 px, bordes alineados, pestañas en varias líneas, tamaños de letra, visto en el color elegido y aviso del cambio de precio.

## Reglas propuestas

- El dueño entra directo a los modelos de su rubro y puede mirar los demás.
- Cambiar de modelo no toca productos, precios, pedidos ni dirección de la tienda.
- La vista previa usa el nombre, el color y las fotos del negocio; donde falten, fotos de ejemplo. **Las fotos de ejemplo nunca se publican.**
- Fogón con pocas fotos: un plato con una sola foto la muestra más ancha; sin foto, va en la carta.
- «Reservar mesa» solo aparece si la sucursal ofrece reservas, y «Efectivo al recibir» solo si lo tiene activo.
- «En vivo» (Ropa) necesita el producto `LIVE`.

## Paso a código (2026-12-30)

- Migración `20261231004500_store_model_fogon_v1.sql`: `FOGON`, título de portada, hasta 3 platos de la casa, e historia (foto, título y texto). Todo pasa por el borrador que ya existía.
- El servidor decide qué modelos ve cada negocio (`store-models.ts`). Comida: Fogón, Vitrina, Mostrador y Libreta. Los demás: Vitrina, Tarjetas, Mostrador y Libreta. Quien ya usa otro modelo lo conserva en su lista.
- Tienda: `store-fogon.tsx`. Panel del dueño: `admin-store-models.tsx`.
- Las fotos de ejemplo están en `public/models/fogon` y solo las usa la vista previa del dueño.
- En «Personaliza tu tienda» siguen las tarjetas de logo, promoción, mensaje y contacto, después de las de Fogón.
- Al elegir Fogón sin platos, el borrador empieza con los dos primeros que tengan foto.

### Desvíos

- Las pantallas del dueño van dentro del marco de Administración, no a pantalla completa.
- La carta muestra el precio debajo del nombre y «+» también cuando hay que elegir tamaño.
- El pie no muestra la dirección: la tienda no la recibe de la API.
- «FastPay» (volver) también está en computadora: es una regla de todas las tiendas (M7).
- El color se elige en «Personaliza tu tienda», no en la vista previa del modelo.
- La foto servida es la del producto y se cambia en Productos.
- Vitrina, Mostrador y Libreta usan su miniatura esquemática y no tienen «Ver con mi tienda».
- El título de los platos no lleva subtítulo.
- Con el teclado, en celular se pasa por los platos antes que por las categorías, aunque se vean al revés.

### Colección (rama `feat/store-model-coleccion`)

- Migración `20261231004700_store_model_coleccion_v1.sql`: `COLECCION`, productos elegidos (hasta 8), categorías con foto y frase (hasta 3), sus títulos y la pieza destacada. Todo pasa por el mismo borrador.
- El servidor ofrece Colección a todos los rubros y decide sus palabras (`collectionWords` en `store-models.ts`): «Talla» o «Tamaño», los títulos y si la carta lleva «+».
- Tienda: `store-coleccion.tsx`. Panel del dueño: `ColeccionPreview` y `ColeccionCards` en `admin-store-models.tsx`.
- Si otra persona compra la última unidad, la tarjeta dice «Se agotó la talla M. Elige otra.» «Reintentar» primero lee el pedido y agrega solo si no había entrado.
- Al elegir Colección, el borrador empieza con hasta 4 productos y 3 categorías que ya tengan foto.
- Fotos de ejemplo propias y sin marcas en `public/models/coleccion`. Solo las usa la vista previa del dueño.

Desvíos de Colección:

- Portada, título y mensaje siguen en tarjetas separadas, como en Fogón.
- «Agregar otro producto» y «Agregar otra categoría» son listas para elegir, no botones.
- La vista previa del dueño no muestra precios: son de cada sucursal.
- La vista previa muestra una foto de ejemplo si falta la portada; la tienda publicada usa el color del negocio.
- El color publicado siempre se lee con letras blancas (4.5 a 1), así que la portada sin foto nunca necesita texto oscuro.
- La pieza destacada solo abre WhatsApp. «Reservar mesa» sigue al final de la página.
- En computadora, la barra de arriba queda fija y reemplaza a la barra «Ver mi pedido».
- El nombre y la foto de cada producto abren su ficha, para ver la descripción y la guía de tallas.
- En computadora no hay botón para compartir la tienda, como en el diseño; cada producto sí se comparte desde su ficha.
- La descripción del modelo y los ejemplos de los campos no hablan de ropa, porque sirven para cualquier rubro.
- «Reservar una mesa», los pasos de la reserva y «Mis pedidos», con su ventana, usan el color del negocio en todos los modelos. Sin color publicado, va el rojo de FastPay. Los errores siguen en rojo.

### Pendiente

- Pestañas por rubro: cuando haya modelos terminados de otros rubros.

## Notas de validación

### Ventana de «Mis pedidos» e inicio de la reserva (2026-12-30): APROBADO CON OBSERVACIONES

Corregido después y sin volver a pasar el validador: el contraste de «Cerrar sesión» y el foco de «Ver seguimiento», que no se veía sobre su banda. Queda de antes: el panel oscuro del inicio de la reserva es alto y casi vacío.

### Color de la tienda en la reserva y en «Mis pedidos» (2026-12-30): APROBADO CON OBSERVACIONES

Sin defectos del cambio. Corregido después, en otra rama: la frase en mayúsculas al inicio de la reserva y el foco rojo de «Agregar más productos».

### Primera pasada (2026-12-30): APROBADO CON OBSERVACIONES

Corregido después, revisado con capturas y sin volver a pasar el validador:
- la vista previa separa lo que ya es del dueño de lo que es de ejemplo, y suma «Otro color»;
- la carta del celular tiene los mismos productos que la de computadora;
- las tarjetas de modelos ya no se salen de la grilla y muestran cuál está elegido;
- «Usar Fogón», «Reservar mesa» y «Elegir después» se llaman igual en todas partes;
- se dice qué pasa al elegir después: la tienda empieza con Vitrina;
- Coca-Cola usa «Elegir», porque tiene dos tamaños;
- WhatsApp es un enlace y también está en el celular;
- se dibujó la vista previa en celular.

### Segunda pasada (2026-12-30): APROBADO CON OBSERVACIONES

Pantallas de elegir, personalizar y pocas fotos. Corregido después y revisado con capturas:
- «Personaliza tu tienda» suma color y «Descartar», y se ve como recién elegido Fogón: lo que falta dice «Subir foto»;
- cada foto de ejemplo lleva su etiqueta en la vista previa;
- las fotos se suben después de elegir el modelo, y se dice igual en todas partes;
- las cabeceras de celular se acortaron para que quepan a 360 px;
- la historia no tiene interruptor: vacía, no aparece.

La vista previa de computadora queda fija al desplazarse.

### Código, primera pasada (2026-12-30): RECHAZADO

Corregido después y revisado con capturas, también con portada blanca, nombre de 43 letras y un producto en el pedido:
- los textos de la portada se leen sobre una foto clara;
- la barra de la portada no se aplasta a 1024 px con un pedido abierto;
- la cabecera de la vista previa cabe a 360 y 390 px;
- el foco pasa al título de cada vista y vuelve a donde estaba; «Ver más» se puede cerrar;
- el selector muestra el círculo y «Elegido»;
- los platos con una sola foto alternan de lado;
- la vista previa explica qué pasa con una foto o con ninguna;
- «Publicar cambios» publica al primer clic aunque el campo todavía se esté guardando.

### Código, segunda pasada (2026-12-30): APROBADO CON OBSERVACIONES

Corregido después y revisado con capturas: «FastPay» ya no se sale de su botón a 1280 px con un nombre largo.

### Colección, primera pasada (2026-12-30): APROBADO CON OBSERVACIONES

Corregido después, revisado con capturas y sin volver a pasar el validador:
- el catálogo incluye los productos de arriba y termina en «Ver más»;
- WhatsApp del pie es un botón de 48;
- las tallas agotadas llevan una línea diagonal clara detrás de la letra;
- comida suma descripción en los destacados, tiempo de entrega y «+» en la carta;
- portada y banda con radio 20 también en celular;
- «Elige tu tamaño», «Ver parrilla» y «Compra por categoría».

Decisión: sobre una foto, los botones son blancos, para que se lean con cualquier color de negocio.

Antes de pasar a código:
- el velo de la portada debe seguir el ancho del texto a 1024 px, y el de las categorías, un título de dos líneas;
- cambiar las fotos de ejemplo por fotos propias. En el diseño ya no se ve la batidora de marca ni se repiten fotos entre categoría y producto en electrodomésticos.

### Colección en código (2026-12-30): APROBADO CON OBSERVACIONES

Corregido después y sin volver a pasar el validador: radio 14 en las categorías, tamaños de letra del diseño, «Agotado» también en la ficha y foto más alta de la pieza destacada en tableta.

### Colección, segunda pasada (2026-12-30): APROBADO CON OBSERVACIONES

Pantallas de vista previa, personalizar, más estados y pocas fotos. Corregido después, revisado con capturas y sin volver a pasar el validador:
- «Pantalones» muestra en el panel la misma foto que en la vista previa;
- «Más» cabe en la tarjeta de celular, con tres tallas;
- «Agregando…» se lee bien y suma un indicador de carga;
- la línea del color agotado se ve;
- «Categorías con foto» en lugar de «Entradas», que en comida se entiende como platos;
- se dibujó la tienda con pocas fotos en celular.

Para el código:
- si otra persona compró la última unidad, el error dice «Se agotó la talla M. Elige otra»;
- sin foto de portada, el texto es oscuro si el color del negocio es claro;
- cada foto de ejemplo lleva su etiqueta también en la vista previa del modelo;
- a 360 px, los colores de «Personaliza tu tienda» pasan a dos líneas;
- quedan logotipos pequeños en las fotos de cocina, tostadora y ventilador: se cambian por fotos propias.

### Color de la tienda en la subasta y la confirmación (2026-12-30)

Decisión del usuario:
- «Pujar» (tarjeta de la tienda y página en vivo) y la confirmación del pedido usan el color de la tienda;
- «Paga con QR» sigue en rojo FastPay, porque el cobro lo hace FastPay. También el tiempo que queda y los errores de la subasta.
- «Tu pedido», la ficha del producto, el mapa de dirección y «Continuar mi pedido» también usan el color de la tienda. Antes volvían al rojo.
