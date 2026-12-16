"use client";
import { accountApi, storeProfile, useAccountStatus, withStoreSession } from "../../../lib/account-api";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { useResetOnChange } from "../../../lib/use-reset-on-change";
import {
  FlashApiError, registerCustomerRecovery, updateCustomerRecoveryName, normalizeRecoveryContactPhone, recoveryAccessError, type CustomerRecoveryProfile,
  enrollCustomerRecovery,
  getCustomerRecoveryOrders,
  getOrderTracking,
  loginCustomerRecovery,
  linkCustomerRecoveryOrders,
  logoutCustomerRecovery,
  type FlashOrderType,
} from "../../../lib/flash-api";
import { buildOrderVaultEntry, type CustomerOrderVaultEntry } from "./use-order-vault";

/** What the customer account needs from FlashMenuClient (checkout contact fields and "Mis pedidos"). */
export interface CustomerAccountInput {
  tenantCode: string;
  branchCode: string;
  customerName: string;
  setCustomerName: Dispatch<SetStateAction<string>>;
  customerPhone: string;
  setCustomerPhone: Dispatch<SetStateAction<string>>;
  checkoutOpen: boolean;
  orderType: FlashOrderType | null;
  draftRestoring: boolean;
  orderBusy: boolean;
  orderVault: CustomerOrderVaultEntry[];
  orderVaultOpen: boolean;
  readOrderVault: () => CustomerOrderVaultEntry[];
  writeOrderVault: (entries: CustomerOrderVaultEntry[]) => boolean;
  getErrorMessage: (error: unknown) => string;
}

/**
 * Customer account: checkout contact profile, PIN registration (auto-saved) and the
 * "Mis pedidos" recovery login/enroll/logout. Moved unchanged out of FlashMenuClient
 * (composition phase 4a).
 */
export function useCustomerAccount({
  tenantCode,
  branchCode,
  customerName,
  setCustomerName,
  customerPhone,
  setCustomerPhone,
  checkoutOpen,
  orderType,
  draftRestoring,
  orderBusy,
  orderVault,
  orderVaultOpen,
  readOrderVault,
  writeOrderVault,
  getErrorMessage,
}: CustomerAccountInput) {
  const [customerRecoveryPhone, setCustomerRecoveryPhone] = useState("");
  const [customerRecoveryPin, setCustomerRecoveryPin] = useState("");
  const [
    customerRecoverySelectedTrackingToken,
    setCustomerRecoverySelectedTrackingToken,
  ] = useState("");
  const [customerRecoveryBusy, setCustomerRecoveryBusy] = useState(false);
  const [customerRecoveryError, setCustomerRecoveryError] =
    useState<string | null>(null);
  const [customerRecoveryMessage, setCustomerRecoveryMessage] =
    useState<string | null>(null);
  const [customerRecoveryAuthenticated, setCustomerRecoveryAuthenticated] =
    useState(false);
  const [checkoutProfile, setCheckoutProfile] = useState<CustomerRecoveryProfile | null>(null);
  const [registrationPin, setRegistrationPin] = useState('');
  const [contactMode, setContactMode] = useState<'recover'|'register'>('recover');
  const [editingContact, setEditingContact] = useState(false);
  const [registrationBusy, setRegistrationBusy] = useState(false);
  const [registrationLoading, setRegistrationLoading] = useState(true);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  const registrationLock = useRef(false);
  const registrationMounted = useRef(false);
  const contactEdited = useRef(false);
  // With the FastPay account on, nobody types a PIN: the buyer signs in with a code or buys as a guest.
  const account = useAccountStatus();
  const accountsOn = account?.phoneSignIn ?? false;
  const signedIn = account?.signedIn ?? false;
  const normalizedRegistrationName = customerName.trim().replace(/\s+/g, ' ');
  const normalizedRegistrationPhone = normalizeRecoveryContactPhone(customerPhone);
  const sameProfilePhone = Boolean(checkoutProfile && checkoutProfile.tenantCode === tenantCode && normalizedRegistrationPhone === checkoutProfile.phone);
  const registrationNameValid = normalizedRegistrationName.length >= 2 && normalizedRegistrationName.length <= 120;
  const registrationPhoneValid = /^[0-9]{7,15}$/.test(normalizedRegistrationPhone);
  const registrationReady = registrationPhoneValid && (sameProfilePhone ? registrationNameValid && (!editingContact || /^[0-9]{6}$/.test(registrationPin)) : /^[0-9]{6}$/.test(registrationPin) && (contactMode === 'recover' || registrationNameValid));
  const registrationEnabled = checkoutOpen && Boolean(orderType) && orderType !== 'DINE_IN' && !draftRestoring && !orderBusy && !customerRecoveryBusy;
  const guestCheckout = accountsOn && !sameProfilePhone;
  const guestReady = guestCheckout && registrationNameValid && /^[0-9]{8,15}$/.test(normalizedRegistrationPhone) && !registrationLoading;
  const registrationSaved = guestReady || !editingContact && registrationReady && sameProfilePhone && normalizedRegistrationName === checkoutProfile?.fullName && !registrationBusy && !registrationLoading && !registrationError;
  const registrationMessage = registrationLoading ? 'Verificando tus datos guardados…' : guestCheckout ? (!registrationNameValid ? 'Completa tu nombre completo.' : guestReady ? 'Compras como invitado.' : 'Ingresa un teléfono válido.') : (contactMode === 'register' || sameProfilePhone) && !registrationNameValid ? 'Completa tu nombre completo.' : !registrationPhoneValid ? 'Ingresa un teléfono válido.' : !registrationReady ? 'Completa tu código de recuperación de 6 dígitos.' : 'Tus datos se guardarán automáticamente.';
  // This key stays in memory only. Versions invalidate a late result after edits,
  // draft restoration, checkout closure or a tenant change (including A -> B -> A).
  const registrationKey = JSON.stringify([tenantCode, customerName, customerPhone, registrationPin, contactMode, editingContact, checkoutOpen, orderType === 'DINE_IN', draftRestoring]);
  const registrationVersion = useRef({ key: registrationKey, value: 0 });
  if (registrationVersion.current.key !== registrationKey) {
    registrationVersion.current = { key: registrationKey, value: registrationVersion.current.value + 1 };
  }

  useEffect(() => {
    registrationMounted.current = true;
    return () => { registrationMounted.current = false; registrationVersion.current.value++; };
  }, []);

  useResetOnChange([tenantCode, checkoutOpen, signedIn], () => setRegistrationLoading(true));
  useEffect(() => {
    let active = true;
    const version = registrationVersion.current.value;
    storeProfile(tenantCode).then(profile => {
      if (!active || version !== registrationVersion.current.value || profile.tenantCode !== tenantCode) return;
      setCheckoutProfile(profile); setRegistrationError(null); setRegistrationPin('');
      setCustomerRecoveryAuthenticated(true);
      setCustomerRecoveryPhone(profile.phone);
      if (profile.fastpayAccount || !contactEdited.current || (!editingContact && normalizedRegistrationPhone === profile.phone)) {
        setCustomerName(profile.fullName);
        setCustomerPhone(profile.phone);
        setEditingContact(!profile.fullName);
      }
    }).catch(error => {
      if (!active) return;
      setCheckoutProfile(null); setCustomerRecoveryAuthenticated(false);
      if (!(error instanceof FlashApiError && error.status === 401)) setRegistrationError(recoveryAccessError(error));
    })
      .finally(() => { if (active) setRegistrationLoading(false); });
    return () => { active = false; };
  }, [tenantCode, checkoutOpen, signedIn]);

  async function saveCheckoutRegistration() {
    if (registrationLock.current || registrationLoading || !registrationEnabled || !registrationReady) return;
    const version = registrationVersion.current.value;
    const tenant = tenantCode;
    const name = normalizedRegistrationName;
    const phone = normalizedRegistrationPhone;
    registrationLock.current = true;
    setRegistrationBusy(true); setRegistrationError(null);
    try {
      if (editingContact && sameProfilePhone) await updateCustomerRecoveryName(tenant, name, phone, registrationPin);
      else if (!sameProfilePhone && contactMode === 'recover') await loginCustomerRecovery(tenant, phone, registrationPin);
      else if (!sameProfilePhone) await registerCustomerRecovery(tenant, name, phone, registrationPin);
      // Enabling checkout requires a verified HttpOnly session, not just a POST success.
      const profile = await storeProfile(tenant);
      if (!registrationMounted.current) return;
      if (version !== registrationVersion.current.value) {
        setCheckoutProfile(null);
        setRegistrationError('Tus datos cambiaron durante el guardado. Revísalos y pulsa Reintentar.');
        return;
      }
      if (profile.tenantCode !== tenant || profile.phone !== phone || (editingContact && profile.fullName !== name)) throw new Error('Session could not be verified');
      setCheckoutProfile(profile); setCustomerName(profile.fullName); setCustomerPhone(profile.phone);
      setCustomerRecoveryPhone(profile.phone); setCustomerRecoveryAuthenticated(true); setRegistrationPin(''); setEditingContact(!profile.fullName);
    } catch (error) {
      if (!registrationMounted.current) return;
      if (error instanceof FlashApiError && error.status === 401) { setCheckoutProfile(null); setCustomerRecoveryAuthenticated(false); }
      setRegistrationError(recoveryAccessError(error));
    } finally {
      registrationLock.current = false;
      if (registrationMounted.current) setRegistrationBusy(false);
    }
  }

  useEffect(() => {
    if (editingContact || !registrationEnabled || !registrationReady || registrationSaved || registrationBusy || registrationLoading || registrationError) return;
    const timer = window.setTimeout(() => { void saveCheckoutRegistration(); }, 900);
    return () => window.clearTimeout(timer);
    // Input changes reset the debounce. A failed request requires an explicit retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingContact, registrationKey, registrationEnabled, registrationReady, registrationSaved, registrationBusy, registrationLoading, registrationError]);

  useResetOnChange([orderVaultOpen, checkoutProfile?.phone, customerPhone], () => {
    if (orderVaultOpen) setCustomerRecoveryPhone(value => value || checkoutProfile?.phone || customerPhone);
  });

  function validateCustomerRecoveryCredentials(): {
    phone: string;
    pin: string;
  } | null {
    const phone = customerRecoveryPhone.trim();
    const pin = customerRecoveryPin.trim();

    if (!phone) {
      setCustomerRecoveryError("Ingresa tu teléfono.");
      return null;
    }

    if (!/^\d{6}$/.test(pin)) {
      setCustomerRecoveryError("El PIN debe tener exactamente 6 dígitos.");
      return null;
    }

    return { phone, pin };
  }

  async function syncCustomerRecoveryOrders(
    silent = false,
  ): Promise<number | null> {
    if (!silent) {
      setCustomerRecoveryError(null);
    }

    try {
      // A successful read proves the session before any local-order association.
      let page = await withStoreSession(tenantCode, () => getCustomerRecoveryOrders(tenantCode, branchCode));
      const localTokens = readOrderVault().map(entry => entry.trackingToken);
      for (let index=0; index<localTokens.length; index+=100) {
        await linkCustomerRecoveryOrders(tenantCode, branchCode, localTokens.slice(index,index+100));
      }
      if (localTokens.length) page = await getCustomerRecoveryOrders(tenantCode, branchCode);
      const recovered: CustomerOrderVaultEntry[] = [];
      const seen = new Set<string>();
      for (;;) {
        for (const trackingToken of page.orderTrackingTokens) {
          try {
            const order = await getOrderTracking(trackingToken);
            if (order.tenant.code === tenantCode && order.branch.code === branchCode) {
              recovered.push(buildOrderVaultEntry(order));
            }
          } catch { /* Keep existing access if an individual order is temporarily unavailable. */ }
        }
        writeOrderVault([...readOrderVault(), ...recovered]);
        if (!page.nextCursor) break;
        if (seen.has(page.nextCursor)) throw new Error("No se pudo completar el historial. Vuelve a abrir Mis pedidos.");
        seen.add(page.nextCursor);
        page = await getCustomerRecoveryOrders(tenantCode, branchCode, page.nextCursor);
      }
      setCustomerRecoveryAuthenticated(true);

      return recovered.length;
    } catch (error) {
      setCustomerRecoveryAuthenticated(false);

      if (!silent) {
        setCustomerRecoveryError(
          `No se pudieron recuperar tus pedidos: ${getErrorMessage(error)}`,
        );
      }

      return null;
    }
  }

  async function handleEnrollCustomerRecovery() {
    const credentials = validateCustomerRecoveryCredentials();

    if (!credentials) {
      return;
    }

    const trackingToken =
      customerRecoverySelectedTrackingToken ||
      orderVault[0]?.trackingToken ||
      "";

    if (!trackingToken) {
      setCustomerRecoveryError(
        "Primero necesitas un pedido guardado en este navegador para activar la recuperación.",
      );
      return;
    }

    setCustomerRecoveryBusy(true);
    setCustomerRecoveryError(null);
    setCustomerRecoveryMessage(null);

    try {
      await enrollCustomerRecovery(
        trackingToken,
        credentials.phone,
        credentials.pin,
      );

      const recoveredCount = await syncCustomerRecoveryOrders(false);

      if (recoveredCount === null) {
        return;
      }

      setCustomerRecoveryMessage(
        recoveredCount === 1
          ? "Recuperación activada. Tu pedido ya puede recuperarse en otro navegador."
          : `Recuperación activada. ${recoveredCount} pedidos relacionados ya pueden recuperarse en otro navegador.`,
      );
    } catch (error) {
      setCustomerRecoveryError(
        `No se pudo activar la recuperación: ${getErrorMessage(error)}`,
      );
    } finally {
      setCustomerRecoveryBusy(false);
    }
  }

  async function handleLoginCustomerRecovery() {
    const credentials = validateCustomerRecoveryCredentials();

    if (!credentials) {
      return;
    }

    setCustomerRecoveryBusy(true);
    setCustomerRecoveryError(null);
    setCustomerRecoveryMessage(null);

    try {
      await loginCustomerRecovery(
        tenantCode,
        credentials.phone,
        credentials.pin,
      );

      setCustomerRecoveryPin('');
      try { const profile = await storeProfile(tenantCode); setCheckoutProfile(profile);
        setCustomerName(profile.fullName); setCustomerPhone(profile.phone); setEditingContact(!profile.fullName); setRegistrationPin(''); } catch { /* Orders still recover if profile fetch fails. */ }
      const recoveredCount = await syncCustomerRecoveryOrders(false);

      if (recoveredCount === null) {
        return;
      }

      setCustomerRecoveryMessage(
        recoveredCount === 1
          ? "Pedido recuperado en este navegador."
          : `${recoveredCount} pedidos recuperados en este navegador.`,
      );
    } catch (error) {
      setCustomerRecoveryError(recoveryAccessError(error));
    } finally {
      setCustomerRecoveryBusy(false);
    }
  }

  async function handleLogoutCustomerRecovery() {
    setCustomerRecoveryBusy(true);
    setCustomerRecoveryError(null);
    setCustomerRecoveryMessage(null);

    try {
      if (signedIn) await accountApi.logout();
      else await logoutCustomerRecovery();
      setCheckoutProfile(null); setRegistrationPin(''); setEditingContact(false); setContactMode('recover'); setCustomerName(''); setCustomerPhone('');
      setCustomerRecoveryAuthenticated(false);
      setCustomerRecoveryMessage(
        signedIn ? "Cerraste sesión. Los pedidos guardados en este navegador siguen aquí." : "Sesión de recuperación cerrada. Los pedidos guardados en este navegador permanecen aquí.",
      );
    } catch (error) {
      setCustomerRecoveryError(
        `No se pudo cerrar la sesión de recuperación: ${getErrorMessage(error)}`,
      );
    } finally {
      setCustomerRecoveryBusy(false);
    }
  }

  // Refs stay inside the hook; FlashMenuClient reads/writes them through these functions.
  function markContactEdited() {
    contactEdited.current = true;
  }

  function isRegistrationLocked() {
    return registrationLock.current;
  }

  return {
    customerRecoveryPhone,
    setCustomerRecoveryPhone,
    customerRecoveryPin,
    setCustomerRecoveryPin,
    customerRecoverySelectedTrackingToken,
    setCustomerRecoverySelectedTrackingToken,
    customerRecoveryBusy,
    customerRecoveryError,
    setCustomerRecoveryError,
    customerRecoveryMessage,
    setCustomerRecoveryMessage,
    customerRecoveryAuthenticated,
    setCustomerRecoveryAuthenticated,
    checkoutProfile,
    setCheckoutProfile,
    registrationPin,
    setRegistrationPin,
    contactMode,
    setContactMode,
    editingContact,
    setEditingContact,
    registrationBusy,
    registrationLoading,
    registrationError,
    setRegistrationError,
    isRegistrationLocked,
    markContactEdited,
    sameProfilePhone,
    guestCheckout,
    accountsOn,
    registrationReady,
    registrationEnabled,
    registrationSaved,
    registrationMessage,
    saveCheckoutRegistration,
    syncCustomerRecoveryOrders,
    handleEnrollCustomerRecovery,
    handleLoginCustomerRecovery,
    handleLogoutCustomerRecovery,
  };
}
