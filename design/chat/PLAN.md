# Asistente de chat para compradores

Diseño aprobado: `design/app/fastpay-app.pen`, fila y=7700 (ver `design/app/PLAN.md`, «Asistente de chat»).

## Decisiones del usuario (2026-12-21)
- Botón flotante en cada tienda y en el marketplace.
- El asistente de la tienda responde sobre sus productos y pedidos; la ayuda de FastPay responde lo demás.
- Pestaña «Mensajes» en Ops desde la primera versión: la tienda ve las conversaciones que le pasaron y responde.
- Piloto: gratis para todas las tiendas, 100 conversaciones al mes por tienda. Al acabarse el cupo, el chat ofrece «Hablar con la tienda» (sin IA). Precio después de 4 semanas con el costo real medido.
- Modelo: Claude Opus 5.5 (`claude-opus-5-5`), esfuerzo `low`, con `fallbacks: "default"`. Comparar con Sonnet 5.5 solo si el costo sale alto.

## Reglas
- Se presenta como «Asistente virtual»; avisa que responde una IA que puede equivocarse.
- Nunca paga ni crea el pedido: «Agregar» abre el producto en la tienda y el pago sigue en el checkout.
- Nunca promete devoluciones, descuentos ni regalos: registra el reclamo y la tienda decide.
- Solo ve los pedidos cuyo enlace de seguimiento tiene el comprador (los de «Mis pedidos» en ese dispositivo).
- Solo habla de la tienda donde se abrió; no compara con otras tiendas.
- Una persona de la tienda puede tomar la conversación en cualquier momento; desde ahí la IA ya no responde.
- Conversaciones borradas a los 180 días.
- La ayuda de FastPay pasa a una persona del equipo, que responde desde «Ayuda» en la consola de plataforma (C4).

## Etapas
1. **C1 API (hecho):** tablas, servicio con Claude y herramientas, cupo mensual, endpoints públicos y de Ops. Proveedor por `ASSISTANT_PROVIDER` (vacío = apagado, `simulated` = respuestas fijas en local y staging, `anthropic` = Claude con `ANTHROPIC_API_KEY`).
2. **C2 Web del comprador (hecho):** botón flotante y hoja del chat en la tienda y en el marketplace.
3. **C3 Ops «Mensajes» (hecho; la pantalla de Ops no tiene diseño en Pencil, se armó con el estilo de W2):** lista, conversación y respuesta; contador de pendientes en la pestaña.
4. **C4 Legal y plataforma:** Anthropic en la Política de privacidad (hecho, versión 2026-12-21); uso y costo por tienda («Asistente») y la bandeja de la ayuda de FastPay («Ayuda») en la consola (hecho, 2026-12-21; diseño N1P0L2 y JBQTq).
5. **C5 Pruebas y despliegue:** e2e con el proveedor simulado; conversaciones reales en staging.

## Paso a código (2026-12-21)
Validador: APROBADO CON OBSERVACIONES. Corregido: nombres de los botones de enviar («Enviar mensaje», «Enviar respuesta»); «¿Qué me recomiendas?» ahora muestra productos (la captura que se revisó era anterior al arreglo; la prueba e2e lo comprueba).
- Desvío: la primera opción dice «¿Qué me recomiendas?» y no «Ver el menú de hoy», porque «menú» solo sirve para tiendas de comida.
- Desvío: no se muestra «Si la tienda no responde en 10 minutos, te avisamos…», porque todavía no existe ese aviso. Se agrega cuando haya notificaciones al comprador.
- Desvío: sin el separador «Hoy» al inicio; las conversaciones duran poco y no hay mensajes de días anteriores que separar.
- La pantalla «Mensajes» de Ops no tiene diseño en Pencil; sigue el estilo de W2.
- La revisión AccessLint queda pendiente: el servidor de AccessLint no conectó en esta sesión.

## Decisiones de estilo

- 2026-12-21: la raya verde a la izquierda de las respuestas de una persona (`Staff Bubble`, u1kaQp) es intencional. El detector de Impeccable la marca como «side-tab»; se mantiene porque está en el diseño aprobado y acompaña al nombre de quien responde.
