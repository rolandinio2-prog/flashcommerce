"use client";

import { useEffect } from "react";

import { stayHere } from "../../../lib/stay-here";
import { isStoreHost } from "../../../lib/store-host";

/** A store shown inside FastPay keeps opening here, where this buyer's cart and orders are. */
export default function StayHere() {
  useEffect(() => {
    // "/menu/CODE/BRANCH" → "/menu/CODE": every branch of this store, and no other store.
    const path = /^\/[^/]+\/[^/]+/.exec(window.location.pathname)?.[0];
    if (path && !isStoreHost(window.location.host)) stayHere(path);
  }, []);
  return null;
}
