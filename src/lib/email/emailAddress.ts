/**
 * The no-email placeholder's domain (release 18: NO_EMAIL_DOMAIN in
 * src/lib/auth/noEmail.ts), repeated here so this file stays a leaf;
 * noEmail.test.ts pins the two together.
 */
const NO_EMAIL_SUFFIX = "@no-email.invalid";

/**
 * isPlainEmail: one plain address, no display name or list. Pure (no
 * sender, no env), so client-side modules may import it (batch l11: the
 * admin protection panel reached sendEmail.ts through publicViewCap.ts).
 * Never the no-email placeholder, in any case: every sender runs this
 * check, so none ever addresses it.
 */
export function isPlainEmail(addr: unknown): addr is string {
  return (
    typeof addr === "string" &&
    addr.length <= 254 &&
    /^[^\s@,;<>"()[\]\\]+@[^\s@,;<>"()[\]\\]+\.[^\s@,;<>"()[\]\\]+$/.test(addr) &&
    !addr.toLowerCase().endsWith(NO_EMAIL_SUFFIX)
  );
}
