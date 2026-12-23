import { DriverSessionClient } from "./components/driver-session-client";
import { DriverPhoneGate } from "./components/driver-phone-gate";

// A deployment for a single business sets its code. Otherwise the driver signs in with their phone and chooses
// a fleet (FastPay Envíos E1), or, while the phone sign-in is off, types the business code once.
const driverTenantCode =
  process.env.NEXT_PUBLIC_FLASH_TENANT_CODE?.trim().toUpperCase() || "";

export default function DriverPage() {
  if (driverTenantCode) return <DriverSessionClient tenantCode={driverTenantCode} />;
  return <DriverPhoneGate />;
}
