# FastPay Envíos (flota independiente)

FastPay Envíos es el producto `DELIVERY` vendido por separado. Sirve a una empresa de envíos o mensajería, por ejemplo un courier con 20 motos, y también a una tienda con sus propias motos. Incluye la app del repartidor, el monitor, el despacho, la administración, las cobranzas y los pagos.

## Decisiones del usuario (2026-12-23)

1. **Cobro a través de FastPay.** La empresa de envíos cobra por medio de FastPay, porque FastPay le da el servicio completo:
   - la app del repartidor;
   - el monitor;
   - la gestión;
   - las cobranzas.

   Se usa el mismo esquema de liquidaciones que con las tiendas (opción B, LQ1 a LQ5): FastPay recibe el dinero y lo deposita en el corte diario.
2. **Una tienda con motos propias usa la misma herramienta.** Si una tienda de ropa tiene 2 motos y contrata un plan con envíos, administra esas 2 motos con las mismas pantallas que usa una empresa de envíos.
3. **Ganancia de FastPay: solo la suscripción** (confirmado el 2026-12-23). FastPay no cobra nada por envío.
4. **Un repartidor trabaja para varias empresas.** Puede estar en la flota de una empresa de envíos y en la de una o más tiendas.
5. **La marca de la empresa.** Cualquier empresa con la suscripción usa FastPay como servicio de entrega. Ejemplo: el courier «El Correcaminos» entrega con FastPay. La app del repartidor es la de FastPay y muestra la empresa para la que trabaja en ese momento. El comprador y la tienda ven «Envío por El Correcaminos».
6. **Un envío a la vez** (2026-12-23). El repartidor no puede tomar un pedido de una tienda y otro de otra para aprovechar la ruta. Primero se adjudica un envío, lo entrega y queda libre; recién entonces puede tomar el siguiente, sea de la misma flota o de otra.

## Situación actual (revisión del 2026-12-23)

**Ya existe:**
- El motor de envíos: despacho, app del repartidor, comprobante con código, seguimiento y efectivo.
- Las liquidaciones LQ4 a repartidores.
- La etapa D1a: clientes de mensajería cargados a mano, tarifas, solicitudes, estados de cuenta y pagos a repartidores.

**Lo que hay que cambiar:**
- El repartidor pertenece a una sola tienda (`delivery_drivers.tenant_id`), y el monitor y el tiempo real se limitan a una sucursal.
- No hay turnos ni disponibilidad, y la ubicación se guarda solo mientras hay un envío activo.
- Una tienda no puede contratar a una empresa de envíos de FastPay.
- La empresa de envíos es «una tienda» más: no tiene un tipo de negocio ni un plan propios.

**Riesgos del tiempo real:**
- Las funciones que publican no capturan errores, así que un fallo de Realtime rompe la escritura del GPS o del estado.
- Cada ubicación se envía a todas las sesiones del personal de la sucursal.
- El GPS toma un bloqueo compartido sobre las sesiones.

## Modelo

- **Flota.** Es un negocio con el producto `DELIVERY`. Una empresa de envíos es una flota. Una tienda que tiene sus propias motos también es una flota de sí misma, con el mismo modelo, las mismas pantallas y los mismos permisos.
- **Repartidor.**
  - Es una sola persona en FastPay, con su celular verificado, su documento y su cuenta bancaria.
  - Tiene una membresía por cada flota, con su estado y su regla de pago.
  - Los repartidores de hoy pasan a ser membresías de su tienda.
- **Turno.**
  - El repartidor entra en turno con una flota a la vez.
  - Mientras está en turno, comparte su ubicación aunque no tenga pedido, y la flota lo ve como «disponible», «en camino» o «en pausa».
  - Fuera de turno, no se guarda su ubicación.
- **Contrato entre tienda y flota.**
  - La tienda elige una empresa de FastPay Envíos y ambas aceptan una tarifa.
  - Los envíos de la tienda entran en el despacho de esa flota.
  - La tienda sigue viendo el estado y el seguimiento.
- **Dinero.**
  1. El comprador paga a FastPay.
  2. FastPay acredita a la tienda la venta, menos la comisión de la tienda.
  3. La tarifa del envío se acredita a la flota.
  4. La flota paga a sus repartidores con la regla de LQ4.
  5. Cada uno recibe su depósito en el corte diario.

  El efectivo contra entrega sigue las reglas de LQ4. Los clientes cargados a mano (D1a) siguen con sus estados de cuenta.

## Etapas

| Etapa | Qué incluye | Depende de |
|---|---|---|
| E0 | **Corrección del tiempo real:** capturar los errores al publicar, enviar solo a quien tiene el monitor abierto y quitar el bloqueo del GPS. | Nada |
| E1 | **Repartidor único con membresías por flota:** migración de los repartidores actuales, ingreso del repartidor que elige la flota y retiro de una flota. | E0 |
| E2 | **Turnos y disponibilidad:** ubicación mientras está en turno y despacho que solo ofrece envíos a quien está disponible. | E1 |
| E3 | **Consola de flota (web y celular):** mapa de toda la flota y todas sus bases, despacho, repartidores, turnos y el tiempo real por flota. | E2 |
| E4 | **Contrato entre tienda y flota:** directorio de empresas, tarifa, asignación de los envíos de la tienda a la flota y «Envío por …» en el seguimiento. | E3 |
| E5 | **Cobros a través de FastPay:** la tarifa del envío entra en el saldo de la flota, la flota paga a sus repartidores en el corte diario y se aplica el efectivo. | E4, LQ4 |
| E6 | **Planes y alta de una empresa de envíos:** «Crear mi empresa de envíos» y planes según el tamaño de la flota. | E3 |

Cada etapa con pantallas sigue el ciclo de siempre:
1. diseño en Pencil;
2. design-validator;
3. aprobación del usuario;
4. código;
5. staging;
6. producción.

El área tiene su propio documento en `design/web/fastpay-web.pen` y en `design/app/fastpay-app.pen` (App repartidor).

## E1, repartidor único (decisiones del 2026-12-23)

- **Ingreso:** el repartidor escribe su celular y recibe un código de 6 dígitos por SMS, igual que el comprador. Siguen las reglas de la skill `fc-auth-seguridad` §4 y §5: vence en 5 minutos, 5 intentos, límites de envío y nunca se registra el código. Ya no hay código de flota, código de repartidor ni contraseña.
- **Sumar a una flota:** la flota escribe el celular y el repartidor recibe una invitación en su app («El Correcaminos te invitó»). La acepta o la rechaza. Nadie queda en una flota sin aceptar.
- **Cuenta para depósitos:** es una sola por persona. FastPay la verifica una vez, y todas sus flotas le depositan ahí en el corte diario.

## E2, turnos (decisiones del 2026-12-23)

- **Sin nadie en turno:** el despacho automático ofrece el envío solo a quien está en turno y disponible. Si no hay nadie, el pedido queda sin repartidor, la tienda ve «Nadie en turno» y puede asignarlo a mano a cualquier repartidor activo de su flota.
- **Fin del turno:** lo termina el repartidor con «Terminar turno». Si la app no manda ubicación durante 15 minutos y no hay un envío en curso, el turno se cierra solo.
- **Ubicación en turno sin envío:** se guarda solo la última posición, sin recorrido. El recorrido se guarda solo durante un envío y se borra a los 90 días, como hoy.
- **Privacidad:** la política dice hoy que la ubicación se envía «mientras lleva un pedido». El PR de código de E2 cambia ese texto (skill `fc-textos-legales`), y el abogado lo revisa antes de publicarlo.

### E2 en Pencil (2026-12-23, pendiente de aprobación)

- App repartidor (`design/app/fastpay-app.pen`, fila y=4200): `Entregas, fuera de turno` MB894, `Entregas, en turno` nO0Nc, `Entregas, en pausa` B3M3fi, `Entregas, turno cerrado sin señal` S0PiTO, `Entregas, sin permiso de ubicación` j2fzi, `Entregas con envío, en turno` MHrOO. El chip de la cabecera («GPS activo») pasa a mostrar el estado del turno.
- Web (`design/web/fastpay-web.pen`): `Ops, envíos, nadie en turno` P9w0Sw y `Ops, envíos, repartidores en turno` i1nAy (copias de S189u con el aviso y la sección «Repartidores»).
- Estados, iguales en la app y en Ops: «Disponible» (verde), «En entrega» y «En pausa» (gris), «Fuera de turno» (gris, sin ícono).
- Validación: design-validator, «aprobado con observaciones», sin FAIL. Se corrigieron sus 4 avisos: «En entrega» gris en las dos apps, el chip «Fuera de turno» ya no usa el ícono de pausa, la sucursal entra en una línea y el consejo de la pausa ya no repite el texto. Los avisos de recorte de `ctx.problems` eran medidas viejas; las capturas muestran todo en su lugar.

## E3, consola de flota (decisiones del 2026-12-25)

- **Dónde:** una pestaña nueva «Flota» en Ops, con la misma sesión del personal. Se usa en computadora y se adapta al celular (390 px). No hay app aparte.
- **Quién la ve:** el administrador ve y despacha en todas las bases (sucursales) de la flota. El encargado ve solo su sucursal. El cajero no la ve.
- **Contenido:** mapa con las bases y los repartidores en turno (última posición), lista de repartidores con su estado de turno, envíos que esperan repartidor y asignación a mano desde la consola.
- **Tiempo real:** la consola consulta cada 15 segundos. No se abre un canal de Realtime por flota; el monitor de envíos de cada sucursal sigue como está.

### E3 en Pencil (2026-12-25, pendiente de aprobación)

- Web (`design/web/fastpay-web.pen`, página W2 Ops, fila y=3400): `Ops, flota` IrZHZ, `Ops, flota, asignar envío` fJUTc, `Ops, flota, nadie en turno` Hu7av y `Ops, flota, celular` JDIYN (390, encargado de una base).
- En las maquetas, «Flota» (ícono radar) ocupa el lugar de «Videos» en la franja; el componente de la franja no cambió. En código, la pestaña se muestra con `delivery.read` y el producto `DELIVERY`.
- La ventana de asignar ordena a los disponibles por distancia de su última posición a la base del pedido. Los que están fuera de turno van aparte («lo verá al abrir su app»). Toda la fila se puede tocar.
- Validación: design-validator, «aprobado con observaciones». Corregí sus 2 FAIL (un repartidor de otra base en la vista del encargado y los números que no cuadraban con la lista) y sus avisos: radio de los pines de base a 12, etiqueta y leyenda en el mapa del celular, ícono distinto para Flota y Seguimiento, y nombres de las capas.

### E3 en código (2026-12-25, rama `feat/envios-e3`)

- API: `GET /ops/fleet` y `PATCH /ops/fleet/deliveries/:id/assignment` (`delivery-fleet.service.ts`). El administrador recibe todas las sucursales activas (`scope: ALL`); el encargado, solo la suya (`BRANCH`); cualquier otro rol recibe 403. La asignación resuelve la sucursal del envío y usa las mismas reglas que Ops › Envíos.
- Posición: la última del turno abierto (`delivery_driver_shifts.last_*`). Fuera de turno no se manda. Sin migración nueva.
- Web: pestaña «Flota» en Ops (`ops-fleet-panel.tsx`, `ops-fleet-map.tsx`), visible para administrador y encargado con `delivery.read` y el producto `DELIVERY`. Mapa con Leaflet (funciona sin WebGL). Se actualiza cada 15 segundos.
- La base de cada sucursal es su punto de salida (`branches.delivery_origin_*`). Una sucursal sin ese punto aparece en el filtro, pero no en el mapa.
- **Desvío:** en la ventana de asignar, el segundo grupo dice «Fuera de turno o en pausa: lo verá al abrir su app», porque también lista a quien está en pausa.
- **Desvío:** en el celular la tarjeta «Fuera de turno» se oculta, como en JDIYN, que muestra 3 números.
- **Desvío:** la ventana de asignar lista solo a los repartidores habilitados en la sucursal del envío, porque la API (como en Ops › Envíos) solo asigna a quien está en esa sucursal. Por eso las opciones no llevan el chip de la base. Si se quiere despachar entre bases, es un cambio de regla para E4.
- e2e: `fleet-console.spec.ts` (alcance por rol y posición solo en turno).

## E4, contrato entre tienda y flota (decisiones del 2026-12-25)

- **Directorio por ciudad:** la empresa de envíos que lo activa aparece en la lista de su ciudad, con sus zonas y su tarifa. La tienda le manda una solicitud y la empresa la acepta o la rechaza.
- **Tarifa de la flota por zona:** la empresa publica su tarifa por zona, como las zonas de envío de hoy. La tienda la acepta al contratar. Si la tarifa cambia, la tienda tiene que aceptarla de nuevo.
- **Propias primero:** si la tienda tiene repartidores propios en turno, el envío se les ofrece primero. Si nadie lo acepta en unos minutos, o no hay nadie en turno, pasa a la flota contratada.
- **Por sucursal:** cada sucursal tiene su propio contrato, porque una empresa cubre ciertas zonas.
- Queda para después: asignar un envío a repartidores de otra base de la misma flota (desvío de E3).

### E4 en Pencil (2026-12-25, aprobado)

- Web (`design/web/fastpay-web.pen`, página V6 Delivery externo, fila y=1200): `Administración, delivery, elegir empresa de envíos` NPuR9, `Administración, delivery, solicitud enviada` PNv3f, `Administración, delivery, empresa contratada` E4Zot (con tarifa nueva para aceptar) y `Administración, flota, tiendas que te contratan` l3t55 (solicitudes, clientes, directorio y tarifa).
- App clientes (`design/app/fastpay-app.pen`): `Seguimiento, envío por empresa` H4YFlk, copia de JoCwX con «Envío por El Correcaminos».
- La empresa es una tercera opción en «¿Quién lleva tus pedidos?». La tarifa de la flota son sus zonas de envío, medidas desde su base. Mientras la tienda no acepta una tarifa nueva, sus envíos no pasan a la flota.
- Validación: design-validator, «aprobado con observaciones». Corregí su FAIL (el chip tapaba el texto de la solicitud) y sus avisos: chip repetido, pestañas de tienda en la Administración de la flota y el título de la tarifa mientras se espera la respuesta.

### E4 en código (2026-12-25, rama `feat/envios-e4`)

- Migración `20261231002400_fleet_contracts_v1`: `delivery_fleet_profiles` (directorio y base de la flota), `delivery_fleet_contracts` (un contrato vivo por sucursal) y en `deliveries` el enlace con la copia en la flota (`fleet_delivery_id`, `source_delivery_id`). Un cambio en las zonas de la base sube la versión de la tarifa.
- API `/staff/fleet-contracts` (solo administrador): directorio, solicitud, cancelar, terminar, aceptar tarifa nueva; del lado de la flota, perfil, aceptar y rechazar. Al aceptar, la sucursal queda como cliente de mensajería de la flota.
- Paso a la flota (`delivery-fleet-handoff.service.ts`, cada 15 s): si el pedido está listo, pagado y sin repartidor propio en 3 minutos (o sin nadie propio en turno), se crea un pedido de mensajería en la flota con la tarifa de su zona. Los estados de la copia vuelven al envío de la tienda; si la flota cancela, el envío vuelve a la tienda.
- El seguimiento del comprador sigue la posición de la copia y muestra «Envío por» y el nombre de la empresa. Se sumó esto a la Política de privacidad (borrador, falta el abogado).
- **Desvío:** la tabla de tarifa muestra zona, precio y tiempo; no hay columna «Hasta km», porque las zonas son áreas, no distancias.
- **Desvío:** el directorio lista las flotas a 40 km de la sucursal, porque las sucursales no tienen un campo de ciudad.
- **Desvío:** solo pasan a la flota los pedidos pagados con QR, sin cobro en efectivo. El efectivo espera a E5 (dinero por FastPay).
- **Desvío:** la opción «Una empresa de envíos» de la lista es informativa; el estado del contrato se ve en su tarjeta debajo. La tarjeta dice «esta sucursal» en lugar del nombre.
- **Desvío:** con tarifa nueva, el aviso no dice desde qué fecha ni cuánto cobraba antes (la API no guarda la fecha de vigencia); la tabla muestra el precio anterior y el nuevo por zona.
- **Desvío:** mientras la solicitud espera no se muestra «Envíos este mes», porque todavía no hay envíos.
- **Desvío:** terminar el contrato y cancelar la solicitud se confirman con la ventana del navegador. Queda para cambiar por un diálogo propio.
- e2e: `fleet-contract.spec.ts` (directorio, solicitud, aceptar, roles y tarifa nueva).

## E5, cobros a través de FastPay (decisiones del 2026-12-25)

- **Tarifa:** sale del saldo de la tienda. Por cada envío entregado por la empresa, FastPay descuenta la tarifa de la zona del saldo de la tienda y la suma al saldo de la empresa en el corte diario, como el pago al repartidor de LQ4. La tienda cobra a su cliente el envío que ella elija.
- **Efectivo:** las empresas también llevan pedidos con cobro contra entrega. Su repartidor cobra y rinde a la empresa. El efectivo cobrado se descuenta del saldo de la empresa y se suma al de la tienda. Lo que el repartidor no rinda a la empresa se descuenta de su depósito, con la regla de deuda de LQ4.
- **Repartidores de la empresa:** cada envío entregado descuenta del saldo de la empresa lo que gana el repartidor según la regla de pago de esa empresa (LQ4). FastPay se lo deposita en el corte diario.
- **Devolución (LQ5):** la empresa conserva su tarifa, porque el viaje se hizo. La devolución sale solo del saldo de la tienda.
- Si el saldo de la empresa queda negativo (por ejemplo, efectivo que se le descuenta), la deuda pasa a los días siguientes, como en LQ4.

### E5 en Pencil (2026-12-25, aprobado)

- Web (`design/web/fastpay-web.pen`, junto a LQ4): `Administración, liquidaciones con empresa de envíos` A1AQc2 (tienda: tarifa que sale de su saldo y efectivo que la empresa cobró por ella) y `Administración, flota, liquidaciones` t2Ad7 (empresa: tarifas, salidas y neto por día, pagos a repartidores y efectivo de tiendas). Son copias de Ek8tX.
- Validación: design-validator, «aprobado con observaciones», sin errores de cálculo. Corregí su FAIL (la ayuda decía que el efectivo no pasa por aquí) y sus avisos: subtítulo con los envíos, de dónde viene el efectivo, columna «Salidas», signos «−» en lo que sale del saldo, y una nota para la devolución y el neto negativo.
- Para el código: si el neto con la empresa sale negativo, el pie dice «Resta de tu saldo». Con 0 envíos en el día, la tarjeta de la empresa no se muestra.

### E5 en código (2026-12-25, rama `feat/envios-e5`)

- Migración `20261231002500_fleet_settlements_v1`: movimientos `FLEET_FEE` (la tarifa: − en la tienda, + en la empresa) y `FLEET_CASH` (el efectivo: + en la tienda, − en la empresa) en `tenant_ledger_entries`, uno por envío (`fleet_delivery_id`). La vista `fleet_settlement_pending` lista los envíos entregados por una empresa que faltan registrar. `driver_earnings_pending` cuenta también las copias de la empresa, aunque su pedido no tenga pago con QR.
- Se registran en el corte del día (`closeFleetDay`, dentro de `closeDriverDay`), igual que los pagos a repartidores de LQ4. Antes del corte, la pantalla muestra lo del día como proyección.
- Efectivo: el paso a la empresa ahora acepta pedidos con cobro contra entrega. La copia lleva su cobro `DRIVER_COD`; el repartidor de la empresa lo cobra y lo rinde a la empresa (LQ4 de la empresa). Cuando la copia se entrega con el cobro hecho, el pago del pedido de la tienda queda pagado.
- `GET /ops/settlements` devuelve `fleet` (empresas que llevaron envíos de la tienda hoy, o tiendas para las que llevó la empresa) y, por día, `fleetFees` y `fleetDeliveries`.
- Web, Administración › Liquidaciones: tarjeta «Envíos por {empresa}» para la tienda; para una empresa sin ventas propias, «Envíos por día» con Tarifas, Salidas y Neto, «Sin comisión» y «Efectivo de tiendas».
- **Desvío:** el subtítulo de Administración no cambia, porque es el mismo para todas las secciones.
- **Desvío:** una empresa que también vende (tiene pedidos con QR) ve la tabla de ventas; sus tarifas entran igual en el neto y en el saldo.
- Validación sección G: «aprobado con observaciones». Corregí los textos: «Tarifas de hoy» (o el rango de días), «Ventas de hoy» sin la fecha cuando sigue el detalle de envíos, y la ayuda de la cuenta y de los pagos a repartidores para la empresa.
- e2e: `fleet-contract.spec.ts` comprueba además que Liquidaciones reconoce a la empresa. El cálculo con envíos reales se probó en staging dentro de una transacción revertida.

## E6, planes y alta de una empresa de envíos (decisiones del 2026-12-25)

- **Cobro:** monto fijo mensual según el tamaño de la flota, contando los repartidores activos. FastPay sigue sin cobrar por envío.
- **Tramos:** Flota chica, hasta 5 repartidores, Bs 200; Flota mediana, hasta 20, Bs 450; Flota grande, hasta 60, Bs 900.
- **Alta:** desde «Crear mi negocio», la misma alta de tiendas, con la opción «Soy una empresa de envíos». Se salta el catálogo y la tienda, y pide la base y las zonas. Tiene los mismos 30 días de prueba.
- **Límite:** al llegar al máximo de repartidores del plan, «Invitar repartidor» pide cambiar de plan. Los repartidores que ya trabajan siguen trabajando.

### E6 en Pencil (2026-12-25, aprobado)

- `design/marketplace/fastpay-marketplace.pen`: `Crear mi negocio, empresa de envíos, plan (celular)` GsUx5 (elige «Una tienda» o «Una empresa de envíos» y los tres planes de flota), `Crear mi negocio, empresa de envíos, negocio (celular)` XjfHa (nombre, ciudad y dirección de la base), `Primeros pasos, empresa de envíos (celular)` N6aqz y `Mi plan, empresa de envíos (celular)` Q513m («12 de 20 repartidores»).
- `design/web/fastpay-web.pen`: `Administración, equipo, límite de repartidores del plan` ySgsV (con 5 de 5, el formulario de invitar se cambia por «Cambiar a Flota mediana»).
- Los tres planes incluyen lo mismo; solo cambia el límite de repartidores, para no prometer funciones que no existen.
- Regla (aprobada por el usuario el 2026-12-25): las invitaciones pendientes cuentan para el límite, para que no se pueda pasar con invitaciones.
- Las zonas se crean en Primeros pasos, no en el alta: el alta solo pide la base, como la tienda que crea sus productos después.
- Validación: design-validator, «aprobado con observaciones», sin FAIL. Sus avisos quedan resueltos con las dos notas de arriba; «Ver mi tienda» está oculto en N6aqz.

### E6 en código (2026-12-25, rama `feat/envios-e6`)

- Migración `20261231002600_fleet_plans_v1`: `platform_plans.kind` (STORE o FLEET) y `max_drivers`; planes FLOTA_CHICA (5, Bs 200), FLOTA_MEDIANA (20, Bs 450) y FLOTA_GRANDE (60, Bs 900), con el producto DELIVERY; `seller_signups.kind` y `base_address`; función `tenant_driver_room_v1` (repartidores activos más invitaciones pendientes).
- Alta: «Una tienda / Una empresa de envíos». La empresa no tiene tienda en línea ni subdominio; su sucursal se llama «Base» y lleva la dirección que escribió; se crea su perfil de flota sin listar.
- Límite: invitar, crear o reactivar un repartidor responde 409 al llegar al tope. Cambiar a un plan donde la flota no cabe, o de otro tipo, se rechaza.
- Administración de una empresa: sin Catálogo, Productos, Tienda, Contactos ni Promociones; Primeros pasos de 4 pasos (N6aqz); Mi plan con «N de M repartidores» (Q513m); Equipo con la tarjeta del límite (ySgsV).
- Desvío: Primeros pasos marca «Invita a tus repartidores» como listo con la primera invitación, no al aceptarla, porque el límite también las cuenta.
- Desvío: en la tarjeta del límite, el botón nombra el plan más barato donde cabe uno más; un encargado (sin acceso a Mi plan) ve «Pide a un administrador que cambie el plan».
- Desvío: con Flota grande no hay plan más grande; la tarjeta del límite dice «Ya tienes el plan más grande: escríbenos para sumar más repartidores.» y no muestra botón.
- Desvío: en Mi plan, si se puede subir pagando la diferencia, la nota usa el texto que ya existía («Subir de plan se activa al pagar la diferencia…») y suma «Para bajar de plan, tu flota debe caber en el nuevo límite.».
- Validador (sección G, 2026-12-25): aprobado con observaciones; se corrigieron los textos de N6aqz y Q513m, el formato de dinero y los estilos en línea. Pencil actualizado el 2026-12-26: se quitaron Rubro y subdominio de XjfHa y «Ver mi tienda» de N6aqz, como en el código. N6aqz suma «Editar» en el paso de zonas (como el código), crece con su contenido para que la barra de pestañas no se corte, y sus capas tienen nombres nuevos. Validador: aprobado con observaciones, todas corregidas.
- Textos legales: los Términos no nombran a las empresas de envíos (hablan de «lo que publicas y vendes»). No se cambiaron; queda para la revisión del abogado.
- e2e: `fleet-signup.spec.ts` (alta, Primeros pasos, plan, límite con la sexta invitación, no pasar a un plan de tienda).

## Pendiente de decidir

- Nada por ahora.

## E0 en código (2026-12-23)

- Migración `20261231002100_delivery_monitor_listeners_v1.sql`:
  - tabla `delivery_monitor_listeners`, donde la API registra la sesión al firmar el pase de Realtime (vence a los 5 minutos y la página lo renueva antes);
  - las dos funciones que publican envían solo a esas sesiones;
  - un error de Realtime ya no hace fallar el guardado del GPS ni el cambio de estado;
  - el GPS bloquea solo las filas de `delivery_monitor_listeners`.
- Cerrar sesión, desactivar al usuario o retirarle la sucursal borra sus filas en `delivery_monitor_listeners`, por disparadores en las tres tablas del personal. Se mantiene la garantía de la migración `20261005000100`: después de la revocación no sale ningún mensaje nuevo a esa sesión.
- Probado en la base de staging dentro de una transacción deshecha:
  - sin el monitor abierto no se envía nada;
  - con el monitor abierto llega LOCATION_UPDATED;
  - al cerrar sesión o al retirar la membresía se borra el registro.

### E1 en Pencil (2026-12-23)

- App repartidor (`design/app/fastpay-app.pen`, fila y=3000): `Ingreso con celular` ZYBvx, `Ingreso, código` YozmY, `Elegir flota` K1vzY, `Mi cuenta con flotas` QOZzk, `Mi cuenta, cambiar de flota con envío en curso` ySaCl, `Elegir flota, sin flotas` nJd7k.
- Web (`design/web/fastpay-web.pen`): `Administración, equipo, repartidores, invitar` zdUnk (copia de za7Dk).
- Validación: la primera pasada salió RECHAZADO por tres puntos, ya corregidos:
  - el ejemplo del celular ocupaba dos líneas: ahora es «Ej.: 70012345»;
  - «Confirmar código» ahora dice «Ingresar», y «Entra con su celular» ahora dice «Ingresa con su celular» (fc-auth-seguridad §9);
  - el número tenía un espacio de más.

  Las marcas de recorte que pone Pencil en K1vzY y QOZzk no se ven en las capturas.

### E1 en código (2026-12-23, rama `feat/envios-e1`)

- Migración `20261231002200_driver_people_fleets_v1.sql`:
  - `delivery_driver_people`: la persona, con su celular y la flota con la que trabaja ahora.
  - `delivery_drivers.person_id`: cada flota mantiene su propia fila, con su pago, sus sucursales y su historial.
  - `delivery_driver_person_sessions`: las sesiones de ingreso con celular.
  - `delivery_driver_invitations`: las invitaciones.
  - `driver_bank_accounts.person_id`: una sola cuenta bancaria por persona.
  - Cada repartidor existente recibe su propia persona, sin celular. No se unen filas solo porque coincida el celular escrito por la tienda: la revisión de seguridad lo marcó y lo prohíbe fc-auth-seguridad §3. Un repartidor antiguo pasa al ingreso con celular cuando una flota lo invita y él acepta.
- Un envío a la vez entre flotas:
  - `delivery_driver_free_v1` deja fuera del despacho automático a quien lleva un envío de otra flota o eligió otra flota.
  - El trigger de `delivery_assignments` rechaza `DRIVER_BUSY_OTHER_FLEET` en cualquier camino. En Ops, ese rechazo se muestra como un 409 con un mensaje claro.
- API:
  - Ingreso: `driver/auth/phone/status|code|verify`, con el propósito de código `DRIVER_LOGIN`. El código de un comprador no abre la app del repartidor.
  - Flotas: `driver/fleets` (ver, aceptar o rechazar invitaciones, `start`, `leave` y `logout`).
  - Tienda: `staff/drivers/invitations` (invitar, `resend` y `cancel`).
- App repartidor: `DriverPhoneGate` (ZYBvx, YozmY, K1vzY, nJd7k) y «Mis flotas» en Mi cuenta (QOZzk, ySaCl).
- Tienda: en Equipo › Repartidores, el formulario «Invitar repartidor», las filas de invitados y «Retirar» (zdUnk).
- Desvíos:
  - Mientras el ingreso con celular esté apagado (producción sin `CUSTOMER_CODE_PROVIDER`), la app y la tienda siguen con código y contraseña. Se cambia solo cuando el envío de SMS está activo.
  - «Reenviar» no manda un SMS. Pone la invitación otra vez arriba en la app; un aviso por SMS costaría y no está decidido.
  - «Editar datos» de un repartidor invitado sigue pidiendo carnet y placa, como antes.
- Validación del código: APROBADO CON OBSERVACIONES. Se corrigieron tres cosas:
  - el foco visible con el código completo;
  - la confirmación al cancelar una invitación;
  - los nombres de flota largos en el botón.

  Se dejan a propósito, como desvíos de zdUnk:
  - la columna «Cuenta para depósitos», que ya existía y sirve a la tienda;
  - los estados «Disponible» y «En entrega» en lugar de «Activo».
- Revisión de seguridad:
  - Hallazgo: la migración unía filas por un celular sin verificar.
  - Corrección: ahora cada fila antigua recibe su propia persona.
  - Consecuencia: si la tienda invita a un repartidor antiguo, se crea una fila nueva en su flota. La tienda retira la anterior.
- Revisión de accesos (2026-12-29), migración `20261231003200_access_review_fixes_v1.sql`:
  - Hallazgo: una flota podía poner una contraseña a un repartidor con celular probado, entrar como él y ver o cambiar la cuenta para depósitos que comparte con sus otras flotas.
  - Corrección: quien probó su celular ingresa solo con él. `reset-credentials` responde 409 y el ingreso con contraseña no lo encuentra, también con el SMS apagado.
  - Pendiente: un repartidor que solo tiene contraseña pertenece a una sola flota, y esa flota todavía puede restablecerla y ver su cuenta. Termina cuando pasa al ingreso con celular.

### E2 en código (2026-12-23, rama `feat/envios-e2`)

- Migración `20261231002300_driver_shifts_v1`:
  - tabla `delivery_driver_shifts`, con un turno abierto por persona;
  - `delivery_driver_available_v1`: en turno ACTIVE, sin envío propio y libre en todas sus flotas;
  - el despacho automático y la cola de espera piden ahora un repartidor disponible.
- API:
  - repartidor: `GET driver/shift` y `POST driver/shift/start|pause|resume|end|location`;
  - Ops: `GET ops/delivery-drivers` suma `shift` (Disponible, En entrega, En pausa o Fuera de turno);
  - `DriverShiftWatchService` revisa cada minuto: cierra con `NO_SIGNAL` el turno sin ubicación por 15 minutos y sin envío en curso, y con `DRIVER_INACTIVE` el de un repartidor retirado;
  - al terminar un turno se borra la última posición;
  - el turno termina también al cambiar de flota, salir de una flota o cerrar sesión, incluido el ingreso con código y contraseña;
  - la ubicación de un envío mantiene vivo el turno.
- App del repartidor: `useDriverShift`, el chip de la cabecera y «Entregas» según el turno (MB894, nO0Nc, B3M3fi, S0PiTO, j2fzi, MHrOO). En turno sin envío manda su posición cada minuto.
- Tienda, Ops › Envíos › «Envíos»: el aviso «Nadie de tu flota está en turno», «Asignar repartidor» y la lista «Repartidores» (P9w0Sw, i1nAy).
- Privacidad: se suma que en turno sin pedido se guarda solo la última posición y que se borra al terminar el turno. El texto de iOS sobre la ubicación dice «mientras estás en turno o tienes un envío»; llega con la próxima versión de la app.
- Desvíos:
  - La tabla de Ops › Envíos sigue mostrando solo los encargos de mensajería; los pedidos que esperan repartidor se eligen en el formulario «Asignar repartidor». La tabla del diseño ya estaba pendiente desde W2.
  - En el celular, con la app en segundo plano y sin envío, el sistema puede dejar de mandar la posición; a los 15 minutos el turno se cierra solo, como se decidió.
- Al desplegar: desde ese momento el despacho automático solo ofrece envíos a quien está en turno. Un repartidor con una versión antigua de la app nativa (sin turnos) solo recibe envíos asignados a mano.
