import { test } from "node:test";
import assert from "node:assert/strict";

import {
  formatHijriKey,
  hijriDateSortKey,
  isoFromHijriKey,
  latestLegislativeEvent,
  stripOfficialRefsFromSummary,
  summaryForViewer,
  summaryLeaksOfficialRefs,
} from "./legislativeEvent.ts";

test("hijriDateSortKey reads the shapes 20261025_40 documents, like the SQL parser", () => {
  const cases: Array<[string, number | null]> = [
    ["1440/10/29", 14401029],
    ["1426-08-02", 14260802],
    ["1443/5/26", 14430526],
    ["1446/11/7", 14461107],
    ["1444/06/25ه", 14440625],
    ["1447/07/30هـ", 14470730],
    ["1446/02", 14460200],
    ["1444", 14440000],
    ["1446 ه", 14460000],
    ["17/3/1447هـ", 14470317],
    ["1443/10/16 ه  الموافق : 17/05/2022 م", 14431016],
    ["1437/07/04:11/04/2016", 14370704],
    ["١٤٤٨/٠١/٠٨هـ", 14480108],
    ["2019/12/01م", null],
    ["1446/13/01", null],
    ["1446/01/31", null],
    ["", null],
  ];
  for (const [input, want] of cases) assert.equal(hijriDateSortKey(input), want, input);
});

test("formatHijriKey / isoFromHijriKey", () => {
  assert.equal(formatHijriKey(14480108), "1448/01/08هـ");
  assert.equal(formatHijriKey(14460200), "1446/02هـ");
  assert.equal(formatHijriKey(14460000), "1446هـ");
  assert.equal(formatHijriKey(null), "");
  assert.match(isoFromHijriKey(14480108) ?? "", /^2026-0[6-7]-\d\d$/);
  assert.equal(isoFromHijriKey(14460200), null, "a month-only date has no day: no ISO, never a guess");
});

test("٣١٧/٣١٨: one date = the later of latest_update and the issue date", () => {
  // Note ٠١: نظام تملك غير السعوديين للعقار — the merged regulation (1448/01/08) is the latest event.
  const merged = latestLegislativeEvent({ latest_update: { date_hijri: "1448/01/08", instrument: "قرار مجلس الوزراء رقم (43)" }, issue_date_hijri: "1447/01/30هـ" });
  assert.deepEqual({ ...merged, iso: undefined }, { key: 14480108, dateHijri: "1448/01/08هـ", iso: undefined, kind: "update" });
  const issueOnly = latestLegislativeEvent({ latest_update: null, issue_date_hijri: "1421/9/20هـ" });
  assert.equal(issueOnly?.dateHijri, "1421/09/20هـ");
  assert.equal(issueOnly?.kind, "issue");
  // An "update" dated before the issue does not win.
  assert.equal(latestLegislativeEvent({ latest_update: { date_hijri: "1400/01/01" }, issue_date_hijri: "1420/01/01" })?.kind, "issue");
  assert.equal(latestLegislativeEvent({ latest_update: { date_hijri: "غير متوفر" }, issue_date_hijri: "" }), null);
  assert.equal(latestLegislativeEvent({ latest_update: "1448/01/08" }), null, "latest_update is jsonb {date_hijri}");
});

test("٣١٩: decree numbers and dates are stripped from a guest's موجز", () => {
  const cases: Array<[string, string]> = [
    [
      "صدر نظام الضمان الاجتماعي بالمرسوم الملكي رقم (م/45) وتاريخ 1435/7/7هـ، ويهدف إلى حماية الأسرة.",
      "صدر نظام الضمان الاجتماعي بالمرسوم الملكي، ويهدف إلى حماية الأسرة.",
    ],
    ["صدر بالمرسوم الملكي رقم (م/‏14) وتاريخ ١٤٤٢/٩/٢٢هـ.", "صدر بالمرسوم الملكي."],
    // l26 fix round 2: the «في» goes with its date (it used to stay: «صدر في بقرار …», «نُشر في ويسري …»).
    ["صدر في 22 رمضان 1442هـ بقرار مجلس الوزراء رقم (43).", "صدر بقرار مجلس الوزراء."],
    ["نُشر في 2019/12/01م ويسري بعد ٣٠ يوماً من نشره.", "نُشر ويسري بعد ٣٠ يوماً من نشره."],
    ["يتكون من ١٥ مادة، وعُدّل بالمرسوم م/١٤ عام 1446هـ.", "يتكون من ١٥ مادة، وعُدّل بالمرسوم."],
    ["- أداة الإصدار: مرسوم ملكي رقم م/14\n- يتناول المادة 12 والمادة ١٣", "- أداة الإصدار: مرسوم ملكي\n- يتناول المادة 12 والمادة ١٣"],
    ["صدر بتاريخ 1442.9.22", "صدر"],
  ];
  for (const [input, want] of cases) {
    const got = stripOfficialRefsFromSummary(input);
    assert.equal(got, want, input);
    assert.equal(summaryLeaksOfficialRefs(got), false, got);
  }
});

test("٣١٩: a line that cannot be cleaned is dropped, never leaked; ordinary numbers stay", () => {
  const out = stripOfficialRefsFromSummary("سطر سليم فيه ٣٠ يوماً\n- م / ١٤ م / ١٤ ١٤٤٢/٩/٢٢\nسطر آخر");
  assert.equal(summaryLeaksOfficialRefs(out), false);
  assert.match(out, /سطر سليم فيه ٣٠ يوماً/);
  assert.match(out, /سطر آخر/);
});

test("l26 2.7ب-1: a guest loses the whole «بموجب … وتاريخ …» clause, never a truncated one (٣١٩ still holds)", () => {
  const cases: Array<[string, string]> = [
    // The library's case: the number went, «… القرار الوزاري وتاريخ المتضمن …» stayed.
    ["صدرت بموجب القرار الوزاري رقم (1234) وتاريخ 1446/03/12هـ المتضمن اعتماد آلية التصحيح.", "صدرت."],
    ["صدرت الآلية بموجب القرار الوزاري رقم (1234) وتاريخ 1446/03/12هـ، وتهدف إلى تصحيح السجلات.", "صدرت الآلية، وتهدف إلى تصحيح السجلات."],
    ["صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ ويهدف إلى حماية الأسرة.", "صدر النظام ويهدف إلى حماية الأسرة."],
    // A lone notice card (2.10-2): the instrument's own description after a comma goes with it.
    [
      "✨ أُضيفت هذه المادة بموجب المرسوم الملكي رقم (م/56) وتاريخ 4/9/1427هـ، المصادِق على قرار مجلس الوزراء رقم (221) وتاريخ 2/9/1427هـ.",
      "✨ أُضيفت هذه المادة.",
    ],
    ["عُدّلت الفقرة (5) بموجب المرسوم الملكي رقم (م/113) وتاريخ 1443/11/09هـ.", "عُدّلت الفقرة (5)."],
    ["- وبموجب الأمر السامي رقم 5595 وتاريخ ١٤٤٠/٢/٣هـ، يعمل بالآلية", "- يعمل بالآلية"],
    // No «بموجب»: the date leaves with its «وتاريخ», the instrument's name stays.
    ["صدر قرار مجلس الوزراء رقم (88) وتاريخ 1446/05/10هـ المتضمن تعديل الفقرة (2).", "صدر قرار مجلس الوزراء المتضمن تعديل الفقرة (2)."],
    // …and the words on either side never run together.
    ["أمر ملكي رقم أ/12 وتاريخ 1440/1/1هـ بشأن تنظيم الهيئة", "أمر ملكي بشأن تنظيم الهيئة"],
  ];
  for (const [input, want] of cases) {
    const got = stripOfficialRefsFromSummary(input);
    assert.equal(got, want, input);
    assert.equal(summaryLeaksOfficialRefs(got), false, got);
    assert.doesNotMatch(got, /تاريخ/, `no dangling «وتاريخ»: ${got}`);
  }
  // «بموجب» with no number or date is ordinary prose and stays; so does a «تاريخ» that is a noun.
  assert.equal(stripOfficialRefsFromSummary("يعمل بموجب أحكام هذا النظام، ويحدد مكان وتاريخ الاجتماع."), "يعمل بموجب أحكام هذا النظام، ويحدد مكان وتاريخ الاجتماع.");
  // A subscriber reads the clause whole.
  const s = "صدرت بموجب القرار الوزاري رقم (1234) وتاريخ 1446/03/12هـ المتضمن اعتماد آلية التصحيح.";
  assert.equal(summaryForViewer(s, true), s);
});

test("l26 2.7ب-1 fix round 1: only the «بموجب …» instrument chain goes — the rest of the sentence stays", () => {
  const cases: Array<[string, string]> = [
    // Review probes: the cut used to run to the clause's LAST number / date / «تاريخ».
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ ويعمل به بعد تسعين يوماً من تاريخ نشره في الجريدة الرسمية.",
      "صدر النظام ويعمل به بعد تسعين يوماً من تاريخ نشره في الجريدة الرسمية.",
    ],
    ["يعمل بهذا النظام بموجب المرسوم الملكي رقم (م/5) بعد تسعين يوماً من تاريخ نشره.", "يعمل بهذا النظام بعد تسعين يوماً من تاريخ نشره."],
    // A prior law's issue year is a date (٣١٩: none reaches a guest) — it goes
    // with its «الصادر», and the substance («ويحل محل نظام العمل») stays.
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ ويحل محل نظام العمل الصادر عام 1389هـ.",
      "صدر النظام ويحل محل نظام العمل.",
    ],
    // An amendment card's description (2.10-2).
    [
      "عُدّلت هذه المادة بموجب المرسوم الملكي رقم (م/7) وتاريخ 1441/02/03هـ ويعمل بالتعديل من تاريخ نشره.",
      "عُدّلت هذه المادة ويعمل بالتعديل من تاريخ نشره.",
    ],
    // Two instruments in one chain («… وقرار مجلس الوزراء رقم …»), then the sentence goes on.
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ وقرار مجلس الوزراء رقم (12) وتاريخ 1439/12/20هـ ويسري على جميع الجهات.",
      "صدر النظام ويسري على جميع الجهات.",
    ],
    // The instrument's own description ends at the next «و + verb».
    [
      "صدرت بموجب القرار الوزاري رقم (1234) وتاريخ 1446/03/12هـ المتضمن اعتماد آلية التصحيح ويعمل بها من تاريخ نشرها.",
      "صدرت ويعمل بها من تاريخ نشرها.",
    ],
    // «الصادر(ة) بموجب …»: the participle that introduced the chain goes with it.
    ["نظام العمل الصادر بموجب المرسوم الملكي رقم (م/51) وتاريخ 1426/08/23هـ يسري على العقود.", "نظام العمل يسري على العقود."],
    ["اللائحة التنفيذية الصادرة بموجب القرار الوزاري رقم (12) وتاريخ 1440/01/01هـ تنظم الإجراءات.", "اللائحة التنفيذية تنظم الإجراءات."],
  ];
  for (const [input, want] of cases) {
    const got = stripOfficialRefsFromSummary(input);
    assert.equal(got, want, input);
    assert.equal(summaryLeaksOfficialRefs(got), false, got);
  }
});

test("l26 2.7ب-1 fix round 2: a joined instrument needs a head word and a number; a bare «وتاريخ» after a number goes", () => {
  const cases: Array<[string, string]> = [
    // A past-tense clause after the chain is the sentence's, not an instrument: it stays, minus its own number / date (٣١٩).
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ وعُدّل بالمرسوم الملكي رقم (م/14) وتاريخ 1442/9/22هـ.",
      "صدر النظام وعُدّل بالمرسوم الملكي.",
    ],
    [
      "صدر نظام العمل بموجب المرسوم الملكي رقم (م/51) وتاريخ 1426/8/23هـ وألغى نظام العمل الصادر بالمرسوم الملكي رقم (م/21) وتاريخ 1389/9/6هـ.",
      "صدر نظام العمل وألغى نظام العمل الصادر بالمرسوم الملكي.",
    ],
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ وحلّ محل النظام الصادر بالمرسوم رقم (م/21).",
      "صدر النظام وحلّ محل النظام الصادر بالمرسوم.",
    ],
    // A date alone never joins the chain; its «بتاريخ» / «في» goes with it.
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ ونُشر في الجريدة الرسمية بتاريخ 1440/01/05هـ.",
      "صدر النظام ونُشر في الجريدة الرسمية.",
    ],
    [
      "صدر النظام بموجب المرسوم الملكي رقم (م/5) وتاريخ 1440/01/01هـ ودخل حيز النفاذ في 1440/03/01هـ.",
      "صدر النظام ودخل حيز النفاذ.",
    ],
    // Brackets or not, the clause after the chain stays.
    [
      "أُضيفت هذه المادة بموجب المرسوم الملكي رقم (م/56) وتاريخ 4/9/1427هـ وأُلغيت الفقرة ب بالمرسوم الملكي رقم (م/9) وتاريخ 1441/01/01هـ.",
      "أُضيفت هذه المادة وأُلغيت الفقرة ب بالمرسوم الملكي.",
    ],
    // A bare «وتاريخ» (no readable date) right after a removed number goes too — the original 2.7ب-1 shape.
    ["صدرت بموجب القرار الوزاري رقم (1234) وتاريخ المتضمن اعتماد آلية التصحيح.", "صدرت."],
    ["صدر قرار مجلس الوزراء رقم (88) وتاريخ المتضمن تعديل الفقرة (2).", "صدر قرار مجلس الوزراء المتضمن تعديل الفقرة (2)."],
    // The description stops before «و» + a verb written with tashkeel too.
    [
      "صدرت بموجب القرار الوزاري رقم (1234) وتاريخ 1446/03/12هـ المتضمن اعتماد آلية التصحيح ويُعمل بها من تاريخ نشرها.",
      "صدرت ويُعمل بها من تاريخ نشرها.",
    ],
    // «والصادر» goes with the chain / the date it introduced.
    ["نظام العمل والصادر بموجب المرسوم الملكي رقم (م/51) وتاريخ 1426/08/23هـ يسري على العقود.", "نظام العمل يسري على العقود."],
    ["يحل النظام محل نظام العمل والصادر عام 1389هـ.", "يحل النظام محل نظام العمل."],
    // A date after a preposition leaves with it («… من.» never stays).
    ["يعمل بموجب هذا النظام من 1440/01/01هـ.", "يعمل بموجب هذا النظام."],
  ];
  for (const [input, want] of cases) {
    const got = stripOfficialRefsFromSummary(input);
    assert.equal(got, want, input);
    assert.equal(summaryLeaksOfficialRefs(got), false, got);
  }
});

test("summaryForViewer: whole for a subscriber, stripped for anyone else", () => {
  const s = "صدر بالمرسوم الملكي رقم (م/14) وتاريخ 1442/9/22هـ.";
  assert.equal(summaryForViewer(s, true), s);
  assert.equal(summaryForViewer(s, false), "صدر بالمرسوم الملكي.");
  assert.equal(summaryForViewer(null, false), "");
});

// l26 final review (I5): a Hijri year/month («1446/3هـ», «٣/١٤٤٦هـ») is a
// decree date too (٣١٩). It goes when «هـ» follows it or a date word
// («وتاريخ», «بتاريخ», «تاريخ», «في») comes before it. A bare «1/1354» is
// left alone by the date step: it is a real decree NUMBER's shape.
test("٣١٩ (l26): a Hijri year/month after a date word or before «هـ» never reaches a guest", () => {
  const amended = "عُدّلت هذه المادة بموجب المرسوم الملكي رقم (م/14) وتاريخ 1446/3هـ.";
  const cases: Array<[string, string]> = [
    // the review's probe: the chain went, its date stayed
    [amended, "عُدّلت هذه المادة."],
    ["صدر في 1446/3هـ", "صدر"],
    ["صدر في ١٤٤٦/٣هـ", "صدر"],
    ["عُدّل النظام ١٤٤٦/٣هـ ويسري فوراً.", "عُدّل النظام ويسري فوراً."],
    // the month first
    ["وعُدّل بتاريخ 3/1446هـ.", "وعُدّل."],
    ["صدر النظام في ٣/١٤٤٦ه ويعمل به.", "صدر النظام ويعمل به."],
    // a date word and no «هـ»
    ["صدر النظام بتاريخ 1446/3 ثم عُدّل.", "صدر النظام ثم عُدّل."],
    ["عُدّل في 1446/03 ويسري فوراً.", "عُدّل ويسري فوراً."],
    // the full dates are unchanged («21/12/1436» is never cut to «21/»)
    ["صدر النظام في 1440/03/01هـ ويعمل به", "صدر النظام ويعمل به"],
    ["صدر بتاريخ 21/12/1436ه ويعمل به.", "صدر ويعمل به."],
  ];
  for (const [input, want] of cases) {
    const got = stripOfficialRefsFromSummary(input);
    assert.equal(got, want, input);
    assert.equal(summaryLeaksOfficialRefs(got), false, got);
    for (const d of ["1446", "١٤٤٦", "م/14"]) assert.equal(got.includes(d), false, `${input}: ${d}`);
  }
  // the check that drops a line still holding one
  for (const leak of ["وتاريخ 1446/3", "في ١٤٤٦/٣ ويسري", "1446/3هـ", "٣/١٤٤٦ه", "بتاريخ 3/1446"]) {
    assert.equal(summaryLeaksOfficialRefs(leak), true, leak);
  }
  // a subscriber gets the raw text
  assert.equal(summaryForViewer(amended, true), amended);
});

test("٣١٩ (l26): a bare year/month shape is not a date — «رقم 1/1354» is a decree number, pinned as today", () => {
  // no date word before it and no «هـ» after it: the date step leaves it alone
  for (const s of ["ورد البند 1/1354 في الجدول.", "الجدول 1446/3 من الملحق.", "انظر الفقرة 12/1440 أدناه."]) {
    assert.equal(stripOfficialRefsFromSummary(s), s, s);
    assert.equal(summaryLeaksOfficialRefs(s), false, s);
  }
  // after «رقم» the NUMBER step removes it, as before l26's final review
  assert.equal(stripOfficialRefsFromSummary("المرسوم الملكي رقم 1/1354"), "المرسوم الملكي");
  assert.equal(stripOfficialRefsFromSummary("المرسوم الملكي رقم 1/1354 وتاريخ 21/12/1436ه"), "المرسوم الملكي");
});
