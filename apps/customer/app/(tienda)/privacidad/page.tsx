import { LEGAL } from "../../../lib/legal";
import LegalPage, { type LegalSection } from "../components/legal-page";

export const metadata = { title: "Política de privacidad | FastPay", robots: { index: !LEGAL.draft, follow: !LEGAL.draft } };

const sections: LegalSection[] = [
  { title: "Qué datos guardamos", body: [
    "Cuando compras: tu nombre, tu celular y el detalle del pedido. Si pides envío, también la dirección y el punto en el mapa.",
    "Cuando pagas con QR: el monto, la fecha y el estado del pago. No guardamos claves de tu banco ni datos de tarjetas.",
    "Cuando una tienda te devuelve dinero: el banco, el número de cuenta, el titular y su documento.",
    "Cuando creas una tienda: los datos del negocio y de la persona responsable, incluida la identificación y la cuenta bancaria que se usan para depositarte.",
    "Si trabajas en una tienda o como repartidor: tu nombre, documento, contacto y, si recibes depósitos, tu cuenta bancaria.",
    "Cuando usas la app o la página: datos técnicos del dispositivo y de la conexión, y el identificador que permite enviarte avisos si los aceptas.",
  ] },
  { title: "Para qué los usamos", body: [
    "Para preparar, cobrar y entregar tu pedido, avisarte cómo va y atenderte si algo sale mal.",
    "Para proteger las cuentas y los pagos contra fraudes y accesos indebidos.",
    "Solo te enviamos promociones si las aceptas, y puedes dejar de recibirlas cuando quieras.",
  ] },
  { title: "Quién los ve", body: [
    "La tienda donde compras y, si hay envío, quien entrega ese pedido. Las demás tiendas no ven tus datos.",
    "Las empresas que nos prestan servicios, solo para lo necesario: alojamiento y red, mapas, correo, avisos al celular, video y el banco que procesa los pagos con QR. Algunas trabajan fuera de Bolivia.",
    "Las autoridades, cuando la ley nos obliga. No vendemos tus datos.",
  ] },
  { title: "Ubicación", body: [
    "Tu ubicación se pide solo para marcar dónde entregar, y puedes escribir la dirección sin compartirla.",
    "Mientras lleva un pedido, la app del repartidor envía su ubicación para que puedas seguir la entrega.",
  ] },
  { title: "Cómo los protegemos", body: [
    "La conexión va cifrada y las contraseñas se guardan de forma irreversible. Cada persona del equipo ve solo lo que su trabajo necesita.",
    "Ningún sistema es infalible. Si ocurre algo que afecte tus datos, te avisaremos.",
  ] },
  { title: "Cuánto tiempo los guardamos", body: [
    "Mientras hagan falta para darte el servicio y para cumplir obligaciones contables y legales. Después los borramos o les quitamos lo que te identifica.",
  ] },
  { title: "Tus derechos", body: [
    "Puedes pedirnos ver, corregir o eliminar tus datos. Es posible que debamos conservar el registro de algunas compras por obligación legal.",
  ] },
  { title: "Cambios en esta política", body: [
    "Si cambiamos algo importante, te lo avisaremos antes de que empiece a regir.",
  ] },
];

export default function PrivacyPage() {
  return <LegalPage title="Política de privacidad" sections={sections} other={{ href: "/terminos", label: "Leer los Términos" }} />;
}
