/**
 * quizBackLink.ts — the question bank's way back (profile review G-12, our
 * 12-11 note R2-2).
 *
 * G-12 sent it to the library instead of the «قريباً» academy. But /laws is a
 * lock screen for an account the library is closed to (an individual, a
 * company — the admin's per-type switch, owner v3 item 4), so that account
 * goes back to its own dashboard (/dashboard sends each account to its home).
 * A visitor keeps the library: he gets its free preview.
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */

export interface QuizBackLink {
  href: string;
  label: string;
}

const LIBRARY: QuizBackLink = { href: "/laws", label: "المكتبة القانونية" };
const DASHBOARD: QuizBackLink = { href: "/dashboard", label: "لوحة التحكم" };

export function quizBackLink(viewer: { signedIn: boolean; libraryLocked: boolean }): QuizBackLink {
  return viewer.signedIn && viewer.libraryLocked ? DASHBOARD : LIBRARY;
}
