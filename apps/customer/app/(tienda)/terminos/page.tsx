import { COMPANY, LEGAL } from "../../../lib/legal";
import LegalPage, { type LegalSection } from "../components/legal-page";

export const metadata = { title: "Términos | FastPay", robots: { index: !LEGAL.draft, follow: !LEGAL.draft } };

const support = <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a>;

const sections: LegalSection[] = [
  { title: "Quiénes somos", body: [
    `FastPay es un servicio de ${COMPANY.name}, con NIT ${COMPANY.taxId} y domicilio en ${COMPANY.address}.`,
    <>Puedes escribirnos a {support} o al teléfono y WhatsApp {COMPANY.phone}.</>,
  ] },
  { title: "Qué hace FastPay", body: [
    "FastPay reúne tiendas de Bolivia para que compres en línea, pagues y sigas tu pedido.",
    "Cada tienda vende sus propios productos y responde por ellos: su calidad, su precio, su disponibilidad y la información que publica. FastPay responde por el funcionamiento de la plataforma y por los pagos con QR que recibe.",
  ] },
  { title: "Quién puede usarlo", body: [
    "Para comprar, crear una cuenta o abrir una tienda debes tener 18 años o más.",
  ] },
  { title: "Tus pedidos", body: [
    "Antes de confirmar verás el detalle, el costo de envío y el total. El pedido queda sujeto a que la tienda lo acepte.",
    "Los tiempos de preparación y entrega que ves son aproximados. Si tu pedido se demora o no llega, escríbele a la tienda o a nosotros.",
    "Según la tienda, la entrega la hace su propio personal, un repartidor de FastPay o una empresa externa, como Yango, PedidosYa o un servicio de encomiendas.",
  ] },
  { title: "Pagos", body: [
    "Puedes pagar con QR y, en las tiendas que lo permiten, en efectivo. El QR tiene un tiempo de validez; si vence, puedes generar otro.",
    "FastPay recibe los pagos con QR y los transfiere a la tienda.",
  ] },
  { title: "Cancelaciones", body: [
    "Si pagaste con QR y tu pedido se cancela, te devolvemos el 100 % de lo que pagaste, incluido el envío.",
    "Te pediremos una cuenta bancaria para transferirte el dinero.",
  ] },
  { title: "Devoluciones y cambios", body: [
    "Si el producto llegó mal, no es lo que pediste o quieres cambiarlo, pídeselo a la tienda dentro de los 7 días desde la entrega. Si no hubo envío, el plazo corre desde que retiras el pedido.",
    "Si la tienda acepta la devolución de un pedido pagado con QR, la registra en FastPay y nosotros transferimos a tu cuenta bancaria lo que pagaste por los productos que devuelves. El costo de envío no se devuelve. Si pagaste en efectivo, te lo devuelve la tienda.",
    "Este plazo no reduce las garantías ni los derechos que te da la ley.",
  ] },
  { title: "Reclamos", body: [
    <>Puedes reclamar a la tienda o a FastPay, sin ningún trámite especial. Escríbenos a {support} con el número de tu pedido y lo que pasó. Si la tienda no te responde, te ayudamos a resolverlo.</>,
    "También puedes acudir a la autoridad de defensa del consumidor. Nada de lo que dicen estos Términos limita ese derecho.",
  ] },
  { title: "Tu cuenta", body: [
    "Usa datos verdaderos, y un correo y un celular que sean tuyos. Puedes ingresar con un código que enviamos a tu correo o a tu celular, o con tu cuenta de Google o Apple.",
    "No compartas tus códigos: FastPay nunca te los pide por llamada ni por chat.",
    "Podemos suspender una cuenta que se use para engañar o dañar a otras personas. Si crees que fue un error, escríbenos y lo revisamos.",
  ] },
  { title: "Ventas en vivo y subastas", body: [
    "Si apartas un producto o ganas una subasta, verás el plazo que tienes para pagar. Si vence, la tienda puede ofrecer el producto a otra persona.",
  ] },
  { title: "Si tienes una tienda", body: [
    "Eres responsable de lo que publicas y vendes, de atender los reclamos de tus clientes y de cumplir con tus impuestos. El plan, su precio y el periodo de prueba se muestran antes de contratarlo.",
    "Para recibir los pagos con QR debes verificar tu identidad y tu cuenta bancaria. Te depositamos lo que vendiste con QR, menos la comisión y las devoluciones; el detalle está en tu panel.",
    "Usa los datos de tus clientes solo para atender sus pedidos.",
  ] },
  { title: "Cambios y ley aplicable", body: [
    "Si cambiamos algo importante de estos Términos, te lo avisaremos antes de que empiece a regir. Los cambios no afectan a los pedidos que ya hiciste.",
    "Se aplican las leyes de Bolivia.",
  ] },
];

export default function TermsPage() {
  return <LegalPage title="Términos" sections={sections} other={{ href: "/privacidad", label: "Leer la Política de privacidad" }} />;
}
