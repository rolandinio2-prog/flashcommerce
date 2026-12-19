# Cómo atender pedidos sobre datos personales

Para el equipo de FastPay que responde `privacidad@fastpay.com.bo`. La Política de privacidad promete que una persona puede ver, corregir o eliminar sus datos, eliminar su cuenta y dejar de recibir promociones escribiendo a ese correo.

## Qué falta para poder cumplirlo

Hasta resolver estos puntos, no se publica la Política:

- [x] **Programar la eliminación.** La persona la hace en «Mi cuenta», «Eliminar mi cuenta». No la hagas borrando filas en la base: quedan datos en otras tablas y se pueden dañar cuentas ya cerradas.
- [ ] **Decidir qué se conserva y por cuánto tiempo**, con el contador o el abogado. Ver «Qué pasa con cada dato».
- [ ] **Aprobar los plazos** de la sección «Plazos». Son una propuesta.
- [ ] **Nombrar un responsable** y un reemplazo que revisen el correo cada día hábil.

## Pasos para cualquier pedido

1. **Anótalo** en el registro: fecha, qué pide y un número. No copies documentos ni cuentas bancarias.
2. **Responde que lo recibiste** (mensaje 1).
3. **Confirma que es la persona.** Escribe por WhatsApp, desde el número de FastPay, al celular de la cuenta o del pedido, y pide que confirme. Que el correo parezca correcto no alcanza.
   - Si ya no tiene ese celular, no sigas: pásalo al responsable.
   - Nunca pidas el código de ingreso, una contraseña ni una foto del carnet.
   - Si escribe otra persona en su nombre, pásalo al responsable.
4. **Haz lo que pide**, según las secciones de abajo.
5. **Avisa que terminaste** (mensaje 2, 3 o 4) y anota la fecha de cierre.

Si no puedes confirmar quién es, no digas si esa cuenta existe ni muestres ningún dato.

## Plazos (propuesta, falta aprobarla)

| Pedido | Primera respuesta | Terminado |
|---|---|---|
| Dejar las promociones | 1 día hábil | 2 días hábiles |
| Ver o corregir datos | 1 día hábil | 10 días hábiles |
| Eliminar datos o la cuenta | 1 día hábil | 10 días hábiles |

## Dejar de recibir promociones

Hoy FastPay no envía promociones, solo guarda quién las aceptó. Igual se quita el permiso, para que no reciba la primera. No hace falta dar motivos.

Lo hace la persona con acceso al servidor. Cambia `70000000` por el celular de la cuenta, con 8 dígitos:

```sql
update public.fastpay_customers
   set marketing_accepted_at = null
 where phone_normalized = '70000000' and status = 'ACTIVE';
```

- `UPDATE 1`: listo.
- `UPDATE 0`: ese celular no tiene una cuenta FastPay activa. Revisa el número.

Los avisos de un pedido no son promociones y siguen llegando. Los avisos de vivos de una tienda se quitan en esa tienda, dejando de seguirla.

## Ver o corregir datos

- **Ver:** envía solo los datos de esa persona, al celular o correo ya confirmado. No incluyas notas internas ni datos de la tienda o del repartidor.
- **Corregir el nombre o el correo:** lo hace la persona con acceso al servidor.
- **Cambiar el celular:** no se hace a mano, porque con ese número se ingresa a la cuenta. Pásalo al responsable.

## Eliminar la cuenta

La elimina la propia persona, con un código que llega a su celular: **Mi cuenta**, **Eliminar mi cuenta**. Respóndele con esos pasos (mensaje 6) y cierra el pedido cuando confirme que pudo.

FastPay no la deja eliminar mientras tenga:

- un pedido en curso;
- una devolución pendiente de transferir;
- una subasta que va ganando, o que ganó y no pagó;
- una reserva de mesa vigente.

La pantalla le dice qué falta. Ayúdala en estos casos:

- **Ya recibió el pedido y sigue en curso:** pide a la tienda que lo cierre.
- **No reconoce la reserva:** pide a la tienda que la cancele.
- **Ya no tiene ese celular:** pásalo al responsable.

### Qué pasa con cada dato

Esto es lo que hace hoy el sistema. Lo que dice **Por decidir** se conserva hasta que se apruebe un plazo.

| Dato | Qué pasa |
|---|---|
| Nombre, celular y correo de la cuenta | Se eliminan |
| Ingreso con Google o Apple, y sesiones abiertas | Se eliminan; en Apple también se retira el permiso |
| Cuentas en cada tienda (nombre y celular) | Se eliminan |
| Tiendas que sigue y avisos al celular | Se eliminan |
| Nombre en mensajes de vivos y en pujas | Se quita el nombre |
| Pedidos: nombre, celular, dirección y notas | Se quitan; quedan productos, montos y fechas. También en los pedidos terminados que hizo sin cuenta con ese celular |
| Encomiendas: nombre, carnet y celular de quien recoge | **Por decidir** con el contador o abogado |
| Reservas de mesa: nombre, celular y notas | Se quitan |
| Devoluciones: titular, documento y cuenta bancaria | **Por decidir** con el contador o abogado |

Dile siempre a la persona qué se conserva y por qué.

### Copias de seguridad

Las copias diarias de la base se borran a los 14 días. Un dato eliminado sigue en ellas ese tiempo. Si hay que restaurar una copia, se repiten las eliminaciones y las bajas de promociones hechas después de esa copia: por eso importa el registro.

Antes de publicar hay que eliminar también las copias manuales de septiembre de 2026, que no se borran solas.

## Quien compró sin cuenta

Puede pedir lo mismo. Pídele el número de pedido y la tienda, y confirma por el celular de ese pedido.

## Dueños de tiendas, personal y repartidores

Pásalo siempre al responsable. Pueden tener depósitos, comisiones o entregas pendientes.

## Mensajes

**1. Recibido**

> Hola, recibimos tu pedido. Para proteger tus datos, primero vamos a confirmar que eres tú: te escribiremos por WhatsApp al celular que usaste en FastPay. Nunca te pediremos tu código de ingreso ni una contraseña.

**2. Promociones**

> Listo, ya no recibirás promociones de FastPay. Te seguiremos avisando cómo va cada pedido que hagas.

**3. Datos corregidos**

> Listo, corregimos tus datos. Si ves algo más que no esté bien, responde a este mensaje.

**4. Cuenta eliminada**

> Eliminamos tu cuenta de FastPay y tus datos personales. Conservamos [qué y por qué], porque la ley nos obliga. Nuestras copias de seguridad se borran solas a las dos semanas.

**5. Falta terminar algo**

> Todavía no podemos eliminar tu cuenta porque tienes [un pedido en curso / una devolución pendiente / una subasta sin pagar / una reserva vigente]. Cuando termine, podrás eliminarla en Mi cuenta, Eliminar mi cuenta.

**6. Cómo eliminar la cuenta**

> Para eliminar tu cuenta, ingresa a FastPay, abre Mi cuenta y elige Eliminar mi cuenta. Te enviaremos un código a tu celular para confirmar que eres tú. Es definitivo. Si algo no te deja, responde a este mensaje y te ayudamos.
