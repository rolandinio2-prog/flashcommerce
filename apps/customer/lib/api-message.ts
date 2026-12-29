/**
 * What a person reads when the API or the connection fails. Many API messages are technical and in English:
 * the ones a customer or a store can meet are said here in Spanish, and any other English one becomes a
 * general text. The original stays in `FlashApiError.detail`.
 */
export const NO_CONNECTION = 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.';
const GENERIC = 'No pudimos completar la acción. Inténtalo de nuevo.';
const CHANGED = 'Esto cambió mientras lo veías. Actualiza y vuelve a intentarlo.';
const SESSION = 'Tu sesión venció. Vuelve a ingresar.';

type Text = string | ((match: RegExpExecArray) => string);

/** In order: the first that matches wins. */
const TEXTS: [RegExp, Text][] = [
  [/^ThrottlerException|too many requests/i, 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.'],
  // Cart and checkout
  [/^(Cart has expired|Cart is not open|Cart not found|Open cart not found)/, 'El carrito ya no está disponible. Revisa tus pedidos antes de iniciar uno nuevo.'],
  [/^Cart is empty/, 'Tu carrito está vacío.'],
  [/^Cart item not found|^Available product not found/, 'Ese producto ya no está disponible.'],
  [/^(.+): only (\d+) units are available/i, (m) => (Number(m[2]) === 0 ? `${m[1]} se agotó.` : `De ${m[1]} ${Number(m[2]) === 1 ? 'queda 1 unidad' : `quedan ${m[2]} unidades`}. Ajusta la cantidad.`)],
  [/^Only (\d+) units are available/, (m) => (Number(m[1]) === 0 ? 'Este producto se agotó.' : Number(m[1]) === 1 ? 'Queda 1 unidad. Ajusta la cantidad.' : `Quedan ${m[1]} unidades. Ajusta la cantidad.`)],
  [/^Payment attempt is no longer available/, 'Este QR ya no sirve. Genera uno nuevo.'],
  [/^(.+) is no longer available$/, (m) => `${m[1]} ya no está disponible. Quítalo del carrito para seguir.`],
  [/^(.+) has a different currency$/, (m) => `${m[1]} cambió de precio. Quítalo del carrito y agrégalo de nuevo.`],
  [/^customerName is required/, 'Escribe tu nombre.'],
  [/customerPhone is required/, 'Escribe un teléfono válido.'],
  [/^deliveryAddress is required/, 'Escribe la dirección de entrega.'],
  [/^scheduledFor (is required|must be)/, 'Elige una hora de retiro que todavía no haya pasado.'],
  [/^Recovery session required|^Customer recovery session required/, SESSION],
  [/^Invalid recovery credentials|^Recovery credentials required/, 'El teléfono o el código no coinciden.'],
  [/^(Active )?tenant (or|and) branch not found|^Commerce or branch unavailable|^A valid commerce and branch/i, 'No encontramos esta tienda.'],
  // Delivery quote
  [/outside the delivery area/, 'Esta dirección está fuera de la cobertura de la sucursal. Prueba otra dirección o elige recoger el pedido.'],
  [/^Delivery is (disabled|not enabled)|^(Branch not found for delivery|Delivery branch was not found)/, 'El envío no está disponible en esta sucursal. Puedes elegir otra modalidad.'],
  [/^Additional delivery source/, 'El pedido anterior ya no permite este envío adicional. Revisa su estado antes de continuar.'],
  [/^Additional order|^tableContextToken|^table context/, 'La mesa cambió. Vuelve a escanear el QR de tu mesa.'],
  // Tables
  [/^(.+) is (already|currently) occupied$/, (m) => `${m[1]} ya está ocupada.`],
  [/^(.+) is not active$/, (m) => `${m[1]} no está activa.`],
  [/^(Selected table|Active table|Table) (does not exist|not found)|^Table context no longer|^Permanent table QR does not/, 'No encontramos esa mesa.'],
  [/^Permanent QR token is not configured/, 'Esta mesa todavía no tiene su QR.'],
  [/^(Order does not have a table session|Table session)/, 'La mesa ya se liberó. Actualiza la lista.'],
  [/^Only DINE_IN orders can be assigned/, 'Solo un pedido para comer en el local puede ir a una mesa.'],
  [/^A cancelled order cannot be assigned/, 'Un pedido cancelado no puede ir a una mesa.'],
  [/^Order already has a table session/, 'El pedido ya tiene una mesa.'],
  // Reservations
  [/ has capacity for (\d+) people/, (m) => `Esa mesa es para ${m[1]} ${m[1] === '1' ? 'persona' : 'personas'} como máximo.`],
  [/already has a reservation in that time range/, 'Esa mesa ya tiene una reserva en ese horario. Elige otra mesa u otra hora.'],
  [/^(Check-in|Advance order preparation) is available starting 60 minutes before/, 'Podrás hacerlo desde 60 minutos antes de la reserva.'],
  [/^The reservation window has/, 'El horario de la reserva ya terminó.'],
  [/^The reservation already has an advance order/, 'La reserva ya tiene un pedido anticipado.'],
  [/^Reservation cannot be (confirmed|cancelled|no_show) because its advance order/, 'El pedido anticipado de esta reserva no permite el cambio. Revisa ese pedido primero.'],
  [/^Reservation could not be created/, 'No pudimos crear la reserva. Inténtalo de nuevo.'],
  [/^Reservation (cannot|could not)/, 'La reserva ya cambió de estado. Actualiza y vuelve a intentarlo.'],
  [/^reservedFor must be at least 5 minutes/, 'Elige una hora al menos 5 minutos más tarde que ahora.'],
  [/^reservedFor cannot be more than/, 'Elige una fecha dentro de los próximos 365 días.'],
  [/^Reservation not found/, 'No encontramos esa reserva.'],
  // Orders and drivers, in the store
  [/^Order not found|^Order was not found/, 'No encontramos ese pedido.'],
  [/^Invalid order status transition/, 'El pedido ya cambió de estado. Actualiza y vuelve a intentarlo.'],
  [/^Delivery orders are completed only/, 'El envío se completa desde la app del repartidor.'],
  [/^Order cannot advance until payment/, 'El pedido no puede avanzar hasta verificar el pago.'],
  [/^Driver must accept the delivery/, 'El repartidor debe aceptar la entrega antes de recibir el pedido.'],
  [/^Order .+ is not dispatchable until READY/, 'El pedido todavía no está listo para enviarse. Márcalo como listo primero.'],
  [/^Delivery cannot be (handed off|assigned)/, 'La entrega ya cambió de estado. Actualiza y vuelve a intentarlo.'],
  [/^Accepted assignment cannot be replaced/, 'El repartidor ya aceptó esta entrega.'],
  [/^Driver is not active and enabled/, 'Ese repartidor no está activo en esta sucursal.'],
  [/^Cannot deactivate a driver with an active delivery/, 'No puedes desactivar a un repartidor con una entrega en curso.'],
  [/^A delivery driver with this identity document/, 'Ya hay un repartidor con ese documento.'],
  [/^A delivery driver with this vehicle plate/, 'Ya hay un repartidor con esa placa.'],
  [/^Delivery not found/, 'No encontramos esa entrega.'],
  // Payments
  [/^Order is already paid/, 'Este pedido ya está pagado.'],
  [/^(Order already has a non-QR|Order already has another active) payment selection/, 'Este pedido ya tiene otra forma de pago.'],
  [/^(Payment method is locked|Cash on delivery is only)/, 'La forma de pago de este pedido ya no se puede cambiar.'],
  [/^Payment QR has expired|QR attempt expired/, 'El QR venció. Genera uno nuevo.'],
  [/^BCP QR creation is still in progress/, 'Se está generando un QR para este pedido. Espera unos segundos.'],
  [/^Order has a protected payment/, 'Este pedido tiene un pago con QR en revisión. Espera a que se resuelva antes de cobrar.'],
  [/^Cash received amount is lower/, 'Lo recibido es menos que el total del pedido.'],
  [/^cashReceivedAmount/, 'Escribe cuánto recibiste.'],
  [/^Order cannot (create a payment|receive|collect)/, 'Este pedido ya no puede recibir un pago. Actualiza para ver su estado.'],
  [/^Driver already has an open cash settlement/, 'Este repartidor ya tiene una rendición abierta.'],
  [/^Driver has no unsettled/, 'Este repartidor no tiene efectivo por rendir.'],
  [/^Cash settlement has already been settled|^Settled cash settlement/, 'Esta rendición ya se cerró.'],
  [/^Cash settlement has already been cancelled|^Cancelled cash settlement/, 'Esta rendición ya se anuló.'],
  [/^BCP |^BCP_QR/, 'El banco no completó la operación. Espera un momento e inténtalo de nuevo.'],
  // Staff
  [/^Invalid .*credentials/, 'Los datos de ingreso no coinciden. Revísalos e inténtalo de nuevo.'],
  [/^Invalid recovery request/, GENERIC],
  [/^Staff (session is invalid|authentication required)/, SESSION],
  [/^A personal password must be created/, 'Crea tu contraseña personal antes de seguir.'],
  [/is not allowed to perform this action/, 'Tu usuario no tiene permiso para esto.'],
  [/^You cannot deactivate your own user/, 'No puedes desactivar tu propio usuario.'],
  [/^newPassword must/, 'La contraseña necesita entre 10 y 128 caracteres, con al menos una letra y un número.'],
  [/^email is invalid/, 'Revisa el correo.'],
  // Maps
  [/^Google |^Geo /, 'El servicio de mapas no respondió. Inténtalo más tarde.'],
  [/changed (concurrently|during)|^Table assignment changed/, CHANGED],
];

const ENGLISH = /\b(the|is|are|was|not|must|cannot|could|invalid|required|found|failed|already|changed|unavailable|expired|request|internal|forbidden|unauthorized|missing|from|requires|returned|does|bad|gateway|timeout|service|to|and|between|another|enter|matching|people|items)\b/i;
/** Words, not accents: a product name in an English message may have them. */
const SPANISH = /[¿¡«]|\b(el|la|los|las|del|que|una?|ya|tu|por|con|para|esta?|sin)\b/i;

/** `explained` is false when the text says nothing about what happened, so a screen may use its own. */
export function spanishApiMessage(detail: string | null, status: number): { text: string; explained: boolean } {
  const raw = detail?.trim() ?? '';
  for (const [pattern, text] of TEXTS) {
    const match = pattern.exec(raw);
    if (match) return { text: typeof text === 'string' ? text : text(match), explained: true };
  }
  if (raw && (SPANISH.test(raw) || !ENGLISH.test(raw))) return { text: raw, explained: true };
  if (status === 401) return { text: SESSION, explained: true };
  if (status === 403) return { text: 'Tu usuario no tiene permiso para esto.', explained: true };
  if (status === 429) return { text: 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.', explained: true };
  if (status === 409) return { text: CHANGED, explained: false };
  return { text: GENERIC, explained: false };
}
