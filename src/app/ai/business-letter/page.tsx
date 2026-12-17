import BusinessLetterTool from "./_components/BusinessLetterTool";

/**
 * /ai/business-letter — «خطاب رسمي» for companies and small establishments
 * (owner v9, 16 Dec 2026, rule ح١٢): an administrative or commercial letter, no
 * court paper and no lawyer's tool. The registry (tools.ts) decides who may run
 * it and it ships off; the screen reads the same answer (ToolUsableGate).
 */
export const metadata = { title: "خطاب رسمي | نظامي", robots: { index: false, follow: false } };

export default function BusinessLetterPage() {
  return <BusinessLetterTool />;
}
