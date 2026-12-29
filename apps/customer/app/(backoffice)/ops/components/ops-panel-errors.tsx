"use client";

/**
 * Errors of a panel that refreshes by itself. `load` goes away when a refresh works; `action` stays until the
 * next action or until the person closes it, so nobody misses why something was not done.
 */
export default function OpsPanelErrors({ load, action, onClose }: { load: string | null; action: string | null; onClose: () => void }) {
  if (!load && !action) return null;
  return (
    <div className="mt-5 space-y-3 first:mt-0">
      {load && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-700">{load}</p>}
      {action && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          <p role="alert" className="grow font-semibold">{action}</p>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-bold text-zinc-950">Cerrar</button>
        </div>
      )}
    </div>
  );
}
