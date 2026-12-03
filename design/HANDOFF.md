# Traspaso: rediseño UX/UI de FastPay en Pencil

Pega en el chat nuevo: «Lee `design/HANDOFF.md` y `design/PLAN.md` y continúa el rediseño en Pencil desde el lote 2».

## Contexto
- Proyecto: `C:\Projects\FlashCommerce` (FastPay: app de clientes, app del repartidor, Ops/Admin, API). Responder siempre en español.
- Producción está en S36 (Fase 1 del diseño v2 desplegada el 2026-12-03). Este trabajo es el **rediseño v3** basado en skills, todavía solo en Pencil, sin código.
- Reglas del usuario: commit, push y despliegue solo cuando lo pida; nunca imprimir secretos; nunca borrar contenedores Docker sin preguntar.

## Herramientas
- **Skill `frontend-design`** (en `~/.claude/skills/frontend-design`): reglas obligatorias para pantallas. Cargarla al empezar.
- **Skill `canvas-design`** (en `~/.claude/skills/canvas-design`): solo para piezas estáticas de marketing (pósters, banners). No usarla para pantallas de app.
- **Pencil (MCP `pencil`)**: documento `file:///c%3A/Projects/FlashCommerce/design/fastpay-app.pen`. Los archivos .pen solo se leen y escriben con las herramientas MCP (`get_app_state`, `read_skill`, `execute`, `save`); nunca con Read o Grep. Leer `read_skill` → `execute.md`, `pen-schema.md` y `guide/mobile-app.md` antes de dibujar.
- **Agente `design-validator`** (`.claude/agents/design-validator.md`): valida cada lote en solo lectura y devuelve un informe en español. Se lanza después de cada lote y lo que rechace se corrige antes de mostrárselo al usuario.

## Proceso acordado
1. Cargar `frontend-design` y respetar el plan de `design/PLAN.md` (tokens, tipografía, reglas, elemento memorable).
2. Dibujar el lote en Pencil, revisar los problemas de diseño con `Get` y `TakeScreenshot`, y guardar.
3. Lanzar `design-validator` con el brief y la lista de pantallas.
4. Corregir los desvíos, anotar el resultado en "Notas de validación" de `PLAN.md` y guardar.
5. Mostrar el lote al usuario y esperar su visto bueno antes del siguiente.
6. Al terminar el diseño: pasarlo a código en `apps/customer` y validar de nuevo (sección G del validador: el código coincide con el diseño).

## Estado del documento (página «App clientes»)
- Variables (desde el 2026-12-03 el color principal es rojo, ver PLAN.md): primario #D62828, primario-suave #FBEAEA, rojo #D62828, tinta (también para los precios) #141820, piedra #5B6170, linea #E2E4E9, fondo #F2F3F5, blanco, ok #0A7A45, font = Poppins.
- Componentes: `Status Bar` (c5NW1B) y `Tab Bar` (p7NGn), con las pestañas Inicio, Buscar, En vivo y Pedidos. Para marcar una pestaña activa en una instancia: fondo primario-suave con radio 14, e icono y texto en primario 600.
- **Lote 1 (aprobado por el validador, con las correcciones aplicadas):**
  - `Inicio` (EV2df): banda azul del pedido en curso (elemento memorable), En vivo, chips de rubro de 44 px y lista de tiendas en filas.
  - `Tienda` (R9etNd): portada, logo y nombre, datos con iconos, pestañas subrayadas, productos en filas, grilla de guarniciones y barra "Ver mi pedido · total".
  - `Carrito` (hIQpG): botones de cantidad de 44 px, "¿Algo más?" que se desliza de lado, resumen y botón "Continuar pedido" con el total.
- Lote 1: aprobado por el usuario el 2026-12-03.
- **Lote 2 (aprobado por el validador, con las correcciones aplicadas):** `Checkout` (Y8JFN), `Pago QR` (av21a), `Pago QR vencido` (yAcV0), `Seguimiento` (JoCwX) y `En vivo` (AeA89).
- Lote 2: aprobado por el usuario el 2026-12-03.
- **Lote 3 (aprobado por el validador, con las correcciones aplicadas):** `Buscar` (vz2My), `Mis pedidos` (t1cYg) y `Código de recuperación` (YxYQf).
- Pendiente: el visto bueno del usuario al lote 3 y confirmar si el código llega por WhatsApp o por SMS. Después: pasar a código en `apps/customer`.
- Para el código: precios, totales y las cuentas regresivas (9:42, 0:42) con `tabular-nums`; la cuenta regresiva debe respetar reduced-motion.

## Próximos lotes
- **Lote 2:** Checkout (datos, dirección, entrega o retiro, QR o "Efectivo al recibir"), Pago QR (cuenta regresiva, y al vencer "Generar nuevo QR" + "Pagar en efectivo al recibir"), Seguimiento ("Tu repartidor", nombre de pila y placa, mapa y progreso), En vivo (video, chat, productos, subasta).
- **Lote 3:** Buscar, Mis pedidos, código de recuperación de 6 dígitos (se mantiene por decisión del usuario).
- Después: app del repartidor (Fase 3) y Ops/Admin (Fase 4), en archivos o páginas aparte.

## Datos reales para los diseños
- Mr. Pollo, Sucursal Equipetrol: delivery 20–45 min, envío desde Bs 10, mínimo Bs 50, retiro 20 min, QR o efectivo.
  - Precios: Pollo a la Broaster desde Bs 21 (Económico Bs 21, Cuarto Bs 30), Arroz chaufa Bs 10, Papas fritas Bs 15, Plátano frito Bs 5, Coca-Cola personal Bs 12.
- Boutique Lisbeth: ropa, retiro en tienda, pago QR.
- Repartidor de ejemplo en staging: «Conductor», placa STG-160A.

## Notas del validador a tener presentes
- Tamaño mínimo de texto 12 px; táctil mínimo 44 × 44 px.
- El rojo de los precios solo va sobre blanco (4.76:1).
- Usar el mismo texto para la misma cosa en todo el flujo (por ejemplo, "Envío desde Bs 10").
- No usar " · " como separador de datos, ni etiquetas en mayúsculas, ni tarjetas iguales con sombra.

## Pendientes del código (apps/customer)
- Parte 1 (/tiendas) y parte 2 (Tienda y Carrito) en código y aprobadas. Parte 3 (Checkout, Pago QR, Seguimiento, En vivo) en código, por aprobar. Detalle en PLAN.md, «Paso a código».
- Las pruebas e2e de checkout y en vivo ya usan los textos nuevos, pero no se han corrido: hay que correrlas con el entorno levantado.
- Parte 4 (Mis pedidos y Código de recuperación) en código, por aprobar. El envío por WhatsApp está simulado (`RECOVERY_CODE_BY_WHATSAPP = false` en `recovery-login.tsx`); activarlo cuando exista la integración.
- El logo «MP» de POLLO001 usa el color fijo #c8102e en `flash-menu-client.tsx`; hay que cambiarlo por `brandColor` cuando la API lo tenga.
- `order-cart.tsx` compacta la cabecera también al desplazar hacia arriba (comportamiento anterior, sin cambiar).
- Los nombres de presentación con « · » («Coca-Cola · Personal») vienen de la API y la prueba e2e los usa.
