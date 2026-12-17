/**
 * invoiceLetterhead.ts — W-11 (owner v9 decision 4, 16 Dec 2026): the fee
 * statement as document blocks, for the PDF on the office's uploaded
 * letterhead. The same facts and sentences as the printed sheet
 * (InvoiceSheetBody in invoiceTools.tsx): change both together.
 */
import type { DocBlock } from "../docx/ooxml.ts";
import { FEE_STATEMENT_LABEL_AR, PAY_DIRECTLY_AR, statementReference } from "./invoiceMessage.ts";
import { formatSar, VAT_LEGACY_AR, VAT_LINE_AR, VAT_NOT_SUBJECT_AR, type InvoiceVatSnapshot } from "./invoiceVat.ts";

export interface StatementOnPaper {
  id: string;
  client: string;
  caseTitle: string;
  contractTitle?: string | null;
  desc: string;
  totalFee: number;
  paidAmount: number;
  status: string;
  date: string;
  vat?: InvoiceVatSnapshot | null;
  voidReason?: string | null;
  voidedDate?: string | null;
}

const halalas = (sar: number) => Math.round((Number(sar) || 0) * 100);

export function invoiceLetterheadBlocks(inv: StatementOnPaper): DocBlock[] {
  const total = halalas(inv.totalFee);
  const paid = halalas(inv.paidAmount);
  const v = inv.vat ?? null;
  const isVoid = inv.status === "void";

  const facts = [["المرجع", statementReference(inv.id)], ["التاريخ", inv.date], ["الموكّل", inv.client]];
  if (inv.caseTitle && inv.caseTitle !== "—") facts.push(["القضية", inv.caseTitle]);
  if (inv.contractTitle) facts.push(["العقد", inv.contractTitle]);
  if (v?.vatNumber) facts.push(["الرقم الضريبي للمُصدِر", v.vatNumber]);

  const amounts: string[][] = [];
  if (v) {
    amounts.push(["الأتعاب (قبل الضريبة)", formatSar(v.subtotalHalalas)]);
    amounts.push(v.rateBp > 0 ? [VAT_LINE_AR, formatSar(v.vatHalalas)] : ["ضريبة القيمة المضافة", VAT_NOT_SUBJECT_AR]);
  }
  amounts.push(["الإجمالي", formatSar(total)]);
  if (!isVoid && paid > 0) amounts.push(["المحصّل", formatSar(paid)]);
  if (!isVoid) amounts.push(["المتبقي", formatSar(Math.max(0, total - paid))]);

  const blocks: DocBlock[] = [
    { kind: "title", text: isVoid ? "بيان أتعاب — ملغى" : "بيان أتعاب" },
    { kind: "para", text: FEE_STATEMENT_LABEL_AR },
    { kind: "table", header: ["البيانات", "التفاصيل"], rows: facts },
    { kind: "heading", text: "البيان" },
    { kind: "para", text: inv.desc },
    { kind: "table", header: ["البند", "المبلغ"], rows: amounts },
  ];
  if (!v) blocks.push({ kind: "para", text: `${VAT_LEGACY_AR}.` });
  blocks.push({
    kind: "para",
    text: isVoid ? `أُلغي هذا البيان${inv.voidedDate ? ` في ${inv.voidedDate}` : ""} — السبب: ${inv.voidReason}` : PAY_DIRECTLY_AR,
  });
  return blocks;
}
