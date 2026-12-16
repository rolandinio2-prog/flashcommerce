"use client";

import { useAccountStatus } from "../../../lib/account-api";
import { Icon } from "./fp-icons";

/** Access to the account from the marketplace bar (Pencil faJKT). Hidden while signing in is off. */
export default function AccountLink({ className }: { className?: string }) {
  const status = useAccountStatus();
  if (!status?.phoneSignIn) return null;
  if (status.signedIn) return <a href="/cuenta" className={className} aria-label="Mi cuenta"><Icon name="user" /></a>;
  return (
    <a href="/ingresar" className={className} aria-label="Ingresar"
      onClick={(event) => { event.currentTarget.href = `/ingresar?next=${encodeURIComponent(window.location.pathname + window.location.search)}`; }}>
      <Icon name="user" />
    </a>
  );
}
