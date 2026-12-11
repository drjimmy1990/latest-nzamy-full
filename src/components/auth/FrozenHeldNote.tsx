"use client";

/**
 * FrozenHeldNote — owner package v3 (11 Dec 2026), L-27 reversed
 * (20270107_40): a freeze keeps the account's e-mail, mobile and licence
 * reserved; only the permanent delete frees them. Under a sign-up refused on
 * an identifier (the owner's ٢٣٥ notice, /verify-phone, Google onboarding,
 * GoTrue's «already registered»), this says so and gives the next steps —
 * support restores or frees it, or another number / e-mail is used — so the
 * person is not left at a dead end.
 *
 * It asks nothing: the same words whoever holds the identifier, so a typed
 * number never tells a visitor whether ITS account is frozen
 * (src/lib/auth/accountFreeze.ts, FROZEN_HELD_*).
 */

import Link from "next/link";
import {
  FROZEN_HELD_ACCOUNT_AR,
  FROZEN_HELD_ACCOUNT_EN,
  FROZEN_HELD_PHONE_AR,
  FROZEN_HELD_PHONE_EN,
} from "@/lib/auth/accountFreeze";

export function FrozenHeldNote({
  kind,
  isAr,
  className = "",
}: {
  /** "phone": a refused mobile; "account": GoTrue's «already registered» (e-mail or mobile). */
  kind: "phone" | "account";
  isAr: boolean;
  className?: string;
}) {
  const text =
    kind === "phone" ? (isAr ? FROZEN_HELD_PHONE_AR : FROZEN_HELD_PHONE_EN) : isAr ? FROZEN_HELD_ACCOUNT_AR : FROZEN_HELD_ACCOUNT_EN;
  return (
    <p dir={isAr ? "rtl" : "ltr"} className={`text-xs leading-6 text-slate-600 dark:text-slate-300 ${className}`}>
      {text}
      {/* "phone" sits under PhoneTakenNotice, whose own «تواصل معنا» signs a
          held account out first (/contact would send it back to /verify-phone).
          "account" is a guest's form: a plain link opens. */}
      {kind === "account" && (
        <>
          {" "}
          <Link href="/contact" className="font-semibold text-royal underline-offset-2 hover:underline dark:text-gold">
            {isAr ? "تواصل معنا" : "Contact us"}
          </Link>
        </>
      )}
    </p>
  );
}
