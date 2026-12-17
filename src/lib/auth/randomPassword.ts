/**
 * randomPassword.ts — a password nobody knows (release 30, review M-1): when the
 * super admin resets a team member's lost authenticator, the member's password is
 * replaced with this, so a password someone else may hold opens nothing. It is
 * never returned, shown, stored or logged; the member sets his own from the
 * recovery e-mail.
 *
 * 30 random bytes (240 bits) in base64url, then one character of each kind, so a
 * sign-in service that asks for upper and lower case, a digit and a symbol accepts
 * it. 44 characters: well under bcrypt's 72 bytes.
 *
 * Pure: no imports, so `node --test` loads it.
 */
export function newRandomPassword(): string {
  const bytes = new Uint8Array(30);
  globalThis.crypto.getRandomValues(bytes);
  return `${Buffer.from(bytes).toString("base64url")}Aa9!`;
}
