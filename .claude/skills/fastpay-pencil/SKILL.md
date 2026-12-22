---
name: fastpay-pencil
description: FastPay's design workflow in Pencil (pen.dev MCP) — use it for any FastPay screen design, redesign batch, design change, design-to-code pass or design/code token sync, whether in design/app/fastpay-app.pen or in apps/customer and apps/driver. It wraps the official pen-dev skill with FastPay's brief, tokens, batch-and-approval process, design-validator gate and code verification. Triggers on "diseña", "rediseño", "lote", "Pencil", ".pen", "pásalo a código", "sincroniza tokens", or any change to how a FastPay screen looks.
---

# FastPay en Pencil

This skill is the FastPay layer on top of the official pen.dev skill. The official skill teaches the tool; this one says how FastPay uses it. Answer the user in Spanish.

## 1. Start of every design session

1. Read `design/app/HANDOFF.md` (state, node ids, pending items) and `design/app/PLAN.md` (brief, tokens, rules, validation notes). They are the source of truth; this skill does not repeat their content.
2. Load the screen rules: the user skill `frontend-design`. `canvas-design` is only for static marketing pieces, never for app screens.
3. Read the official Pencil skill with the MCP tool `read_skill`: `SKILL.md`, then `execute.md`, `pen-schema.md` and the guide for the task (`guide/mobile-app.md` for the customer and driver apps, `guide/web-app.md` for Ops/Admin, `guide/code.md` or `code-website.md` for design-to-code).
4. `get_app_state` to find the document. FastPay has three:
   - `file:///c%3A/Projects/FlashCommerce/design/app/fastpay-app.pen`: mobile apps, pages «App clientes» and «App repartidor». Rules in `design/app/PLAN.md`.
   - `file:///c%3A/Projects/FlashCommerce/design/web/fastpay-web.pen`: Ops/Admin and the desktop store. Rules in `design/web/PLAN.md` (read it too; it adds the web brief and desktop sizes). Use `guide/web-app.md` (and `guide/landing-page.md` for the store).
   - `file:///c%3A/Projects/FlashCommerce/design/platform/fastpay-platform.pen`: the FastPay platform console and store personalization. Rules in `design/platform/PLAN.md` (read it too). Use `guide/web-app.md`.
   `execute` acts on the open document that matches `uri` only if Pencil has it open; check `get_app_state` first, and never run a write on a document you did not mean.

Never open a `.pen` file with Read, Grep or Bash: only the MCP tools.

## 2. Tokens: use variables, never raw hex

- Read the document's variables first: `execute` with `Print(GetVariables())`.
- Reference them as `$primario`, `$tinta`, `$piedra`, `$linea`, `$fondo`, `$ok`, `$primario-suave`, `$blanco`. The canonical list is `tokens.json` in this skill folder and the table in `PLAN.md`.
- A raw hex is allowed only for things that are not FastPay tokens and are written down as such in `PLAN.md`: a store's own brand color (e.g. #C8102E for Mr. Pollo), the status bar mock-up, dark overlays in En vivo.
- Changing a token is a user decision. When the user changes one, update in the same session: the Pencil variable (`SetVariables`, merge, never `replace: true`), `PLAN.md` (table + dated note), `tokens.json`, and the code (step 5).

## 3. Drawing a batch

Follow the official skill's `execute` rules. On top of them, for FastPay:
- One batch = the screens agreed in `PLAN.md`/HANDOFF. Ask before starting a batch that is not there.
- Start from what exists: copy an approved screen or instance `Status Bar` (c5NW1B) and `Tab Bar` (p7NGn) instead of redrawing them. Put new reusable parts above the screens.
- Quality floor while drawing (the validator checks it again): text ≥ 12 px, touch targets ≥ 44 × 44, 360–390 px wide screens with `clip: true`, money as «Bs 12» / «Bs 12.50», Spanish (Bolivia) copy, same words for the same thing across the flow, no " · " joins, no ALL-CAPS labels, no identical shadowed cards, radius hierarchy 20/14/12/8, no shadows.
- Use real data from HANDOFF «Datos reales para los diseños», never lorem ipsum.
- Verify each finished screen in the same `execute`: a `Get` visitor for `ctx.problems` (with `resolveInstances: true`) and one `TakeScreenshot` of that screen. Fix problems before moving on. `save` when the batch is done.

## 4. Validation gate (mandatory before showing the user)

1. Launch the `design-validator` agent with: the document uri, the screen names and node ids of the batch, and the brief/decisions that apply.
2. Fix every FAIL it reports, directly on the existing nodes (never delete and redraw). Re-run it if the verdict was RECHAZADO.
3. Write the result in `PLAN.md` «Notas de validación» (verdict, what was corrected, user decisions that override a rule) and update HANDOFF «Estado del documento» with the new node ids.
4. Show the batch to the user with the screen names in backticks and wait for their approval. Do not start the next batch without it.

## 5. Design to code

Only after the user approved the batch. Code lives in `apps/customer` (and `apps/driver` for the driver app); read `apps/<app>/AGENTS.md` first — it is Next 16 with breaking changes.

1. Read the approved screen with `Get` (depth as needed, `resolveVariables: true`) and a `TakeScreenshot`; build the component from that, reusing existing components and `lib/money.ts` for money.
2. Tokens in code use the same names as Pencil (`--primario`, `--tinta`…). Run the token check from the repo root:
   `node .claude/skills/fastpay-pencil/scripts/check-css-tokens.mjs`
   It compares every CSS definition of a FastPay token in `apps/customer` and `apps/driver` with `tokens.json` and exits 1 on a mismatch.
3. Check the real page at 360 and 390 px against the Pencil screenshot: colors, type sizes and weights, spacing, copy. When in doubt about a value, measure it in the browser (`getComputedStyle`) rather than eyeballing.
4. Prices, totals and countdowns use `tabular-nums`; countdowns respect `prefers-reduced-motion`.
5. Run the `design-validator` again with the changed files and the Pencil screen ids (its section G: code matches design). For accessibility, also run the AccessLint `accessibility-scan` on the running page.
6. Every deviation forced by missing API data goes to `PLAN.md` «Paso a código» as a «Desvío», not silently into the design.

Branches, commits and PRs follow the project's usual flow: the user commits, pushes and merges.

## 6. Things this skill must not do

- Do not use the `pen` CLI or another agent to generate FastPay screens: it bypasses this process and the validator.
- Do not install or follow other Pencil skills: their tool names (`batch_design`, `get_editor_state`…) belong to an older MCP and conflict with `execute`.
- The `impeccable` skill is installed for its checklists (`audit`, `harden`, `critique`) and its detector (`scripts/impeccable-detect.sh`). Its style commands (`bolder`, `colorize`, `delight`, `overdrive`, `typeset`, `shape`, `init`, `live`…) change the look: run them only if the user asks for that command by name. Never install its hooks (`impeccable hooks …`, `.claude/settings.json`). The FastPay brief and tokens win over its advice.
- Do not use `get_style` archetypes for FastPay: the brand and tokens are already defined. They are fine for unrelated one-off pieces only if the user asks.
