"use client";
import { useEffect, useState } from "react";

import {
  getDiningTableContext,
  getDiningTables,
  type DiningTable,
  type DiningTableContextResponse,
  type FlashOrderType,
  type TableReservation,
} from "../../../lib/flash-api";

/**
 * Table selection for dine-in: the chosen table, the QR table context, a reservation
 * preorder and the table selector. Moved unchanged out of FlashMenuClient (composition phase 2).
 * `setOrderType` is FlashMenuClient's state setter: a valid table QR switches the order to DINE_IN.
 */
export function useTableSelection(
  tenantCode: string,
  branchCode: string,
  setOrderType: (orderType: FlashOrderType | null) => void,
  getErrorMessage: (error: unknown) => string,
) {
  const [tableCode, setTableCode] = useState("");

  const [tableContextToken, setTableContextToken] = useState<string | null>(
    null,
  );

  const [tableContext, setTableContext] =
    useState<DiningTableContextResponse | null>(null);

  const [reservationPreorder, setReservationPreorder] =
    useState<TableReservation | null>(null);

  const [tableContextLoading, setTableContextLoading] = useState(false);

  const [tableContextError, setTableContextError] = useState<string | null>(
    null,
  );

  // =========================================================
  // DISPONIBILIDAD DE MESAS
  //
  // La lista se obtiene desde GET /api/v1/tables.
  // Las mesas OCCUPIED se muestran, pero no pueden elegirse.
  // =========================================================

  const [diningTables, setDiningTables] = useState<DiningTable[]>([]);

  const [tablesLoading, setTablesLoading] = useState(false);

  const [tablesError, setTablesError] = useState<string | null>(null);

  const [tableSelectorOpen, setTableSelectorOpen] = useState(false);

  async function loadDiningTables() {
    setTablesLoading(true);
    setTablesError(null);

    try {
      const result = await getDiningTables(
        tenantCode,
        branchCode,
      );

      setDiningTables(result.tables);

      // Si la mesa seleccionada dejó de estar disponible,
      // limpiamos la selección para no permitir continuar
      // con información obsoleta.
      if (tableCode && !tableContext) {
        const selected = result.tables.find(
          (table) => table.code === tableCode,
        );

        if (!selected || selected.availability !== "AVAILABLE") {
          setTableCode("");
        }
      }

      return result;
    } catch (error) {
      setTablesError(getErrorMessage(error));

      throw error;
    } finally {
      setTablesLoading(false);
    }
  }

  function openTableSelector() {
    if (tableContext) {
      return;
    }

    setTableSelectorOpen(true);
    setTablesError(null);

    void loadDiningTables().catch(() => undefined);
  }

  const selectedDiningTable =
    diningTables.find((table) => table.code === tableCode) ?? null;

  const diningTableZones = Array.from(
    new Set(diningTables.map((table) => table.zone || "Sin zona")),
  );

  // =========================================================
  // QR CONTEXTUAL DE MESA
  //
  // El token se valida siempre contra el backend. Cuando es
  // válido, la mesa queda identificada y no puede cambiarse
  // manualmente desde este menú.
  // =========================================================

  useEffect(() => {
    const contextToken = new URLSearchParams(window.location.search)
      .get("tableContext")
      ?.trim();

    if (!contextToken) {
      return;
    }

    let cancelled = false;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts loading a table context read from window.location (browser-only; SSR-safe)
    setTableContextLoading(true);
    setTableContextError(null);

    void getDiningTableContext(contextToken)
      .then((context) => {
        if (cancelled) {
          return;
        }

        if (
          context.tenant !== tenantCode ||
          context.branch !== branchCode
        ) {
          throw new Error("El QR pertenece a otra sucursal.");
        }

        setTableContextToken(contextToken);
        setTableContext(context);
        setTableCode(context.table.code);
        setOrderType("DINE_IN");

        setDiningTables((current) => [
          context.table,
          ...current.filter((table) => table.id !== context.table.id),
        ]);

        // El QR identifica solo la mesa/sesion fisica.
        // La propiedad del pedido sigue siendo del navegador
        // mediante su propio trackingToken persistido.
        // Nunca adoptar ni borrar aqui el pedido de otro cliente.
      })
      .catch(() => {
        if (cancelled) {
          return;
        }

        setTableContextToken(null);
        setTableContext(null);
        setTableCode("");
        setTableContextError(
          "El código QR de esta mesa no es válido o ya venció. Solicita al personal un QR actualizado.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setTableContextLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- same dependencies as before the move; setOrderType is a stable state setter
  }, [
    tenantCode,
    branchCode,
  ]);

  return {
    tableCode,
    setTableCode,
    tableContextToken,
    tableContext,
    reservationPreorder,
    setReservationPreorder,
    tableContextLoading,
    tableContextError,
    diningTables,
    setDiningTables,
    tablesLoading,
    tablesError,
    setTablesError,
    tableSelectorOpen,
    setTableSelectorOpen,
    loadDiningTables,
    openTableSelector,
    selectedDiningTable,
    diningTableZones,
  };
}
