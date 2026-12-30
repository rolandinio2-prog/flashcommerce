# Modelos de tienda por rubro

Archivo: `design/modelos/fastpay-modelos.pen`. Estado: **Fogón aprobado por el usuario** (2026-12-30) y pasado a código. Los demás modelos nuevos siguen por diseñar; para Electrodomésticos el usuario enviará otra referencia.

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

### Pendiente

- «Electrodomésticos» no es un rubro: hoy existen Comida, Mercado, Farmacia, Ropa, Tecnología, Hogar, Belleza y Otros.
- Pestañas por rubro: cuando haya modelos terminados de otros rubros.

## Notas de validación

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
