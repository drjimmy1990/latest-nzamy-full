/**
 * n8n/ai/legalDrafterStages.mjs — «NZAMY · AI · legal-drafter-stages»: «الصائغ المرحلي»
 * (owner 10 and 20 Dec 2026), the drafter one stage a run. The app's src/lib/ai/sayeghStaged.ts
 * sends it one stage, what the lawyer approved before it (`input`) and the earlier stages' own
 * work (`prior`); the answer of that stage goes back and the run ends.
 *
 * The graph, the model calls and the checks of an answer are legalDrafterV2.mjs's, in parts;
 * here are only the stages' own instructions. The integrated workflow is not changed by this file.
 */
import {
  ABSORB_PARTS, drafterWorkflow, fill, L14_CORE, list, NEXT_PARTS, shape, STAGE_CALL, STAGE_SCHEMAS, TEMP_PROMPTS, text,
} from "./legalDrafterV2.mjs";

export const STAGES_PATH = "nzamy-ai/legal-drafter-stages";
export const STAGES_NAME = "NZAMY · AI · legal-drafter-stages";
export const STAGES_WEBHOOK_ID = "c1a6b0de-3f52-4e0b-8a77-91d4e6c2b5f8";

const integer = { type: "integer" };
const CASE_KEYS = STAGE_SCHEMAS.intake.properties.case.required;

/** The built-in texts; the owner's (body.prompts.<stage>) replace the integrated run's five as they do there. */
const TEXTS = {
  ...TEMP_PROMPTS,
  sources: [
    "أنت باحث قانوني سعودي. أمامك المسائل والدفوع التي اعتمدها المحامي، والنصوص التي وُجدت لها في المكتبة. مهمتك أن تبيّن له ما يخدمه كل نص قبل أن تُكتب المذكرة، دون كتابتها.",
    "uses: لكل نص في <sources> يخدم دفعاً معتمداً: sid معرّفه، وdefenses أرقام الدفوع التي يخدمها، وwhy جملة تبيّن وجه خدمته من عبارته نفسها. وما لا يخدم أي دفع فلا تذكره.",
    "missing: ما يحتاجه دفع معتمد ولم يرد نصه في <sources> (نظام أو لائحة أو مادة استندت إليها المحكمة أو يقوم عليها الدفع)، وdefense رقم الدفع. لا تنقل نصه من ذاكرتك ولا تجزم بمضمونه.",
  ].join("\n"),
};
const SCHEMAS = {
  ...STAGE_SCHEMAS,
  intake: shape({ ...STAGE_SCHEMAS.intake.properties, case_facts: text, pages: shape(Object.fromEntries(CASE_KEYS.map((k) => [k, integer]))) }),
  issues: shape({
    facts_summary: text, issues: list(shape({ title: text, detail: text })), defenses: list(shape({ title: text, basis: text, issue: integer })),
    requests: list(text), missing: list(text), cited: STAGE_SCHEMAS.write.properties.cited,
  }),
  sources: shape({ uses: list(shape({ sid: text, defenses: list(integer), why: text })), missing: list(shape({ what: text, defense: integer })) }),
};
const CALL = { ...STAGE_CALL, issues: { max_tokens: 32000, effort: "medium" }, sources: { max_tokens: 24000, effort: "medium" } };

const PLAN = String.raw`const pr = b.prior && typeof b.prior === 'object' ? b.prior : {};
const stage = i.stage;
if (!CALL[stage]) return fin('schema_invalid', 'unknown stage');
// The memo the earlier stages left is the one this stage reads; a result it writes itself takes its place (Absorb).
const st = $json.state || { stages: [stage], idx: 0, out: { write: pr.memo }, notes: {}, skipped: [], models: [], source: {}, policy: 'fail' };
const done = null;`;

const ASSEMBLE = String.raw`if (st.last) {
  const m = stage === 'issues' || stage === 'write' || stage === 'refine' ? st.out[stage] : {};
  const output = { ...m };
  if (st.notes[stage]) output.lawyer_notes = { [stage]: st.notes[stage] };
  if (stage === 'najiz') output.najiz = st.out.najiz;
  const used = () => st.models.join(',');`;

const BRIEF = String.raw`const brief = i.read_brief && i.read_brief.brief ? '<case_brief>\n' + esc(i.read_brief.brief) + '\n</case_brief>\nما في <case_brief> خلاصة ملف القضية: خذ منها الوقائع والبيانات كما هي، وما كتبه المحامي أعلاه أو اعتمده مقدَّم عليها.' : '';
if (i.case_number) frame.push(q('رقم القضية', i.case_number));`;

const STAGE_TEXTS = String.raw`let content = '';
const step = stage === 'intake' ? 'reading' : stage === 'issues' || stage === 'sources' || stage === 'write' ? 'drafting' : 'reviewing';
const progress = { intake: 'قراءة المرفقات', issues: 'تحليل المسائل والدفوع', sources: 'جمع النصوص', write: 'كتابة المسودة', extraction: 'الاستخراج', adversary: 'الفحص العدائي', refine: 'التنقيح', najiz: 'تهيئة ناجز' }[stage];
const model = modelOf(stage);
const asJson = (v) => esc(JSON.stringify(v));
const memo = pr.memo ? memoXml(pr.memo) : '';
const extracted = pr.extraction ? 'تقرير الاستخراج (verified: إن كانت العبارة وردت حرفياً في المصدر):\n' + asJson(pr.extraction) : '';
if (stage === 'intake') {
  st.source.intake = own('intake') ? 'body' : 'temp';
  content = [own('intake') || TEMP.intake,
    'case_facts: وقائع الدعوى وحدها، مرتبة زمنياً، كل واقعة في سطر يبدأ بتاريخها إن ذُكر، في حدود 9000 حرف: يعتمدها المحامي أو يعدّلها قبل التحليل، فلا تضع فيها رأياً ولا دفعاً ولا سبباً من أسباب الحكم ولا طلباً.',
    'pages: رقم الصفحة التي ورد فيها كل بيان من case، وصفر لما لم يرد.',
    ...frame, facts, DATA_RULE,
    'الشكل: {"brief":"","facts":[""],"case_facts":"","case":{"plaintiff_name":"","defendant_name":"","court":"","case_number":"","judgment_number":"","judgment_date":"","ruling":"","reasons":""},"pages":{"plaintiff_name":0,"defendant_name":0,"court":0,"case_number":0,"judgment_number":0,"judgment_date":0,"ruling":0,"reasons":0}}'].filter(Boolean).join('\n');
} else if (stage === 'issues' || stage === 'write') {
  const ownDraft = stage === 'write' ? own('draft') : '';
  st.source[stage] = ownDraft ? 'body' : 'built-in';
  content = [...(ownDraft ? [ownDraft, ...frame, brief, ...task.slice(1)] : [...frame, brief, ...task]), ...rules, sourcesXml(b.sources)].filter(Boolean).join('\n');
} else if (stage === 'sources') {
  content = base('sources', [
    'المسائل المعتمدة:\n' + list(i.issues, 'detail'), 'الدفوع المعتمدة:\n' + list(i.defenses, 'basis'),
    'الشكل: {"uses":[{"sid":"S1","defenses":[1],"why":""}],"missing":[{"what":"","defense":1}]}']);
} else if (stage === 'extraction') {
  content = base('extraction', [memo, 'الشكل: {"items":[{"sid":"S1","law":"","article":0,"verbatim":"","supports":""}],"gaps":[""],"conflicts":[""]}']);
} else if (stage === 'adversary') {
  content = base('adversary', [memo, extracted, 'الشكل: {"verdict":"","findings":[{"severity":"high","where":"","issue":"","suggestion":""}]}']);
} else if (stage === 'refine') {
  const accepted = Array.isArray(pr.accepted) ? pr.accepted : [];
  const rejected = Array.isArray(pr.rejected) ? pr.rejected : [];
  content = base('refine', [memo, extracted,
    accepted.length ? 'ملاحظات الفاحص التي قبلها المحامي: عالجها كلها، واتبع ما كتبه المحامي في lawyer_note إن وُجد:\n' + asJson(accepted) : 'لم يقبل المحامي ملاحظة من ملاحظات الفاحص: اقتصر على ضبط الصياغة والاقتباسات.',
    rejected.length ? 'ملاحظات رفضها المحامي مع سبب رفضه: لا تعدّل المذكرة من أجلها:\n' + asJson(rejected) : '',
    reqs ? 'الطلبات المعتمدة أعلاه من المحامي: لا تحذف طلباً منها ولا تضف إليها.' : '',
    'الشكل: {"title":"","sections":[{"heading":"","body":""}],"requests":[""],"cited":[{"law":"","article":0,"as_written":""}],"changes":[{"where":"","what":""}]}']);
} else {
  content = base('najiz', ['الحد الأقصى ' + NAJIZ_MAX + ' حرفاً.', '<memo_text>\n' + esc(flat(pr.memo || {})) + '\n</memo_text>', 'الشكل: {"text":""}']);
}
if (stage !== 'intake' && (b.sources || []).some((s) => s && s.kind === 'own')) content += '\nالمصدر الذي نوعه own نص أضافه المحامي بنفسه وليس من المكتبة: استند إليه بمعرّفه كغيره.';
if (i.feedback) {
  content += '\nهذه إعادة للمرحلة بطلب المحامي. تعقيبه: «' + esc(i.feedback) + '». التزم به ما لم يخالف ملف القضية أو المصادر أو القواعد أعلاه.'
    + (pr.previous ? '\nوهذا ما كتبته المرحلة في المرة السابقة؛ أبقِ منه ما لم يطلب تغييره:\n<previous>\n' + asJson(pr.previous) + '\n</previous>' : '');
}`;

const FORMAT = "  const format = { format: { type: 'json_schema', schema: SCHEMAS[stage] } };";

const { open, model, data, base, finish, send, sendEnd } = NEXT_PARTS;
const NEXT_STAGE = [open, PLAN, model, ASSEMBLE, finish, data, BRIEF, base, STAGE_TEXTS, send, FORMAT, sendEnd].join("\n");

/** What the two stages of its own store, before the shared ones. */
const OWN_ANSWERS = String.raw`if (stage === 'write' && !memoOk(o)) return fail('schema_invalid', 'the draft is not a memo (title, sections, requests)');
if (stage === 'issues') {
  if (!Array.isArray(o.issues) || !Array.isArray(o.defenses)) return fail('schema_invalid', 'no issues or defences');
  st.out.issues = o;
} else if (stage === 'sources') {
  const sent = new Set((Array.isArray(b.sources) ? b.sources : []).map((s) => s.sid));
  st.notes.sources = { uses: (Array.isArray(o.uses) ? o.uses : []).filter((u) => u && sent.has(u.sid)), missing: Array.isArray(o.missing) ? o.missing : [] };
} else`;
const INTAKE_ANSWER = String.raw`if (stage === 'intake') {
  const pages = o.pages && typeof o.pages === 'object' ? o.pages : {};
  const kept = st.out.intake.case;
  st.notes.intake = { ...st.notes.intake, case: kept, case_facts: str(o.case_facts, 12000), pages: Object.fromEntries(Object.keys(kept).map((k) => [k, pages[k]]).filter(([, p]) => Number.isInteger(p) && p > 0)) };
}`;
const ABSORB = [ABSORB_PARTS.open, OWN_ANSWERS, ABSORB_PARTS.stages, INTAKE_ANSWER, ABSORB_PARTS.close].join("\n");

const filled = (code) => fill(code, { temp: TEXTS, schemas: SCHEMAS, call: CALL });

/** The importable n8n workflow (inactive; re-select the credentials after an import elsewhere). */
export const toLegalDrafterStagesWorkflow = () =>
  drafterWorkflow({ name: STAGES_NAME, path: STAGES_PATH, webhookId: STAGES_WEBHOOK_ID, nextStage: `${L14_CORE}\n${filled(NEXT_STAGE)}`, absorb: filled(ABSORB) });
