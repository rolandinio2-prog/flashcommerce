import { LEGAL } from "../../../lib/legal";
import LegalPage, { type LegalSection } from "../components/legal-page";

export const metadata = { title: "Términos | FastPay", robots: { index: !LEGAL.draft, follow: !LEGAL.draft } };

const sections: LegalSection[] = [
  { title: "Qué es FastPay", body: [
    "FastPay reúne tiendas de Bolivia para que compres en línea, pagues y sigas tu pedido.",
    "Cada tienda vende sus propios productos y responde por ellos: su calidad, su precio, su disponibilidad y la información que publica. FastPay pone la plataforma y procesa los pagos con QR.",
  ] },
  { title: "Tus pedidos", body: [
    "Antes de confirmar verás el detalle, el costo de envío y el total. El pedido queda sujeto a que la tienda lo acepte.",
    "Los tiempos de preparación y entrega son aproximados.",
  ] },
  { title: "Pagos", body: [
    "Puedes pagar con QR y, en las tiendas que lo permiten, en efectivo al recibir. El QR tiene un tiempo de validez; si vence, puedes generar otro.",
    "FastPay recibe los pagos con QR y los transfiere a la tienda.",
  ] },
  { title: "Cancelaciones y devoluciones", body: [
    "Si pagaste y la tienda no puede cumplir tu pedido, corresponde que te devuelva el dinero. Pídeselo a la tienda; ella registra la devolución en FastPay.", "Los cambios y otras devoluciones dependen de la política de cada tienda y de lo que diga la ley.",
  ] },
  { title: "Tu cuenta", body: [
    "Usa datos verdaderos y un celular que sea tuyo. No compartas tus códigos: FastPay nunca te los pide por llamada ni por chat.",
    "Podemos suspender una cuenta que se use para engañar o dañar a otras personas.",
  ] },
  { title: "Ventas en vivo y subastas", body: [
    "Si apartas un producto o ganas una subasta, tienes un plazo para pagar. Si vence, la tienda puede ofrecer el producto a otra persona.",
  ] },
  { title: "Si tienes una tienda", body: [
    "Eres responsable de lo que publicas y vendes, y de cumplir con tus impuestos. El plan, su precio y el periodo de prueba se muestran antes de contratarlo.",
    "Para recibir los pagos con QR debes verificar tu identidad y tu cuenta bancaria.",
  ] },
  { title: "Cambios y ley aplicable", body: [
    "Si cambiamos algo importante de estos Términos, te lo avisaremos antes de que empiece a regir. Se aplican las leyes de Bolivia.",
  ] },
];

export default function TermsPage() {
  return <LegalPage title="Términos" sections={sections} other={{ href: "/privacidad", label: "Leer la Política de privacidad" }} />;
}
