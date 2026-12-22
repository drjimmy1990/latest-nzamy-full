const on = (now: Date, calendar: string) =>
  now.toLocaleDateString(`ar-SA-u-ca-${calendar}-nu-latn`, { timeZone: "Asia/Riyadh", year: "numeric", month: "long", day: "numeric" });

/**
 * Today, for a workflow's system text (runCore's `today`). Without it a study read a period that had ended a month
 * before as still open. No braces and one line: n8n puts it in an expression as it is.
 */
export function todayLine(now: Date): string {
  return `تاريخ اليوم بتوقيت الرياض: ${on(now, "gregory")}، الموافق ${on(now, "islamic-umalqura")}. ` +
    "استعمله وحده في حساب ما انقضى وما بقي من المدد والمهل، وفي معرفة ما بدأ نفاذه من الأنظمة وما لم يبدأ: المدة التي انتهت قبل اليوم منتهية، والنظام الذي لم يبدأ نفاذه لا يحكم واقعة سابقة على نفاذه. " +
    "لا تكتبه تاريخاً لمستند ولا لواقعة، ولا تُكمل به تاريخاً ناقصاً.";
}
