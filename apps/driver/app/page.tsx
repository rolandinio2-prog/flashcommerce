import { DriverSessionClient } from "./components/driver-session-client";
import { DriverTenantGate } from "./components/driver-tenant-gate";

// A deployment for a single business sets its code; otherwise (web and phone) the driver types it once.
const driverTenantCode =
  process.env.NEXT_PUBLIC_FLASH_TENANT_CODE?.trim().toUpperCase() || "";

export default function DriverPage() {
  if (driverTenantCode) return <DriverSessionClient tenantCode={driverTenantCode} />;
  return <DriverTenantGate />;
}
