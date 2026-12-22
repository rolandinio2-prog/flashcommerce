# Product

<!-- impeccable:product-schema 1 -->

This file exists so the `impeccable` skill finds the product context. It is short on purpose: the real sources are listed below and win over anything here or in the skill.

## Platform

web

## Users
- Buyers in Bolivia who order from local stores (food, clothing and more) on a phone, often on mobile data.
- Store staff (owner, manager, cashier) who run orders, cash, tables and deliveries in Ops and Administración, on a computer or tablet.
- Drivers who deliver orders with the driver app.
- The FastPay operator, in the platform console.

## Product Purpose
FastPay (by CLEANCODE S.R.L.) lets local stores sell online with their own store page, QR payments, delivery, live selling and auctions, inside one marketplace.

## Operating Context
- Spanish (Bolivia) only. Money is written «Bs 12» or «Bs 12.50».
- The buyer and driver apps are Capacitor apps that load the web; check pages at 360 and 390 px. Ops, Admin and the marketplace are also used at 1024, 1280, 1440 and 1920 px.

## Capabilities and Constraints
Where the truth lives (read these, do not copy them here):
- Tokens (colors, Poppins, radii, minimums): `.claude/skills/fastpay-pencil/tokens.json`.
- Design brief, rules and decisions: `design/app/PLAN.md`, `design/web/PLAN.md`, `design/platform/PLAN.md`, `design/marketplace/PLAN.md`.
- How a design becomes code: skills `fastpay-pencil` and `flashcommerce-design-system`.
- Approved screens live in the `.pen` files; their copy is approved and must not be rewritten.

## Brand Commitments
The FastPay visual identity is already decided. Do not propose a new visual world, new fonts or new colors; each store's own brand color comes from its settings, not from tokens.

## Evidence on Hand
Real data for designs is listed in `design/app/HANDOFF.md`. There are no example videos or testimonials yet: do not invent them.

## Product Principles
- The text says what the system does: never promise something the code does not do.
- Never drop safety, legal or money copy.
- Never put a specific business in the code.

## Accessibility & Inclusion
Text 12 px or larger, touch targets 44 × 44 px or larger, visible focus, `prefers-reduced-motion` respected, light theme only.
