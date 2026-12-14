---
name: flashcommerce-design-system
description: Sistema de diseño de FastPay en código — tokens, tipografía, radios, componentes reales del repo y cómo traducir una pantalla de un .pen de Pencil a CSS Modules y React en apps/customer y apps/driver. Úsala al pasar un diseño a código o al construir cualquier página de las 4 apps. Complementa a fastpay-pencil (flujo de diseño), no la reemplaza.
---

# FastPay: sistema de diseño en código

Responde en español. El **flujo** de diseño (lotes, aprobación, validador) está en la skill `fastpay-pencil`: léela también. Esta skill trata cómo se ve el diseño en código.

## 1. Fuente de verdad de los tokens

- El archivo canónico es `.claude/skills/fastpay-pencil/tokens.json`. Las variables de los `.pen` usan los mismos nombres. **No copies los valores en otro sitio de esta skill**: léelos de ahí.
- Hoy los tokens son:
  - colores: `primario`, `primario-suave`, `primario-texto`, `rojo`, `tinta`, `piedra`, `linea`, `fondo`, `blanco`, `ok` y `ok-suave`;
  - fuente: Poppins;
  - radios: `banda` 20, `boton` 14, `campo` 12 y `chip` 8;
  - mínimos: texto de 12 px y toque de 44 px.
- Comprobación obligatoria después de tocar CSS (desde la raíz):
  `node .claude/skills/fastpay-pencil/scripts/check-css-tokens.mjs`
- Un hex fuera de los tokens solo se permite si está documentado en el `PLAN.md` del lote. Ejemplos: el color de marca de una tienda, que en código sale de `tenant_branding`, y los velos oscuros de En vivo.

## 2. Cómo están los estilos en el repo

| App | Patrón |
|---|---|
| `apps/customer` | **CSS Modules** por área (`marketplace.module.css`, `ops-w2.module.css`, `platform.module.css`, `admin.module.css`…). Cada módulo declara los tokens en su raíz y el `@font-face` `FastPayPoppins` (`/public/fonts/orders/Poppins-*.ttf`). Tailwind 4 está instalado, pero las pantallas rediseñadas **no** lo usan: no lo introduzcas. `globals.css` solo lleva lo transversal (safe-area, zoom). |
| `apps/driver` | Clases globales `fp-*` en `app/globals.css`, con tokens y la fuente `DriverPoppins` (`/public/fonts/driver`). |

Para una página nueva:
- Reutiliza el módulo del área, por ejemplo `ops-w2.module.css` para el shell de Ops y Admin y `marketplace.module.css` para el marketplace.
- Si necesitas un módulo propio, copia el bloque de tokens y el `@font-face` de uno existente con los mismos valores. Luego corre el check de tokens.

## 3. Piezas reutilizables que ya existen (úsalas antes de crear otras)

- **Shell de Ops y Admin:** `OpsStrip` (`(backoffice)/ops/components/ops-strip.tsx`) con las clases `w2.shell`, `w2.content`, `w2.head`, `w2.title` y `w2.subtitle`.
- **Consola de plataforma:** `platform-ui.tsx` (`Field` con `htmlFor` y ayuda y error ligados con `aria-describedby`), `Icon` y `TopBar` en `platform-console.tsx`.
- **Iconos:** `(tienda)/components/fp-icons.tsx` en cliente y tienda; `NavIcon` en `OpsStrip`.
- **Marketplace:** `marketplace-shared.tsx`.
- **Repartidor:** `Icon` y las clases `fp-panel`, `fp-primary`, `fp-next`, `fp-later`… de `globals.css`.
- **Dinero:** `lib/money.ts` en las dos apps. Los formateadores locales siguen el patrón `bs(n)` → «Bs 12» / «Bs 12.50».
- **Mapas:** `lib/google-maps.ts` y `map-gestures.ts`.
- **En Pencil** solo hay tres componentes: `Status Bar` (c5NW1B), `Tab Bar` (p7NGn) y `Tab Bar Repartidor` (czjne). Los dos primeros son un marco del dispositivo y la barra de pestañas de la app.

## 4. Traducir una pantalla .pen a código

1. **Localiza la pantalla.** Busca el ID de nodo en `docs/analisis-paginas.md` o en el `PLAN.md` del lote. Archivos:
   - `design/app/fastpay-app.pen`: app de clientes y app del repartidor (390 px);
   - `design/marketplace/fastpay-marketplace.pen`: marketplace, alta, Mi plan y plataforma nueva (1440 y 390 px);
   - `design/web/fastpay-web.pen`: Ops, Admin y tienda en computadora;
   - `design/platform/fastpay-platform.pen`: consola y personalización (P1 a P5).
2. **Lee la pantalla solo con el MCP de Pencil**, nunca con Read, Grep ni Bash:
   - llama primero a `get_app_state`. Si el documento no está abierto, `execute` actúa sobre otro: **para y pide al usuario que lo abra**;
   - después ejecuta `execute` con `Print(Get("<id>", {depth: 4, resolveVariables: true}))` y una `TakeScreenshot` del nodo.
3. **Mapea lo que leíste a código:**

| En el .pen | En código |
|---|---|
| `fill: $primario` y otras variables | `var(--primario)` |
| `fontFamily: $font` + `fontWeight` | `font-family: FastPayPoppins` (o `DriverPoppins`) + el mismo peso: 400, 500, 600 o 700 |
| `cornerRadius` 20/14/12/8 | Radios de banda, botón, campo y chip |
| `layout: vertical` + `gap` + `padding` | `display:flex; flex-direction:column; gap; padding` |
| `width: fill_container` | `flex: 1` o `width: 100%` |
| Marco 390 | Celular: revisar a 360 y 390 px |
| Marco 1440 | Computadora: revisar a 1440, 1280 y 1024 px |
| Texto | **Tal cual**: el texto del diseño está aprobado. No lo reescribas |
| Pantallas «…, sin X», «…, con errores», «…, vencido» | Los estados vacío, error y vencido del mismo componente, no páginas nuevas |
| `Status Bar` | No se programa: es el marco del dispositivo |

4. **Anota el origen:** comentario JSDoc en el componente con el lote y los IDs. Ejemplo real: `/** A4 «Mi plan» (design V4: MbQhP, u1H7b, W3acxO, xQeev, LJqqO, t7RRY). */`.
5. **Desvíos:** si la API no da un dato del diseño, no lo inventes. Anota «Desvío: …» en el `PLAN.md` del lote, sección «Paso a código».

## 5. Piso de calidad visual (lo vuelve a revisar `design-validator`)

- Texto de 12 px o más y áreas táctiles de 44 × 44 px o más.
- Sin sombras ni mayúsculas sostenidas, sin « · » como separador y sin «→» en los botones.
- Precios, totales y cuentas regresivas con `font-variant-numeric: tabular-nums`. Las cuentas regresivas respetan `prefers-reduced-motion`.
- Solo tema claro (`color-scheme: light`).
