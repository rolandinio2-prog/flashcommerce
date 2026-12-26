---
name: fc-textos-legales
description: Cómo escribir, revisar y publicar los textos legales de FastPay (Términos y Política de privacidad) para Bolivia. Úsala al tocar /terminos, /privacidad, lib/legal.ts o terms.ts, y también cuando un cambio afecte lo que esos textos prometen — cancelaciones, devoluciones, plazos, comisiones, datos personales nuevos, proveedores nuevos (SMS, mapas, video, pagos), ubicación, retención o borrado de datos, promociones, edad mínima o eliminar la cuenta.
---

# Textos legales de FastPay

No reemplaza a un abogado. Quien aprueba la publicación es el usuario, después de que un abogado de Bolivia revise el texto.

## 1. Dónde está cada cosa

| Qué | Archivo |
|---|---|
| Términos | `apps/customer/app/(tienda)/terminos/page.tsx` |
| Política de privacidad | `apps/customer/app/(tienda)/privacidad/page.tsx` |
| Versión, estado de borrador y datos de la empresa | `apps/customer/lib/legal.ts` (`LEGAL`, `COMPANY`) |
| Versión que acepta el comprador | `apps/api/src/customer-account/terms.ts` |
| Cómo atiende el equipo los pedidos de datos | `docs/ATENDER-PEDIDOS-DE-DATOS.md` |
| Decisiones y pendientes | `design/auth/PLAN.md`, «Textos legales» |

Los datos de la empresa salen siempre de `COMPANY`. No los repitas en las páginas.

## 2. Regla principal: el texto dice lo que el sistema hace

- Antes de escribir una promesa, busca en el código que se cumple. Si no se cumple, no se publica: se programa primero o se quita.
- Si cambias el código de algo que el texto describe, cambia el texto en el mismo PR.
- No inventes plazos, porcentajes ni datos de la empresa. Pregunta al usuario.

## 3. Decisiones del usuario (2026-12-18)

- Pedido pagado con QR y cancelado: se devuelve el 100 %.
- Edad mínima: 18 años.
- Ubicaciones de los repartidores: se borran a los 90 días (`DriverLocationRetentionService`, en `apps/api/src/delivery`).
- Copias de seguridad diarias: se borran a los 14 días (`fastpay-db-backup.sh`, en el servidor).
- Devoluciones: 7 días desde la entrega, o desde que el cliente retira el pedido si no hubo envío. Las registra la tienda y FastPay transfiere el dinero.

## 4. Ley de Bolivia

Comprueba que siga vigente antes de citarla. Revisado el 2026-12-18:

- **Ley 453** (consumidores): https://www.lexivox.org/norms/BO-L-N453.html
  - Art. 22, cláusulas abusivas: no valen las que limitan derechos o reclamos, eximen de responsabilidad al proveedor, le permiten cambiar por su cuenta un contrato ya aceptado, toman el silencio como aceptación o comparten datos personales con otros proveedores.
  - Art. 26: derecho a reclamar ante el proveedor y ante la autoridad.
- **DS 2130** (reglamento): https://www.lexivox.org/norms/BO-RE-DSN2130.html
  - Art. 12: es práctica abusiva no decir el plazo para cumplir, o no cumplirlo.
  - Art. 33: el reclamo directo se atiende sin formalidades.
- **Datos personales:** no se encontró una ley general vigente; había un proyecto en trámite (PL-538/2025-2026). Búscalo otra vez antes de publicar.

No nombres un ministerio como autoridad de reclamos sin confirmar que existe: di «la autoridad de defensa del consumidor».

## 5. Cómo se escribe

- De «tú», con frases cortas y palabras de todos los días. Nada de «el usuario acepta irrevocablemente».
- Nunca: «FastPay no se responsabiliza de…», «nos reservamos el derecho de modificar sin aviso», «renuncias a reclamar».
- No nombres una tienda ni un negocio concreto.

## 6. Al cambiar el texto

1. Cambia `LEGAL.version` y `LEGAL.since`, y `TERMS_VERSION` con la misma fecha. `phone-code.spec.ts` comprueba que coincidan.
2. Actualiza `termsVersion` en `customer-phone-login.spec.ts` y `customer-google-apple.spec.ts`.
3. Anota la decisión en `design/auth/PLAN.md`.
4. Revisa las páginas a 390 y 1440 px.

## 7. Antes de publicar (`draft: false`)

- [ ] El abogado revisó el texto y el usuario lo aprobó.
- [ ] Cada promesa se cumple en el código que corre en producción.
- [ ] `soporte@` y `privacidad@` reciben y responden con su propia dirección.
- [ ] Se resolvieron los pendientes de `docs/ATENDER-PEDIDOS-DE-DATOS.md` y se eliminaron las copias manuales del servidor.
- [ ] `LEGAL.draft` y `TERMS_DRAFT` cambian juntos. Con los dos en `false`, la API deja encender el ingreso del comprador y la web muestra los enlaces.
- [ ] Se decidió qué hacer con las tiendas que aceptaron cuando el texto no se podía leer.
