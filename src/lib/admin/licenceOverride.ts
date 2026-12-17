// Only called after the audited pending -> verified transition succeeded.
// Keep the founder and professional grants ordered, as in the regular approval route.
export interface ApprovalSteps {
  founder(): Promise<{ outcome: string }>;
  plans(): Promise<{ activated: string[]; review: string[] }>;
  pending(): Promise<boolean>;
  notify(): Promise<void>;
  refresh(): void;
}

export async function finishLicenceOverride(steps: ApprovalSteps) {
  const warnings: string[] = [];
  try {
    const seat = await steps.founder();
    if (seat.outcome !== "none" && seat.outcome !== "activated") warnings.push("عضوية المؤسس");
  } catch {
    warnings.push("عضوية المؤسس");
  }
  try {
    const plans = await steps.plans();
    // A failed read in the shared settlement code can look like an empty result.
    if (plans.review.length || (await steps.pending())) warnings.push("الباقات والمدفوعات");
  } catch {
    warnings.push("الباقات والمدفوعات");
  }
  try {
    steps.refresh();
  } catch {
    warnings.push("تحديث دليل المحامين");
  }
  try {
    await steps.notify();
  } catch {
    warnings.push("إشعار المحامي");
  }
  return warnings.length
    ? "تم اعتماد الرخصة وتسجيل السبب. يلزم مراجعة " + warnings.join("، ") + ". لا تكرّر الاعتماد."
    : "تم اعتماد الرخصة وتسجيل السبب ومراجعة الاستحقاقات المعلّقة.";
}
