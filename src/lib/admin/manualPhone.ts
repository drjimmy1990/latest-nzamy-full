export function readManualPhone(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const { phone, reason, ownershipChecked } = body as Record<string, unknown>;
  if (ownershipChecked !== true || typeof phone !== "string" || !/^(\+966|966|0)5[0-9]{8}$/.test(phone)
    || typeof reason !== "string" || reason.trim().length < 10 || reason.length > 300) return null;
  return { phone, reason: reason.trim() };
}
