# FastPay: contactos y promociones de cada tienda (CRM)

Decidido con el usuario el 2026-12-22. Esta es la etapa 0: reglas y diseño. No hay código todavía.

## Objetivo

Que una tienda guarde a las personas que tuvieron contacto con ella, les dé seguimiento y les envíe promociones por WhatsApp, con un registro de cada envío. No es un CRM general: es lo que una tienda chica necesita para volver a venderle a quien ya le compró.

## Decisiones

- **Número de FastPay para promociones (opción A, 2026-12-22).** Las promociones salen de un número de WhatsApp de FastPay, distinto del que envía los códigos de ingreso. Así, si una tienda recibe muchas quejas, no se frenan los códigos. El texto nombra a la tienda. Cada tienda con su propio número (opción B) queda para la etapa 5.
- **Cuenta de Meta a nombre de CleanCode**, con «FastPay» como nombre visible. La crea el administrador de la empresa.
- **Orden de etapas:** 0 → 1 → 2. Las etapas 3 a 5 se deciden después de ver el uso.

Pendientes del usuario, antes de la etapa 2:
- quién paga los mensajes: una cantidad incluida en el plan y el resto aparte, o todo aparte;
- qué planes incluyen contactos y promociones.

Decisiones del usuario (2026-12-23):
- **Quién paga los mensajes:** cada plan pago incluye una cantidad de mensajes al mes y lo que pase de ese cupo se cobra aparte. La tienda ve el costo antes de enviar.
- **Planes:** «Contactos» está en todas las tiendas, también durante los días gratis de prueba. Los envíos de promociones son solo para las tiendas que ya pagan su plan (Tienda, Tienda + Envíos o Completo), y no durante la prueba.
- **Cupo de mensajes al mes:** 100 en Tienda, 250 en Tienda + Envíos y 500 en Completo. No se acumula de un mes a otro.
- **Precio del mensaje extra:** se fija cuando la cuenta de Meta de CleanCode muestre la tarifa de marketing para Bolivia. Nunca puede quedar por debajo de lo que cobra Meta. Mientras no esté fijado, la tienda no puede enviar más allá de su cupo.

## Reglas

### Permiso por tienda
- La casilla actual («promociones de FastPay») **no** sirve para las tiendas: es de FastPay. Compartir los datos con otra tienda sin permiso choca con la Ley 453 (art. 22) y con las reglas de WhatsApp.
- Cada tienda pide su propio permiso, con una casilla **sin marcar**:
  - en el checkout: «Quiero recibir promociones de {tienda} por WhatsApp.»;
  - en «Mi cuenta → Promociones», donde el comprador ve cada tienda a la que dio permiso y puede quitarlo.
- Se guarda quién, qué tienda, cuándo, desde dónde (checkout, cuenta o a mano por la tienda) y el texto que aceptó.
- Para darse de baja basta responder «BAJA» al mensaje, o usar «Mi cuenta». La baja se aplica en ese momento y no se puede deshacer desde la tienda.
- Un contacto agregado a mano por la tienda queda **sin permiso** hasta que la persona lo dé. La tienda puede guardarlo para su seguimiento, pero no enviarle promociones.
- No se importan listas externas en la etapa 1.

### Qué ve cada uno
- La tienda ve solo a sus contactos: quienes le compraron, le dieron permiso o agregó ella. Nunca ve la cuenta FastPay completa ni otras tiendas de la persona.
- El comprador ve en «Mi cuenta» qué tiendas pueden enviarle promociones.
- Las cuentas que se eliminan borran también sus contactos y sus permisos en todas las tiendas.

### WhatsApp
- Solo se envían **plantillas aprobadas por Meta** de categoría marketing. El texto lleva el nombre de la tienda y termina con «Responde BAJA para no recibir más.».
- Meta cobra cada mensaje de marketing. Antes de enviar, la tienda ve cuántos mensajes salen y cuánto cuestan.
- Hay un límite diario por tienda y uno total del número. Si Meta baja la calidad del número, los envíos se frenan y se avisa al operador.
- Los mensajes de cada envío se registran con su estado (enviado, entregado, leído o falló), que llega por el webhook de Meta.
- Nunca se registran en los logs el número ni el texto de error del proveedor (igual que con los códigos).

### Fuentes de contactos (etapa 1)
| Fuente | Datos | Permiso |
|---|---|---|
| Pedido | nombre, celular | el de la casilla del checkout |
| Cuenta FastPay que compró | nombre, celular, correo | el de la casilla o el de «Mi cuenta» |
| A mano | lo que escriba la tienda | sin permiso |

Los seguidores de la tienda y los recordatorios de vivos no son contactos: solo guardan el dispositivo, sin celular.

## Textos legales (borrador; los revisa el abogado)
- Privacidad, nuevo punto: «Si aceptas recibir promociones de una tienda, esa tienda puede enviarte mensajes por WhatsApp desde el número de FastPay. Puedes darte de baja cuando quieras respondiendo BAJA o en Mi cuenta.»
- Términos para tiendas: la tienda solo envía promociones a quien dio permiso, no compra ni importa listas, y responde por el contenido de sus mensajes.
- No se publican hasta que el código haga lo que dicen (skill `fc-textos-legales`).

## Plantillas de WhatsApp para pedir a Meta (borrador)
1. **Promoción con texto libre de la tienda:** «{tienda} tiene una promoción para ti: {texto}. Míralo aquí: {enlace}. Responde BAJA para no recibir más.»
2. **Volver a comprar:** «Hola {nombre}, en {tienda} tenemos novedades desde tu última compra. Míralas aquí: {enlace}. Responde BAJA para no recibir más.»

Meta aprueba el texto con sus variables. La tienda solo completa las variables; el texto fijo no lo cambia.

## Etapas
| Etapa | Contenido | Tamaño |
|---|---|---|
| 0 | Este plan, el permiso por tienda, los textos y el diseño en Pencil | Chico |
| 1 | Contactos: lista, ficha con historial, etiquetas, notas, agregar a mano | Mediano |
| 2 | Envíos: destinatarios por etiqueta o última compra, plantilla, costo, programar, registro, baja | Grande |
| 3 | Seguimiento: oportunidades con etapas y recordatorios para volver a contactar | Mediano |
| 4 | Resultados: pedidos que salieron de cada envío | Chico o mediano |
| 5 | Número propio de cada tienda (registro guiado de Meta) | Grande |

## Pantallas
`design/app/fastpay-app.pen` (comprador, 390 px) y `design/web/fastpay-web.pen` (tienda, 1440 px). Los nodos se anotan al dibujarlas.

## Notas de validación

### 2026-12-22, etapa 0

Pantallas:
- `fastpay-app.pen`: `Checkout, con promociones de la tienda` (g8nzin) y `Promociones` (Z3uY4).
- `fastpay-web.pen`: `Administración, contactos` (q1PmT) y `Administración, contacto` (Er6U9).

design-validator: APROBADO, con observaciones leves.
- Corregido: la casilla del checkout ahora tiene radio 8, y la ficha del contacto tiene un botón «Cerrar» de 44 × 44.
- Comprobado: el chip «Sin permiso» usa $piedra sobre $fondo, con un contraste de unos 5,6:1.
- Para la etapa 1, antes del código: el estado vacío de `Promociones` y lo que pasa al tocar «Quitar», con la inicial y el color de cada tienda y la fila FastPay en una sección aparte; y la ficha de un contacto sin permiso.

## Paso a código

### Etapa 1, Contactos (2026-12-22)

La sección «Contactos» de Administración la usan el administrador y el encargado: `admin-contacts.tsx`, API `staff/contacts`, migración `20261231001900_store_contacts_v1.sql`.
- Los pedidos se leen en el momento, por celular, y no cuentan los cancelados. La tabla `fastpay_store_contacts` guarda solo lo que agrega la tienda: contactos a mano, etiquetas y la nota.
- Al eliminar una cuenta FastPay se borran las fichas con su celular en todas las tiendas.

Decisión del usuario (2026-12-22): el permiso de promociones, que incluye la casilla del checkout y «Mi cuenta → Promociones», sale con la etapa 2, cuando funcione la baja por BAJA. Así no se publica una promesa que el código todavía no cumple.

Desvíos respecto del diseño, hasta la etapa 2:
- No se muestran la columna «Promociones», el filtro «Con permiso» ni la sección «Promociones» de la ficha.
- El historial muestra solo pedidos; los mensajes llegan con los envíos.
- La nota se guarda con el botón «Guardar nota», y cada etiqueta se quita con su botón «Quitar etiqueta».
- El formulario no lleva el texto sobre el permiso.

### 2026-12-23, etapa 2 (envíos)

Pantallas en `fastpay-web.pen`, pestaña «Promociones» de Administración:
- `Administración, promociones` (Ctrtz): el cupo del mes y el registro de envíos.
- `Administración, nueva promoción` (YB0MX): destinatarios, plantilla, texto, cuándo, vista previa, cupo y costo.
- `Administración, nueva promoción, sin cupo` (R0xLg): el mismo formulario en otro mes, cuando el cupo ya no alcanza.
- `Administración, promociones, en prueba` (hQDSd).
- `Administración, promoción enviada` (okn1F): el estado de cada destinatario.

Reglas que fijan estas pantallas:
- El texto libre de la tienda admite hasta 120 caracteres. El enlace a la tienda lo agrega FastPay, así que la tienda no escribe enlaces.
- Un mensaje que falla no se descuenta del cupo.
- Una promoción programada separa su cupo al programarla.

design-validator: APROBADO en la tercera revisión.
- Corregido en la primera: las cifras no coincidían entre pantallas (cupo, envío programado y contactos con permiso). Además, «Enviar ahora» y «Programar» medían 40 px de alto y pasaron a 48.
- Corregido en la segunda: el cupo no descontaba lo reservado por el envío programado. Ahora dice «Quedan 127» y aclara que hay 22 reservados.
- La última revisión marcó el radio 10 de algunos nodos, pero son los círculos de 20 px de las opciones, que la regla permite.
- No se agregó la opción de recortar los destinatarios cuando no alcanza el cupo: la tienda elige a quién escribir.

### Etapa 2 en código (2026-12-23)

Se programó todo con un WhatsApp simulado (decisión del usuario). `PROMO_WHATSAPP_PROVIDER` vacío apaga todo: la casilla del checkout, «Mi cuenta → Promociones», el permiso en Contactos y la pestaña «Promociones». `simulated` solo arranca en staging: en producción la API se niega. `meta` exige el número, el token, el secreto de la app, el token de verificación y las dos plantillas aprobadas.
- API: módulo `apps/api/src/promotions` y migración `20261231002000_store_promotions_v1.sql` (`platform_plans.promo_quota` 100/250/500, permisos, envíos y mensajes).
- El envío lo hace un despachador cada 30 segundos, y al momento con «Enviar ahora». Antes de cada mensaje vuelve a comprobar el permiso.
- En modo simulado, un número que termina en 0000 falla y los demás quedan «Entregado» al instante. «BAJA» se prueba con `POST /api/v1/promotions/simulated/inbound`.
- e2e: `store-promotions.spec.ts`. La tienda de prueba no tiene plan: la prueba le paga uno mientras corre y lo quita al final.

Contactos: se suman la columna y el filtro «Con permiso», la sección «Promociones» de la ficha y los mensajes en el historial. Los desvíos de la etapa 1 sobre el permiso quedan resueltos.

Desvíos respecto del diseño:
- La promoción no tiene un nombre aparte. El registro y el detalle usan el texto de la oferta como título, y «Volver a comprar» se titula «Novedades desde tu última compra».
- La vista previa de «Volver a comprar» saluda a «Ana» como ejemplo, porque cada destinatario recibe su propio nombre.
- «Ver mi plan» solo lo ve el administrador; el encargado lee «Quien administra la tienda puede pagar el plan en Mi plan.».
- Los estados «En cola», «Enviado» y «No se envió» (el permiso se retiró antes del envío) no están dibujados; usan el chip gris.
- La tienda sin plan ve la misma pantalla que la tienda en prueba (hQDSd).

design-validator sobre el código (sección G): APROBADO en la segunda revisión. En la primera se corrigió: la casilla del checkout pasó a usar los tokens, se agregó el título «Envíos» sobre el registro, el historial del contacto mezcla promociones y pedidos por fecha, «Falló» tiene su propio chip y la columna «Pedidos» usa cifras tabulares.
