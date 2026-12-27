import { COMPANY, LEGAL } from "../../../lib/legal";
import LegalPage, { type LegalSection } from "../components/legal-page";

export const metadata = { title: "Política de privacidad | FastPay", robots: { index: !LEGAL.draft, follow: !LEGAL.draft } };

const privacy = <a href={`mailto:${COMPANY.privacyEmail}`}>{COMPANY.privacyEmail}</a>;

const sections: LegalSection[] = [
  { title: "Quién es responsable de tus datos", body: [
    `${COMPANY.name}, con NIT ${COMPANY.taxId} y domicilio en ${COMPANY.address}, que opera FastPay.`,
    <>Para cualquier consulta sobre tus datos, escríbenos a {privacy}.</>,
  ] },
  { title: "Qué datos guardamos", body: [
    "Cuando compras: tu nombre, tu celular y el detalle del pedido. Si pides envío, también la dirección y el punto en el mapa. Si es una encomienda, además tu número de carnet, para que puedas recogerla.",
    "Cuando se emite el comprobante de tu compra: el detalle de la venta y, si los das, tu nombre y tu CI o NIT. Lo ven la tienda y cualquiera que tenga el enlace de tu pedido.",
    "Cuando creas una cuenta: tu nombre, tu celular y tu correo, al que te enviamos el código para ingresar. Si ingresas con Google o Apple, recibimos de ellos tu nombre, tu correo y un identificador de tu cuenta. Nunca vemos tu contraseña de Google ni de Apple.",
    "Cuando pagas con QR: el monto, la fecha y el estado del pago. No guardamos claves de tu banco ni datos de tarjetas.",
    "Cuando te devolvemos dinero: el banco, el número de cuenta, el titular y su documento.",
    "Cuando creas una tienda: los datos del negocio, incluidos la razón social y el NIT que salen en los comprobantes de tus ventas, y los de la persona responsable, con la identificación y la cuenta bancaria que se usan para depositarte.",
    "Si trabajas en una tienda o como repartidor: tu nombre, documento, contacto y, si recibes depósitos, tu cuenta bancaria.",
    "Cuando usas la app o la página: datos técnicos del dispositivo y de la conexión, y el identificador que permite enviarte avisos si los aceptas.",
  ] },
  { title: "Para qué los usamos", body: [
    "Para preparar, cobrar y entregar tu pedido, avisarte cómo va y atenderte si algo sale mal.",
    "Para enviarte el código con el que ingresas a tu cuenta, a tu correo o a tu celular.",
    "Para proteger las cuentas y los pagos contra fraudes y accesos indebidos.",
    <>Solo te enviamos promociones si las aceptas. Para dejar de recibirlas, escríbenos a {privacy}.</>,
    "Si aceptas recibir promociones de una tienda, esa tienda puede enviarte mensajes por WhatsApp desde el número de FastPay. Puedes darte de baja cuando quieras respondiendo BAJA o en Mi cuenta.",
  ] },
  { title: "Quién los ve", body: [
    "La tienda donde compras y quien entrega ese pedido, que puede ser una empresa externa como Yango, PedidosYa o un servicio de encomiendas. Las demás tiendas no ven tus datos.",
    "Si la tienda contrató a una empresa de envíos de FastPay, esa empresa y su repartidor reciben tu nombre, tu celular y la dirección de entrega, solo para llevar el pedido. En el seguimiento ves «Envío por» y el nombre de la empresa.",
    "Las empresas que nos prestan servicios, solo para lo necesario: alojamiento y red, mapas, correo, mensajes de texto y de WhatsApp, avisos al celular, video, el asistente virtual del chat y el banco que procesa los pagos con QR. Algunas trabajan fuera de Bolivia.",
    "Las autoridades, cuando la ley nos obliga. No vendemos tus datos.",
  ] },
  { title: "El chat con la tienda y el asistente virtual", body: [
    "Cuando escribes en el chat de una tienda o en la ayuda de FastPay, guardamos tus mensajes y las respuestas. Las borramos 180 días después del último mensaje.",
    "Te responde un asistente virtual con inteligencia artificial de Anthropic, una empresa de Estados Unidos. Para responderte recibe tus mensajes, los productos de la tienda y los pedidos que hiciste desde ese teléfono. Según su contrato con nosotros, no usa tus mensajes para entrenar sus modelos.",
    "Si el asistente te pasa con una persona, la tienda o el equipo de FastPay ve toda la conversación para no hacerte repetir nada.",
    "No escribas en el chat claves, códigos de verificación ni datos de tu cuenta bancaria o tarjeta: nunca te los pediremos.",
  ] },
  { title: "Ubicación", body: [
    "Tu ubicación se pide solo para marcar dónde entregar, y puedes escribir la dirección sin compartirla.",
    "Mientras lleva un pedido, la app del repartidor envía su ubicación para que puedas seguir la entrega. Borramos ese recorrido a los 90 días.",
    "Mientras el repartidor está en turno sin un pedido, guardamos solo su última posición para que su flota sepa dónde está, sin guardar su recorrido. Al terminar el turno la borramos.",
  ] },
  { title: "Lo que se guarda en tu dispositivo", body: [
    "Tu navegador o la app guardan tu carrito, tus pedidos recientes y tu sesión, para que no tengas que empezar de nuevo. No usamos herramientas de publicidad ni de seguimiento entre páginas.",
    "Si ves un video de YouTube dentro de FastPay, Google puede guardar datos según sus propias reglas.",
  ] },
  { title: "Cómo los protegemos", body: [
    "La conexión va cifrada y las contraseñas se guardan de forma irreversible. Cada persona del equipo ve solo lo que su trabajo necesita.",
    "Ningún sistema es infalible. Si ocurre algo que afecte tus datos, te avisaremos.",
  ] },
  { title: "Cuánto tiempo los guardamos", body: [
    "Mientras hagan falta para darte el servicio y para cumplir obligaciones contables y legales. Después los borramos o les quitamos lo que te identifica.",
    "Las copias de seguridad diarias se borran a las dos semanas. Un dato que eliminamos puede seguir en ellas hasta entonces.",
  ] },
  { title: "Tus derechos", body: [
    <>Puedes eliminar tu cuenta en «Mi cuenta». También puedes pedirnos ver, corregir o eliminar tus datos, o eliminar tu cuenta, escribiendo a {privacy}. Para proteger tus datos, primero confirmaremos que eres tú.</>,
    "Es posible que debamos conservar el registro de algunas compras por obligación legal.",
  ] },
  { title: "Menores de edad", body: [
    "FastPay es para personas de 18 años o más. Si crees que un menor nos dio sus datos, escríbenos y los eliminamos.",
  ] },
  { title: "Cambios en esta política", body: [
    "Si cambiamos algo importante, te lo avisaremos antes de que empiece a regir.",
  ] },
];

export default function PrivacyPage() {
  return <LegalPage title="Política de privacidad" sections={sections} other={{ href: "/terminos", label: "Leer los Términos" }} />;
}
