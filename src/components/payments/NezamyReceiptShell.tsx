import type { ReactNode } from "react";
import type { ReceiptShellModel } from "@/lib/payments/receiptShellView";
import { RECEIPT_SUPPORT_EMAIL } from "@/lib/payments/receiptShellView";
import { RECEIPT_SHELL_CSS } from "@/components/payments/receiptShellCss";

/**
 * <NezamyReceiptShell /> — the one A4 design of every platform invoice and
 * receipt (owner 2026-12-07 package, Section 2; the approved template
 * 03_قالب_الفواتير_والإيصالات_المعتمد_NezamyReceiptShell.html): masthead with
 * the logo, issuer (billing_company) and beneficiary cards, the validity
 * ribbon, the 7-column line table, totals with the amount in words, the QR
 * card, the legal notice and the footer.
 *
 * Synchronous and presentational: the model comes from receiptShellView.ts
 * (the existing views' decisions, written the template's way) and the QR as
 * a ready SVG string (the page draws it on the server). No next/* imports, so
 * the static preview renders this very component with renderToStaticMarkup.
 *
 * Colours and print rules live in receiptShellCss.ts, scoped to #nzr-receipt:
 * a light paper document in both site themes and on paper. No <header>,
 * <footer>, <nav>, <aside> or <button> inside: globals.css hides those in print.
 */
/** The template's own transparent gold mark (the site wordmark PNG has an opaque white box). */
export const RECEIPT_LOGO_SRC = "/brand/nezamy-receipt-mark.png";

/**
 * Latin runs inside Arabic text ("15% VAT", "+120", "NZ-2026-000006",
 * "Total Paid", "2026/12/07"), each isolated left-to-right as the template
 * does with <bdi>, so RTL never turns "+120" into "120+" or "15%" into "%15".
 */
const LATIN_RUN = /[+-]?[A-Za-z0-9][\w%.,:/@+-]*(?: [A-Za-z0-9][\w%.,:/@+-]*)*/g;
export function Bidi({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LATIN_RUN)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<bdi key={at} dir="ltr">{m[0]}</bdi>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function NezamyReceiptShell({ model, qrSvg, logoSrc = RECEIPT_LOGO_SRC }: { model: ReceiptShellModel; qrSvg: string | null; logoSrc?: string }) {
  const qr = model.qr && qrSvg ? model.qr : null;
  return <div id="nzr-receipt" dir="rtl" lang="ar">
    <style dangerouslySetInnerHTML={{ __html: RECEIPT_SHELL_CSS }} />
    <article className={`nzr-sheet nzr-tone-${model.tone}`} role="document" aria-label={`${model.title} ${model.meta[0]?.value ?? ""}`.trim()} data-document={model.kind}>
      <div className="nzr-top-ribbon" aria-hidden="true"><div className="nzr-ribbon-emerald" /><div className="nzr-ribbon-gold" /></div>

      <div className="nzr-body">
        {model.banner ? <p className="nzr-banner" role="note">{model.banner}</p> : null}

        <div className="nzr-masthead">
          <div className="nzr-brand">
            <div className="nzr-medallion">
              {/* eslint-disable-next-line @next/next/no-img-element -- a printed document: a plain img prints as-is, with no optimiser URL */}
              <img src={logoSrc} alt="شعار نظامي" width={42} height={40} />
            </div>
            <div>
              <p className="nzr-brand-name">نظامي</p>
              <p className="nzr-entity"><Bidi text={model.brandEntity} /></p>
              <p className="nzr-entity-sub">منصة نظامي القانونية الذكية · الإدارة المالية والفوترة الإلكترونية · <bdi dir="ltr" className="nzr-mono">nezamy.sa</bdi></p>
            </div>
          </div>

          <div className="nzr-docmeta">
            <div className="nzr-classification">
              <span className={`nzr-pill nzr-pill-${model.status.tone}`}><span className="nzr-pill-dot" aria-hidden="true" />{model.status.label}</span>
              <div>
                <h1 className="nzr-doc-title">{model.title}</h1>
                <p className="nzr-doc-title-en">{model.titleEn}</p>
              </div>
            </div>
            <dl className="nzr-meta">
              {model.meta.map(row => <MetaPair key={row.label} label={row.label} value={row.value} ltr={row.ltr} />)}
            </dl>
          </div>
        </div>

        <section className="nzr-parties" aria-label="بيانات الأطراف">
          <div className="nzr-party">
            <div className="nzr-party-head"><span>بيانات المنشأة المُصدِرة (المورّد)</span><span className="nzr-en-tag">ISSUER / SELLER</span></div>
            {model.issuer
              ? <dl className="nzr-party-body">{model.issuer.map(row => <KvRow key={row.label} label={row.label} value={row.value} ltr={row.ltr} />)}</dl>
              : <div className="nzr-party-body"><p className="nzr-party-notice">{model.issuerNotice}</p></div>}
          </div>
          <div className="nzr-party">
            <div className="nzr-party-head"><span>بيانات المستفيد (العميل)</span><span className="nzr-en-tag">BENEFICIARY / BUYER</span></div>
            <dl className="nzr-party-body">{model.beneficiary.map(row => <KvRow key={row.label} label={row.label} value={row.value} ltr={row.ltr} />)}</dl>
          </div>
        </section>

        <section className="nzr-strip" aria-label="ملخص الاستحقاق والسريان">
          {model.ribbon.map(cell => <div key={cell.label}><p className="nzr-kpi-label">{cell.label}</p><p className="nzr-kpi-val"><Bidi text={cell.value} /></p></div>)}
        </section>

        <section className="nzr-table-wrap" aria-label="جدول البنود">
          <table className="nzr-items">
            <thead>
              <tr>
                <th className="nzr-center" style={{ width: "6%" }}>#</th>
                <th style={{ width: model.showVat ? "34%" : "40%" }}>البيان وتفاصيل الخدمة</th>
                <th className="nzr-center" style={{ width: "12%" }}>المدة / الكمية</th>
                <th className="nzr-num" style={{ width: "12%" }}>السعر قبل الضريبة</th>
                <th className="nzr-num" style={{ width: "12%" }}>الخصم / المنحة</th>
                {model.showVat ? <th className="nzr-num" style={{ width: "11%" }}>الضريبة (<bdi dir="ltr">15%</bdi>)</th> : null}
                <th className="nzr-num" style={{ width: "13%" }}>الإجمالي (<bdi dir="ltr">SAR</bdi>)</th>
              </tr>
            </thead>
            <tbody>
              {model.lines.map(line => <tr key={line.index}>
                <td className="nzr-center nzr-mono">{line.index}</td>
                <td><p className="nzr-item-main"><Bidi text={line.main} /></p>{line.sub ? <p className="nzr-item-sub"><Bidi text={line.sub} /></p> : null}</td>
                <td className="nzr-center"><Bidi text={line.qty} /></td>
                <td className="nzr-num">{line.unit}</td>
                <td className={`nzr-num${line.discount.startsWith("-") ? " nzr-discount" : ""}`}>{line.discount}</td>
                {line.vat !== null ? <td className="nzr-num">{line.vat}</td> : null}
                <td className="nzr-num nzr-strong">{line.total}</td>
              </tr>)}
            </tbody>
          </table>
        </section>

        <section className={`nzr-settlement${qr ? "" : " nzr-settlement-solo"}`} aria-label="ملخص التسوية">
          <div className="nzr-totals">
            {model.totals.length ? <div className="nzr-totals-rows">
              {model.totals.map(row => <div key={row.label} className={`nzr-t-row${row.tone === "discount" ? " nzr-discount" : ""}`}><span><Bidi text={row.label} /></span><span className="nzr-t-val">{row.value}</span></div>)}
            </div> : null}
            <div className="nzr-grand"><span className="nzr-grand-label"><Bidi text={model.grand.label} /></span><span className="nzr-grand-val">{model.grand.value}</span></div>
            <p className="nzr-words"><strong>تفقيط المبلغ:</strong> {model.words}</p>
          </div>
          {qr ? <div className="nzr-qr-card">
            <div className="nzr-qr-frame" role="img" aria-label={qr.title} dangerouslySetInnerHTML={{ __html: qrSvg ?? "" }} />
            <p className="nzr-qr-title"><Bidi text={qr.title} /></p>
            <p className="nzr-qr-sub"><Bidi text={qr.sub} />{qr.caption ? <><br /><span className="nzr-mono"><Bidi text={qr.caption} /></span></> : null}</p>
          </div> : null}
        </section>

        {model.notes.length ? <ul className="nzr-notes">{model.notes.map(note => <li key={note}><Bidi text={note} /></li>)}</ul> : null}

        <section className="nzr-legal" aria-label="الإشعار النظامي">
          <p><strong>{model.notice.lead}</strong> <Bidi text={model.notice.text} /></p>
        </section>

        <div className="nzr-footer">
          <span className="nzr-footer-brand"><Bidi text={model.brandEntity} /></span>
          <bdi dir="ltr" className="nzr-mono">nezamy.sa · {RECEIPT_SUPPORT_EMAIL}</bdi>
          <span>مستند إلكتروني معتمد لا يحتاج إلى توقيع أو ختم يدوي · صفحة <bdi dir="ltr" className="nzr-mono">1 / 1</bdi></span>
        </div>
      </div>

      <div className="nzr-bottom-ribbon" aria-hidden="true"><div className="nzr-bottom-gold" /><div className="nzr-bottom-emerald" /></div>
    </article>
  </div>;
}

function MetaPair({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return <>
    <dt>{label}</dt>
    <dd>{ltr ? <bdi dir="ltr" className="nzr-mono">{value}</bdi> : <Bidi text={value} />}</dd>
  </>;
}

function KvRow({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return <div className="nzr-kv"><dt><Bidi text={label} /></dt><dd>{ltr ? <bdi dir="ltr" className="nzr-mono">{value}</bdi> : <Bidi text={value} />}</dd></div>;
}
