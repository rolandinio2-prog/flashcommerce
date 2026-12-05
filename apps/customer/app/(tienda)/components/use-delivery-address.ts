"use client";
import { useEffect, useState } from "react";

import { useResetOnChange } from "../../../lib/use-reset-on-change";
import {
  autocompleteDeliveryAddress,
  resolveDeliveryAddress,
  type DeliveryAddressLocation,
  type DeliveryAddressSuggestion,
  type FlashOrderType,
} from "../../../lib/flash-api";

/**
 * Delivery address entry: the typed address, autocomplete suggestions, resolving a
 * suggestion to a location and the map toggle. Moved unchanged out of FlashMenuClient
 * (composition phase 3). The delivery quote stays in the checkout.
 */
export function useDeliveryAddress(
  tenantCode: string,
  branchCode: string,
  orderType: FlashOrderType | null,
  getErrorMessage: (error: unknown) => string,
) {
  const [deliveryAddress, setDeliveryAddress] = useState("");

  const [deliveryAddressSuggestions, setDeliveryAddressSuggestions] =
    useState<DeliveryAddressSuggestion[]>([]);

  const [deliveryAddressSearching, setDeliveryAddressSearching] =
    useState(false);

  const [deliveryAddressResolving, setDeliveryAddressResolving] =
    useState(false);

  const [deliveryAddressError, setDeliveryAddressError] =
    useState<string | null>(null);

  const [selectedDeliveryAddress, setSelectedDeliveryAddress] =
    useState<DeliveryAddressLocation | null>(null);

  const [deliveryMapOpen, setDeliveryMapOpen] = useState(false);

  // =========================================================
  // DIRECCION DE DELIVERY
  //
  // Buscamos sugerencias solamente a partir de 3 caracteres.
  // Una direccion queda valida para checkout solo despues de
  // resolver una sugerencia y conservar su placeId + lat/lng.
  // =========================================================

  useResetOnChange([orderType, deliveryAddress, selectedDeliveryAddress, tenantCode, branchCode], () => {
    const input = deliveryAddress.trim();
    setDeliveryAddressSearching(false);
    if (orderType !== "DELIVERY" || (selectedDeliveryAddress && selectedDeliveryAddress.formattedAddress.trim() === input) || input.length < 3) {
      setDeliveryAddressSuggestions([]);
      setDeliveryAddressError(null);
    }
  });
  useEffect(() => {
    if (orderType !== "DELIVERY") {
      return;
    }

    const normalizedInput = deliveryAddress.trim();

    if (
      selectedDeliveryAddress &&
      selectedDeliveryAddress.formattedAddress.trim() === normalizedInput
    ) {
      return;
    }

    if (normalizedInput.length < 3) {
      return;
    }

    const controller = new AbortController();

    const timerId = window.setTimeout(() => {
      setDeliveryAddressSearching(true);
      setDeliveryAddressError(null);

      void autocompleteDeliveryAddress(
        tenantCode,
        branchCode,
        normalizedInput,
        controller.signal,
      )
        .then((response) => {
          if (controller.signal.aborted) {
            return;
          }

          setDeliveryAddressSuggestions(response.suggestions);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
            return;
          }

          const message = getErrorMessage(error);

          setDeliveryAddressSuggestions([]);

          setDeliveryAddressError(
            message === "Delivery is not enabled for this branch"
              ? "Delivery todavía no está disponible en esta sucursal."
              : "No pudimos mostrar sugerencias. Puedes elegir el punto en el mapa o escribir la dirección completa y pulsar Calcular envío.",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setDeliveryAddressSearching(false);
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- same dependencies as before the move; getErrorMessage is a pure helper
  }, [
    orderType,
    deliveryAddress,
    selectedDeliveryAddress,
    tenantCode,
    branchCode,
  ]);

  function handleDeliveryAddressChange(value: string) {
    setDeliveryAddress(value);
    setSelectedDeliveryAddress(null);
    setDeliveryAddressSuggestions([]);
    setDeliveryAddressError(null);
  }

  async function selectDeliveryAddressSuggestion(
    suggestion: DeliveryAddressSuggestion,
  ) {
    setDeliveryAddressResolving(true);
    setDeliveryAddressError(null);

    try {
      const response = await resolveDeliveryAddress(
        tenantCode,
        branchCode,
        suggestion.placeId,
      );

      setDeliveryAddress(response.location.formattedAddress);
      setSelectedDeliveryAddress(response.location);
      if (response.location.requiresMapConfirmation) {
        setDeliveryAddressError("Encontramos una ubicación aproximada. Ajusta el punto de entrega en el mapa.");
        setDeliveryMapOpen(true);
      }
      setDeliveryAddressSuggestions([]);
    } catch (error) {
      const message = getErrorMessage(error);

      setSelectedDeliveryAddress(null);

      setDeliveryAddressError(
        message === "Delivery is not enabled for this branch"
          ? "Delivery todavía no está disponible en esta sucursal."
          : "No pudimos verificar esa dirección. Intenta nuevamente.",
      );
    } finally {
      setDeliveryAddressResolving(false);
    }
  }

  return {
    deliveryAddress,
    setDeliveryAddress,
    deliveryAddressSuggestions,
    setDeliveryAddressSuggestions,
    deliveryAddressSearching,
    setDeliveryAddressSearching,
    deliveryAddressResolving,
    setDeliveryAddressResolving,
    deliveryAddressError,
    setDeliveryAddressError,
    selectedDeliveryAddress,
    setSelectedDeliveryAddress,
    deliveryMapOpen,
    setDeliveryMapOpen,
    handleDeliveryAddressChange,
    selectDeliveryAddressSuggestion,
  };
}
