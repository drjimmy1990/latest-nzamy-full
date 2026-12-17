"use client";

import ProviderRequestsList from "../requests/ProviderRequestsList";

/** «طلباتي» — what this provider ordered himself (owner v9, rule ح١٨). */
export default function ProviderMyOrdersPage() {
  return <ProviderRequestsList side="mine" />;
}
