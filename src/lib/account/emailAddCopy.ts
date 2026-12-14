/**
 * emailAddCopy.ts — the words of «add an e-mail later» (release 18,
 * emailAdd.ts). A leaf with no imports, so the settings card (a client
 * component) can use it: emailAdd.ts itself reaches node:crypto through the
 * OTP helpers and must never enter a browser bundle.
 */

// From the brief / the plan (exact):
export const ADD_EMAIL_TITLE_AR = "أضف بريدك الإلكتروني";
export const ADD_EMAIL_BODY_AR = "تصلك عليه الإيصالات والتذكيرات، ويمكنك الدخول به أيضاً.";
export const EMAIL_TAKEN_AR = "هذا البريد مسجّل لحساب آخر.";
export const EMAIL_SEND_UNAVAILABLE_AR = "تعذّر إرسال الرمز الآن، حاول لاحقاً.";
export const EMAIL_ADD_MAIL_SUBJECT_AR = "رمز تأكيد بريدك في منصة نظامي";
export const EMAIL_ADD_MAIL_LINE_AR = "أدخل هذا الرمز في الإعدادات لإضافة بريدك الإلكتروني.";
export const EMAIL_ADD_MAIL_TAG = "account_email_add";
/** The existing line of the sign-up code routes. */
export const CODE_FORMAT_AR = "الرمز ستة أرقام";

// Implementer-written (not in the brief):
export const EMAIL_INVALID_AR = "اكتب بريداً إلكترونياً صحيحاً.";
export const ALREADY_HAS_EMAIL_AR = "لحسابك بريد إلكتروني بالفعل.";
export const EMAIL_ADD_RATE_LIMITED_AR = "طلبت رموزاً كثيرة، حاول لاحقاً.";
export const CODE_WRONG_AR = "الرمز غير صحيح.";
export const CODE_EXPIRED_AR = "انتهت صلاحية الرمز. اطلب رمزاً جديداً.";
export const EMAIL_ADD_FAILED_AR = "تعذّر إضافة البريد الآن، حاول لاحقاً.";
export const EMAIL_ADDED_AR = "أُضيف بريدك الإلكتروني، ويمكنك الدخول به من الآن:";
