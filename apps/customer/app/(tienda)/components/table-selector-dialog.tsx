"use client";
import { useCheckout } from "./checkout-context";

/**
 * Table selection popup for dine-in: every active table by zone; OCCUPIED tables are shown
 * but cannot be chosen. Moved unchanged out of FlashMenuClient (composition phase 6b).
 */
export default function TableSelectorDialog() {
  const {
    diningTableZones,
    diningTables,
    loadDiningTables,
    setCheckoutError,
    setTableCode,
    setTableSelectorOpen,
    tableCode,
    tablesError,
    tablesLoading,
  } = useCheckout();

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
              En el local
            </p>

            <h3 className="mt-1 text-2xl font-bold">Mesa opcional</h3>

            <p className="mt-2 text-sm text-zinc-500">
              Elige la mesa que prefieres. El personal la confirma cuando
              llegas; las ocupadas no se pueden elegir.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setTableSelectorOpen(false)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-xl"
          >
            ×
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setTableCode("");
            setCheckoutError(null);
            setTableSelectorOpen(false);
          }}
          className="mt-5 w-full rounded-2xl border border-zinc-300 bg-white p-4 text-left transition hover:border-zinc-950"
        >
          <p className="font-bold text-zinc-950">Continuar sin mesa</p>

          <p className="mt-1 text-sm text-zinc-500">
            El personal podrá asignarte una mesa cuando llegues al local.
          </p>
        </button>

        <div className="mt-5 flex items-center justify-between gap-4 rounded-xl bg-zinc-50 px-4 py-3">
          <div className="text-sm">
            <span className="font-semibold">
              {
                diningTables.filter(
                  (table) => table.availability === "AVAILABLE",
                ).length
              }
            </span>{" "}
            disponibles
            {", "}
            <span className="font-semibold">
              {
                diningTables.filter(
                  (table) => table.availability === "OCCUPIED",
                ).length
              }
            </span>{" "}
            ocupadas
          </div>

          <button
            type="button"
            disabled={tablesLoading}
            onClick={() => void loadDiningTables().catch(() => undefined)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {tablesLoading ? "Actualizando…" : "Actualizar"}
          </button>
        </div>

        {tablesError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {tablesError}
          </div>
        )}

        {!tablesLoading && !tablesError && diningTables.length === 0 && (
          <div className="mt-5 rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500">
            No hay mesas configuradas para esta sucursal.
          </div>
        )}

        <div className="mt-6 space-y-6">
          {diningTableZones.map((zone) => (
            <section key={zone}>
              <h4 className="text-sm font-bold uppercase tracking-wider text-zinc-500">
                {zone}
              </h4>

              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {diningTables
                  .filter((table) => (table.zone || "Sin zona") === zone)
                  .map((table) => {
                    const available = table.availability === "AVAILABLE";

                    const selected = table.code === tableCode;

                    return (
                      <button
                        key={table.id}
                        type="button"
                        disabled={!available}
                        onClick={() => {
                          setTableCode(table.code);

                          setCheckoutError(null);

                          setTableSelectorOpen(false);
                        }}
                        className={`rounded-2xl border p-4 text-left transition ${
                          selected
                            ? "border-zinc-950 bg-zinc-100"
                            : available
                              ? "border-zinc-200 bg-white hover:border-zinc-950"
                              : "cursor-not-allowed border-zinc-200 bg-zinc-100 opacity-55"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold">{table.name}</p>

                            <p className="mt-1 text-xs text-zinc-500">
                              {table.code}
                            </p>
                          </div>

                          <span
                            className={`rounded-full px-2 py-1 text-xs font-bold ${
                              available
                                ? "bg-green-100 text-green-700"
                                : "bg-zinc-200 text-zinc-600"
                            }`}
                          >
                            {available ? "LIBRE" : "OCUPADA"}
                          </span>
                        </div>

                        <p className="mt-4 text-sm text-zinc-600">
                          Hasta {table.capacity} personas
                        </p>
                      </button>
                    );
                  })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
