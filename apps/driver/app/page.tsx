import { DriverSessionClient } from "./components/driver-session-client";
import { DriverTenantGate } from "./components/driver-tenant-gate";

// Web: one business per deployment (env). Mobile app: the driver enters their business code once.
const driverTenantCode =
  process.env.NEXT_PUBLIC_FLASH_TENANT_CODE?.trim().toUpperCase() || "";

export default function DriverPage() {
  if (driverTenantCode) return <DriverSessionClient tenantCode={driverTenantCode} />;
  if (process.env.FLASH_MOBILE === "1" || process.env.NEXT_PUBLIC_FLASH_MOBILE_API_ORIGIN)
    return <DriverTenantGate />;
  return <DriverSessionClient tenantCode="POLLO001" />;
}
