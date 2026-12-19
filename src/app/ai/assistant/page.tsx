"use client";

import { Suspense, useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Robot, PaperPlaneTilt, Microphone, Stop, Copy, Check,
  ArrowsClockwise, BookOpen, Gavel, FileText, DownloadSimple, Sparkle, ArrowLeft, X, CaretDown,
  ChatsCircle, ClockCounterClockwise, Trash, MicrophoneSlash,
  Lightbulb, ShieldCheck, Warning, CaretLeft, ChatCircleDots,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { asCitations, CitedText, SourceList, stripCitationMarkers, type Citation } from "@/components/ai/CitedAnswer";
import { ASSISTANT_CONVERSATION_PRICE, ASSISTANT_MESSAGES_PER_CONVERSATION, type AssistantContext } from "@/lib/ai/tools";
import { messagesNounAr } from "@/lib/ai/toolPointsDisplay";
import { askAssistant, listAssistantCases, type AssistantCaseOption } from "./_assistant-client";
import { createRunAsker, IDLE_RUN, type AiRunState } from "@/lib/ai/aiRunClient";
import { assistantPrefill, consumeAssistantHandoff } from "@/lib/ai/assistantHandoff";
import { sessionStorageOrNull } from "@/lib/ai/transcriptHandoff";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import ToolUsableGate from "@/components/ai/ToolUsableGate";
import { useUser } from "@/hooks/useUser";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import { INSUFFICIENT_POINTS_CODE, INSUFFICIENT_POINTS_EVENT, clearToolDraft, draftText, saveToolDraft } from "@/lib/payments/topUpDraft";
import { useToolDraft } from "@/hooks/useToolDraft";
import LawyerOnlyToolNotice from "@/components/ai/LawyerOnlyToolNotice";
import { QuickAnswerMode } from "./_QuickAnswerMode";
import FollowupChips from "@/components/ai/FollowupChips";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import { ReplyExport } from "./_ReplyExport";
import {
  ADVISOR_MODES, ADVISOR_MODE_LABELS_AR, ADVISOR_TITLE_AR, advisorModeFor, advisorModeHref, canRunAdvisorChat, type AdvisorMode,
} from "./_mode";

// ─── Types ─────────────────────────────────────────────────────────────────────
type Role = "user" | "assistant";
type Context = AssistantContext;

interface Message {
  id: string;
  role: Role;
  content: string;
  timestamp: Date;
  /** The server's citations: only texts it sent, resolved to titles and links. */
  cites?: Citation[];
  /** A refusal or an error, not an answer. */
  failed?: boolean;
  thinking?: boolean;
  /** l28 Track F: the model's suggested next questions (the last reply draws them). */
  followups?: string[];
}

interface QuickPrompt {
  icon: React.ElementType;
  label: string;
  text: string;
  color: string;
}

// ─── Constants ─────────────────────────────────────────────────────────────────
const CONTEXTS: { id: Context; label: string; icon: React.ElementType }[] = [
  { id: "general",   label: "عام",            icon: Robot    },
  { id: "case",      label: "قضية محددة",     icon: Gavel    },
  { id: "contract",  label: "عقد أو وثيقة",  icon: FileText },
  { id: "research",  label: "بحث قانوني",     icon: BookOpen },
];

const QUICK_PROMPTS: QuickPrompt[] = [
  { icon: Gavel,    label: "تحليل قانوني",  text: "حلل الوضع القانوني لتقصير صاحب العمل في صرف الراتب بعد إنذار رسمي.",       color: "text-blue-400"    },
  { icon: FileText,  label: "صياغة",          text: "اكتب بنوداً احترازية لعقد إيجار تجاري لحماية المؤجر عند التأخر في السداد.", color: "text-emerald-400"  },
  { icon: Gavel,     label: "استراتيجية",    text: "ما أفضل استراتيجية للدفاع في قضية فسخ عقد عمل دون سبب مشروع؟",            color: "text-amber-400"   },
  { icon: BookOpen,  label: "بحث قانوني",    text: "ابحث في أحكام نظام الشركات السعودي بشأن مسؤولية أعضاء مجلس الإدارة.",     color: "text-purple-400"  },
  { icon: ShieldCheck, label: "مراجعة",      text: "راجع هذا البند وأخبرني إن كان فيه ثغرات: 'يحق لأي طرف إنهاء العقد دون إشعار مسبق.'", color: "text-rose-400" },
  { icon: Warning,   label: "مخاطر",          text: "ما المخاطر القانونية لشراكة تجارية بدون عقد رسمي؟",                        color: "text-orange-400"  },
];

// ─── Message bubble ────────────────────────────────────────────────────────────
function MessageBubble({ msg, isDark, onFollowup }: { msg: Message; isDark: boolean; onFollowup?: (q: string) => void }) {
  const [copied, setCopied] = useState(false);
  const isUser = msg.role === "user";

  function copy() {
    navigator.clipboard.writeText(stripCitationMarkers(msg.content));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (msg.thinking) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-end gap-2.5">
        <div className={`w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-[#C8A762]/10" : "bg-amber-50"}`}>
          <Robot size={14} weight="duotone" className="text-[#C8A762]" />
        </div>
        <div className={`px-4 py-3 rounded-2xl rounded-bl-sm ${isDark ? "bg-zinc-800/80 border border-white/[0.06]" : "bg-white border border-slate-200 shadow-sm"}`}>
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map(i => (
              <motion.span key={i} animate={{ opacity: [0.3, 1, 0.3], scale: [0.8, 1, 0.8] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
                className="w-1.5 h-1.5 rounded-full bg-[#C8A762]" />
            ))}
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className={`flex items-end gap-2.5 group ${isUser ? "flex-row-reverse" : ""}`}
    >
      {/* Avatar */}
      <div className={`w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 ${
        isUser
          ? isDark ? "bg-[#0B3D2E]/70 text-[#C8A762] font-black text-[10px]" : "bg-[#0B3D2E] text-[#C8A762] font-black text-[10px]"
          : isDark ? "bg-[#C8A762]/10" : "bg-amber-50"
      }`}>
        {isUser ? "م" : <Robot size={14} weight="duotone" className="text-[#C8A762]" />}
      </div>

      {/* Bubble */}
      <div className={`max-w-[82%] space-y-2.5 ${isUser ? "items-end" : "items-start"} flex flex-col`}>
        <div className={`px-4 py-3 rounded-2xl ${
          isUser
            ? isDark ? "bg-[#0B3D2E]/80 rounded-br-sm text-zinc-200" : "bg-[#0B3D2E] rounded-br-sm text-white"
            : isDark ? "bg-zinc-800/80 border border-white/[0.06] rounded-bl-sm" : "bg-white border border-slate-200 shadow-sm rounded-bl-sm"
        }`}>
          {isUser
            ? <p className="text-[13px] leading-relaxed">{msg.content}</p>
            : msg.cites && msg.cites.length > 0
              ? <CitedText text={msg.content} cites={msg.cites} isDark={isDark} className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-300" : "text-slate-700"}`} />
              : <p className={`text-[12px] leading-relaxed whitespace-pre-wrap ${msg.failed ? (isDark ? "text-amber-400" : "text-amber-700") : isDark ? "text-zinc-400" : "text-slate-600"}`}>{msg.content}</p>
          }
        </div>

        {/* Sources: the library texts this reply cites */}
        {!isUser && msg.cites && msg.cites.length > 0 && (
          <div className="w-full px-1">
            <SourceList cites={msg.cites} isDark={isDark} compact />
          </div>
        )}

        {/* l28 Track F: the suggested next questions; a click fills the box and sends nothing. */}
        {!isUser && onFollowup && msg.followups && msg.followups.length > 0 && (
          <div className="w-full px-1">
            <FollowupChips items={msg.followups} onPick={onFollowup} isDark={isDark} />
          </div>
        )}

        {/* Timestamp + actions */}
        <div className={`flex items-center gap-2 px-1 opacity-0 group-hover:opacity-100 transition-opacity ${isUser ? "flex-row-reverse" : ""}`}>
          <span className={`text-[9px] ${isDark ? "text-zinc-700" : "text-slate-400"}`}>
            {msg.timestamp.toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" })}
          </span>
          {!isUser && (
            <button onClick={copy} className={`flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-lg transition ${isDark ? "text-zinc-600 hover:text-zinc-400" : "text-slate-400 hover:text-slate-600"}`}>
              {copied ? <Check size={9} className="text-emerald-500" /> : <Copy size={9} />}
            </button>
          )}
        </div>

        {/* l28 Track L: the reply on the letterhead (lawyers and firms; ReplyExport decides) */}
        {!isUser && !msg.failed && <ReplyExport text={stripCitationMarkers(msg.content)} isDark={isDark} />}
      </div>
    </motion.div>
  );
}

// ─── Empty / welcome state ─────────────────────────────────────────────────────
function WelcomeScreen({ onPrompt, isDark }: { onPrompt: (t: string) => void; isDark: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 gap-6">
      <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 20 }}
        className={`w-16 h-16 rounded-2xl flex items-center justify-center ${isDark ? "bg-[#C8A762]/10" : "bg-amber-50"}`}
      >
        <Robot size={30} weight="duotone" className="text-[#C8A762]" />
      </motion.div>
      <div className="text-center">
        <h2 className={`text-[18px] font-black mb-1 ${isDark ? "text-white" : "text-zinc-900"}`}>محادثة وتحليل استجوابي</h2>
        <p className={`text-[13px] max-w-sm ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
          مساعدك القانوني الذكي — اسألني عن أي موضوع قانوني، استراتيجية، صياغة، أو بحث تشريعي
        </p>
      </div>

      {/* Quick prompts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-2xl">
        {QUICK_PROMPTS.map((qp, i) => {
          const Icon = qp.icon;
          return (
            <motion.button
              key={i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.07 }}
              onClick={() => onPrompt(qp.text)}
              className={`flex items-start gap-3 px-4 py-3 rounded-2xl border text-right transition-all ${
                isDark ? "border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05] hover:border-white/[0.12]" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 shadow-sm"
              }`}
            >
              <Icon size={15} weight="duotone" className={`flex-shrink-0 mt-0.5 ${qp.color}`} />
              <div className="flex-1 min-w-0">
                <p className={`text-[10px] font-bold uppercase mb-0.5 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>{qp.label}</p>
                <p className={`text-[11px] text-right leading-snug line-clamp-2 ${isDark ? "text-zinc-400" : "text-slate-600"}`}>{qp.text}</p>
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Voice hook ────────────────────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySR = any;
function useVoice(onResult: (t: string) => void) {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(true);
  const ref = useRef<AnySR>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setSupported(false); return; }
    const r = new SR(); r.lang = "ar-SA"; r.continuous = false; r.interimResults = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => { const t = Array.from(e.results as ArrayLike<SpeechRecognitionResult>).map((x: SpeechRecognitionResult) => x[0].transcript).join(" "); onResult(t); };
    r.onend = () => setListening(false); r.onerror = () => setListening(false);
    ref.current = r;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function toggle() { if (!ref.current) return; if (listening) { ref.current.stop(); setListening(false); } else { ref.current.start(); setListening(true); } }
  return { listening, supported, toggle };
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
/**
 * l28 Track M item A (owner ٩): «المستشار القانوني الذكي». One page, two modes,
 * each running its own registry tool (ids, prices and roles unchanged):
 *   - «سؤال سريع» → quick-answer (_QuickAnswerMode.tsx: free questions, the plan
 *     allowance and the points widget, as on the old /ai/quick-answer);
 *   - «محادثة وتحليل استجوابي» → assistant (the chat below: direct or grill
 *     mode, the case context, the conversation the server keeps).
 * `?mode=quick|chat` opens a mode; otherwise chat for the lawyer and the firm,
 * the quick question for everyone else (_mode.ts). The edge admits every
 * signed-in account (the page left LAWYER_ONLY_AI_PAGES); the chat tab shows
 * another account the lawyer-only notice, and the run route still refuses the
 * assistant to any role but lawyer and firm. Each mode reads its own tool-status
 * before any price or form. Both modes stay mounted once drawn, so switching
 * tabs loses neither a conversation nor an answer.
 */
export default function AdvisorRoute() {
  return (
    <Suspense fallback={<p role="status" dir="rtl" className="py-16 text-center text-[12px] text-zinc-500">جارٍ التحميل…</p>}>
      <AdvisorPage />
    </Suspense>
  );
}

function AdvisorPage() {
  const { isDark } = useTheme();
  const user = useUser();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get("mode");
  const mode = advisorModeFor(asked, user.userType);
  const chatAllowed = canRunAdvisorChat(user.userType);
  // The default depends on the account: wait for it unless the address names the mode.
  const deciding = user.loading && asked !== "quick" && asked !== "chat";
  // A mode is mounted from its first showing on, then only hidden.
  const [drawn, setDrawn] = useState<readonly AdvisorMode[]>([]);
  useEffect(() => {
    if (deciding || drawn.includes(mode)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDrawn((d) => (d.includes(mode) ? d : [...d, mode]));
  }, [deciding, mode, drawn]);
  const shown = (m: AdvisorMode) => !deciding && (m === mode || drawn.includes(m));

  function choose(next: AdvisorMode) {
    if (next === mode) return;
    // The address carries the mode, so a top-up round trip comes back to it.
    router.replace(advisorModeHref(next), { scroll: false });
  }

  return (
    <div dir="rtl" className={isDark ? "text-zinc-100" : "text-zinc-900"}>
      <div className="max-w-5xl mx-auto px-5 md:px-8 pt-5 md:pt-6 space-y-3">
        {/* ── Breadcrumb ── */}
        <div className="flex items-center gap-2 text-sm">
          <Link href="/ai" className={`transition-colors ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-400 hover:text-zinc-600"}`}>
            ذكاء نظامي
          </Link>
          <CaretLeft size={12} className={isDark ? "text-zinc-600" : "text-zinc-300"} />
          <span className={isDark ? "text-zinc-300" : "text-zinc-600"}>{ADVISOR_TITLE_AR}</span>
        </div>

        {/* ── Header + the two modes ── */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-xl bg-blue-500/10 flex items-center justify-center">
                <ChatCircleDots size={18} weight="duotone" className="text-blue-500" />
              </div>
              <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{ADVISOR_TITLE_AR}</h1>
            </div>
            <p className={`text-[13px] ${isDark ? "text-zinc-500" : "text-zinc-500"}`}>
              سؤال محدد بإجابة مختصرة من نصوص المكتبة، أو محادثة تحليلية تستوضح الوقائع قبل الجواب.
            </p>
          </div>
          <div role="tablist" aria-label="طريقة الاستخدام" className={`flex items-center p-0.5 rounded-xl border text-[12px] font-bold ${isDark ? "border-white/[0.08] bg-zinc-900" : "border-zinc-200 bg-zinc-50"}`}>
            {ADVISOR_MODES.map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                id={`advisor-tab-${m}`}
                aria-controls={`advisor-panel-${m}`}
                aria-selected={!deciding && mode === m}
                onClick={() => choose(m)}
                className={`px-3 py-1.5 rounded-lg transition-colors ${!deciding && mode === m
                  ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-white text-[#0B3D2E] shadow-sm"
                  : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-500 hover:text-zinc-700"}`}
              >
                {ADVISOR_MODE_LABELS_AR[m]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {deciding && (
        <p role="status" className={`py-16 text-center text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>جارٍ التحقق…</p>
      )}

      {shown("quick") && (
        <div role="tabpanel" id="advisor-panel-quick" aria-labelledby="advisor-tab-quick" hidden={mode !== "quick"}>
          <QuickAnswerMode />
        </div>
      )}

      {shown("chat") && (
        <div role="tabpanel" id="advisor-panel-chat" aria-labelledby="advisor-tab-chat" hidden={mode !== "chat"}>
          {chatAllowed ? (
            // tool-status before the chat and the price (owner ٤١٧, 8 Nov: lawyers and firms; the mode still decides).
            <ToolUsableGate
              tool="assistant"
              title="المحادثة والتحليل الاستجوابي — قريباً"
              description="محادثة قانونية تجيب من نصوص الأنظمة ومبادئ القضاء في مكتبة نظامي، مع رابط كل نص. لم تُتح بعد لحسابك."
            >
              <AdvisorChat />
            </ToolUsableGate>
          ) : (
            <LawyerOnlyToolNotice userType={user.userType} />
          )}
        </div>
      )}
    </div>
  );
}

function AdvisorChat() {
  const { isDark } = useTheme();
  const { userType } = useUser();
  const [messages,    setMessages]    = useState<Message[]>([]);
  const [input,       setInput]       = useState("");
  const [loading,     setLoading]     = useState(false);
  const [context,     setContext]     = useState<Context>("general");
  // Q481 / P1-26: «مباشر» answers at once; «استجوبني» asks clarifying questions first.
  const [mode,        setMode]        = useState<"direct" | "grill">("direct");
  // P1-27: what the run reports while it works, for «يفكّر…» (no invented steps).
  const [run,         setRun]         = useState<AiRunState>(IDLE_RUN);
  const [runs] = useState(() => createRunAsker({ onChange: setRun }));
  useEffect(() => () => runs.stop(), [runs]);
  const [showCtxMenu, setShowCtxMenu] = useState(false);
  // D3: the server keeps the conversation; the page only carries its id and
  // counts the answered messages to show where the five end.
  const [conversationId, setConversationId] = useState<string | null>(null);
  // T17a: «قضية محددة» loads one of the lawyer's own cases as the context.
  const [caseId, setCaseId] = useState<string>("");
  const [cases, setCases] = useState<AssistantCaseOption[] | null | "loading" | "error">(null);
  const [handoffNote, setHandoffNote] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const [charged, setCharged] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef  = useRef<HTMLTextAreaElement>(null);
  const ctxRef    = useRef<HTMLDivElement>(null);

  const voice = useVoice(t => setInput(p => p ? p + " " + t : t));

  // l28 (T8-Q511a for the chat): back from a top-up, the refused message is in the box again; nothing is sent.
  useToolDraft("assistant", (d) => {
    const message = draftText(d, "message");
    if (message) setInput((cur) => cur || message);
  });

  // T17a: the case list, read once the «قضية محددة» context is chosen.
  useEffect(() => {
    if (context !== "case" || cases !== null) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCases("loading");
    listAssistantCases().then((list) => { if (live) setCases(list ?? "error"); });
    return () => { live = false; };
  }, [context, cases]);

  // T17a: a result sent here «مع السياق» (/ai/analyze) prefills the box, once; nothing is sent.
  useEffect(() => {
    const handoff = consumeAssistantHandoff(sessionStorageOrNull());
    if (!handoff) return;
    // A one-time read of browser storage after mount (no storage on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInput(assistantPrefill(handoff));
    setHandoffNote(`نُقل إلى خانة الرسالة نص من «${handoff.sourceLabel || "أداة أخرى"}»${handoff.truncated ? " (نسخة مختصرة منه لطوله)" : ""} — راجعه واكتب سؤالك ثم أرسله.`);
  }, []);

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Close context menu on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) setShowCtxMenu(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Auto-resize textarea
  function handleInputChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
  }

  async function sendMessage(text?: string) {
    const content = (text ?? input).trim();
    if (!content || loading) return;

    const userMsg: Message = { id: Date.now().toString(), role: "user", content, timestamp: new Date() };
    // P1-27: the waiting state is the AiThinkingStage below the thread, not a dots bubble.
    setMessages(prev => [...prev, userMsg]);
    setInput("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    setLoading(true);

    // The real assistant (plan §5 L4): the server searches the library for this
    // message, answers from what it found, and keeps the conversation.
    const answer = await askAssistant({ message: content, context, conversationId, userType, mode, caseId: context === "case" ? caseId || null : null }, runs);
    if (!answer) return; // the page was left
    if (answer.conversationId) setConversationId(answer.conversationId);
    if (answer.ok) {
      clearToolDraft(sessionStorageOrNull(), "assistant");
      setAnswered(n => n + 1);
      if (answer.chargedPoints) setCharged(c => c + (answer.chargedPoints ?? 0));
    } else if (answer.code === INSUFFICIENT_POINTS_CODE) {
      // l21 P-01 (points_enforcement on): this page's own client is not useAiRun,
      // so it opens the /ai layout's top-up modal itself and gives the message back.
      setInput(prev => prev || content);
      // …and keeps it for the way back from a top-up that leaves the page (useToolDraft above).
      saveToolDraft(sessionStorageOrNull(), "assistant", { message: content }, Date.now());
      try {
        window.dispatchEvent(new CustomEvent(INSUFFICIENT_POINTS_EVENT, { detail: { tool: "assistant" } }));
      } catch {
        // no window: the reply line still says it
      }
    }
    const aiMsg: Message = {
      id: (Date.now() + 1).toString(),
      role: "assistant",
      content: answer.text,
      timestamp: new Date(),
      cites: asCitations(answer.citations),
      failed: !answer.ok,
      followups: answer.followups,
    };
    setMessages(prev => prev.filter(m => m.id !== "thinking").concat(aiMsg));
    setLoading(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  /** The guide's example: into the message box, never sent. */
  function fillMessage(text: string) {
    setInput(text);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  // A new conversation: the next message starts (and pays for) a fresh five.
  function clearChat() {
    setMessages([]);
    setConversationId(null);
    setAnswered(0);
    setCharged(0);
    setRun(IDLE_RUN);
  }

  function downloadChat() {
    const text = messages
      .map(m => {
        const sources = m.cites && m.cites.length > 0 ? "\n\nالمصادر:\n" + m.cites.map((c, i) => `${i + 1}. ${c.title}`).join("\n") : "";
        return `[${m.role === "user" ? "أنت" : "نظامي"}] ${stripCitationMarkers(m.content)}${sources}`;
      })
      .join("\n\n---\n\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a"); a.href = url; a.download = "nezamy-chat.txt"; a.click();
    URL.revokeObjectURL(url);
  }

  const ctxDef   = CONTEXTS.find(c => c.id === context)!;
  const CtxIcon  = ctxDef.icon;
  const hasChat  = messages.length > 0;

  return (
    <div className={`flex flex-col h-[calc(100vh-234px)] min-h-[480px] mt-3 border-t ${isDark ? "border-white/[0.06] text-zinc-100" : "border-slate-100 text-zinc-900"}`} dir="rtl">

      {/* ─── Top bar ─── */}
      <div className={`flex items-center gap-3 px-5 py-3 border-b flex-shrink-0 ${isDark ? "border-white/[0.06] bg-zinc-950" : "border-slate-100 bg-white"}`}>
        {/* Logo */}
        <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-[#C8A762]/10" : "bg-amber-50"}`}>
          <Robot size={16} weight="duotone" className="text-[#C8A762]" />
        </div>
        <div className="flex-1 min-w-0">
          <p className={`text-[13px] font-black ${isDark ? "text-white" : "text-zinc-900"}`}>{ADVISOR_MODE_LABELS_AR.chat}</p>
          <p className={`text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{ADVISOR_TITLE_AR}</p>
        </div>

        {/* Q481 / P1-26: answer mode, sent with every message */}
        <div role="radiogroup" aria-label="طريقة الرد" className={`flex items-center p-0.5 rounded-xl border text-[11px] font-bold ${isDark ? "border-white/[0.08] bg-zinc-900" : "border-slate-200 bg-slate-50"}`}>
          {([["direct", "مباشر", "يجيب مباشرة من نصوص المكتبة"], ["grill", "استجوبني", "يسألك أولاً أسئلة استيضاحية عن الوقائع ثم يجيب"]] as const).map(([k, label, hint]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} title={hint} disabled={loading}
              onClick={() => setMode(k)}
              className={`px-2.5 py-1 rounded-lg transition-colors disabled:opacity-50 ${mode === k
                ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-white text-[#0B3D2E] shadow-sm"
                : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-500 hover:text-slate-700"}`}>
              {label}
            </button>
          ))}
        </div>

        {/* Context selector */}
        <div className="relative" ref={ctxRef}>
          <button
            onClick={() => setShowCtxMenu(v => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-all ${
              isDark ? "border-white/[0.08] text-zinc-400 hover:text-zinc-200 bg-zinc-900" : "border-slate-200 text-slate-600 hover:text-zinc-800 bg-slate-50"
            }`}
          >
            <CtxIcon size={12} weight="duotone" />
            {ctxDef.label}
            <motion.span animate={{ rotate: showCtxMenu ? 180 : 0 }} transition={{ duration: 0.2 }}>
              <CaretDown size={10} />
            </motion.span>
          </button>
          <AnimatePresence>
            {showCtxMenu && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={`absolute left-0 top-full mt-1.5 w-44 rounded-2xl border shadow-xl z-50 overflow-hidden ${isDark ? "border-white/[0.08] bg-zinc-900" : "border-slate-200 bg-white"}`}
              >
                {CONTEXTS.map(c => {
                  const Icon = c.icon;
                  return (
                    <button key={c.id} onClick={() => { setContext(c.id); setShowCtxMenu(false); }}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[12px] font-medium text-right transition-colors ${
                        context === c.id
                          ? isDark ? "bg-white/[0.06] text-white" : "bg-slate-50 text-zinc-800 font-semibold"
                          : isDark ? "text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200" : "text-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      <Icon size={13} weight="duotone" />
                      {c.label}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1">
          {hasChat && (
            <>
              <button onClick={downloadChat} title="تحميل المحادثة"
                className={`w-8 h-8 rounded-xl flex items-center justify-center transition ${isDark ? "text-zinc-600 hover:text-zinc-300 hover:bg-white/[0.05]" : "text-slate-400 hover:text-slate-700 hover:bg-slate-50"}`}>
                <DownloadSimple size={15} />
              </button>
              <button onClick={clearChat} disabled={loading} title="مسح المحادثة"
                className={`w-8 h-8 rounded-xl flex items-center justify-center transition disabled:opacity-40 ${isDark ? "text-zinc-600 hover:text-red-400 hover:bg-red-900/20" : "text-slate-400 hover:text-red-500 hover:bg-red-50"}`}>
                <Trash size={15} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* ─── OWN18-08: how to use the tool (its own row: the bar above is full on a phone) ─── */}
      <div className={`px-5 py-1.5 border-b flex-shrink-0 ${isDark ? "border-white/[0.06] bg-zinc-950" : "border-slate-100 bg-white"}`}>
        <HowToUseGuide guide="advisor-chat" value={input} onFill={fillMessage} boxInView />
      </div>

      {/* ─── T17a: the case this conversation is about ─── */}
      {context === "case" && (
        <div className={`flex flex-wrap items-center gap-2 px-5 py-2 border-b text-[11px] flex-shrink-0 ${isDark ? "border-white/[0.06] bg-zinc-950 text-zinc-400" : "border-slate-100 bg-white text-slate-500"}`}>
          <Gavel size={12} weight="duotone" className="text-[#C8A762]" />
          <label htmlFor="assistant-case" className="font-bold">القضية:</label>
          {cases === "loading" || cases === null ? (
            <span>جارٍ تحميل قضاياك…</span>
          ) : cases === "error" ? (
            <span>تعذّر تحميل قضاياك الآن — يجيب المساعد عن سؤالك دون قضية محددة.</span>
          ) : cases.length === 0 ? (
            <span>لا قضايا مسندة إليك بعد — يجيب المساعد عن سؤالك دون قضية محددة.</span>
          ) : (
            <select
              id="assistant-case"
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              disabled={hasChat || loading}
              title={hasChat ? "لتغيير القضية ابدأ محادثة جديدة" : undefined}
              className={`max-w-[60vw] rounded-lg border px-2 py-1 text-[11px] font-semibold disabled:opacity-60 ${isDark ? "border-white/[0.08] bg-zinc-900 text-zinc-300" : "border-slate-200 bg-slate-50 text-slate-700"}`}
            >
              <option value="">بلا قضية محددة</option>
              {cases.map((c) => <option key={c.id} value={c.id}>{c.title}{c.type ? ` — ${c.type}` : ""}</option>)}
            </select>
          )}
          {caseId && <span>تُرسَل وقائع القضية ومرحلتها وأسماء مستنداتها مع كل رسالة.</span>}
          {hasChat && cases !== "loading" && Array.isArray(cases) && cases.length > 0 && <span>لتغيير القضية ابدأ محادثة جديدة.</span>}
        </div>
      )}
      {handoffNote && (
        <div role="status" className={`flex items-start gap-2 px-5 py-2 border-b text-[11px] flex-shrink-0 ${isDark ? "border-white/[0.06] bg-[#C8A762]/5 text-zinc-300" : "border-slate-100 bg-amber-50/60 text-slate-700"}`}>
          <p className="flex-1">{handoffNote}</p>
          <button type="button" onClick={() => setHandoffNote(null)} className="font-bold opacity-70 hover:opacity-100">إخفاء</button>
        </div>
      )}

      {/* ─── Messages area ─── */}
      <div className={`flex-1 overflow-y-auto px-4 py-4 space-y-4 scrollbar-thin ${isDark ? "bg-zinc-950/60" : "bg-slate-50/60"}`}>
        {!hasChat
          ? <WelcomeScreen onPrompt={fillMessage} isDark={isDark} />
          : messages.map((msg, i) => (
              <MessageBubble
                key={msg.id}
                msg={msg}
                isDark={isDark}
                onFollowup={i === messages.length - 1 && !loading ? (q) => { setInput(q); requestAnimationFrame(() => inputRef.current?.focus()); } : undefined}
              />
            ))
        }
        {/* P1-27 «يفكّر…», and CHAT-13 (owner v10, 19 Dec 2026): the run's own steps as it
            reports them; after the page stops watching a run, the links to follow it. */}
        <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("assistant")} />
        <div ref={bottomRef} />
      </div>

      {/* ─── Input bar ─── */}
      <div className={`flex-shrink-0 px-4 py-3 border-t ${isDark ? "border-white/[0.06] bg-zinc-950" : "border-slate-100 bg-white"}`}>
        <div className={`flex items-end gap-2 px-3 py-2 rounded-2xl border transition-all ${
          isDark ? "border-white/[0.08] bg-zinc-900/80 focus-within:border-[#C8A762]/30" : "border-slate-200 bg-white focus-within:border-[#C8A762]/50 shadow-sm"
        }`}>
          {/* Voice */}
          {voice.supported ? (
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={voice.toggle}
              className={`flex-shrink-0 w-8 h-8 rounded-xl flex items-center justify-center transition-all ${
                voice.listening
                  ? "bg-red-500/20 text-red-400"
                  : isDark ? "text-zinc-600 hover:text-[#C8A762]" : "text-slate-400 hover:text-[#C8A762]"
              }`}
            >
              {voice.listening
                ? <motion.span animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 1, repeat: Infinity }}><Stop size={15} weight="fill" /></motion.span>
                : <Microphone size={15} weight="duotone" />
              }
            </motion.button>
          ) : null}

          {/* Textarea */}
          <textarea
            ref={inputRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={voice.listening ? "🎙️ جارٍ الاستماع..." : "اكتب سؤالك أو وقائع قضيتك... (Enter للإرسال، Shift+Enter لسطر جديد)"}
            rows={1}
            disabled={loading}
            className={`flex-1 bg-transparent text-[13px] resize-none outline-none leading-relaxed max-h-[120px] overflow-y-auto ${
              isDark ? "text-zinc-200 placeholder-zinc-600" : "text-zinc-800 placeholder-slate-400"
            } ${voice.listening ? "placeholder-red-400" : ""}`}
            style={{ minHeight: "28px" }}
          />

          {/* Send */}
          <motion.button
            whileHover={input.trim() && !loading ? { scale: 1.08 } : {}}
            whileTap={input.trim() && !loading ? { scale: 0.92 } : {}}
            onClick={() => sendMessage()}
            disabled={!input.trim() || loading}
            className={`flex-shrink-0 w-8 h-8 rounded-xl flex items-center justify-center transition-all ${
              input.trim() && !loading
                ? "bg-[#0B3D2E] text-[#C8A762] shadow"
                : isDark ? "bg-zinc-800 text-zinc-600" : "bg-slate-100 text-slate-400"
            }`}
          >
            {loading
              ? <motion.span animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}><ArrowsClockwise size={14} /></motion.span>
              : <PaperPlaneTilt size={14} />
            }
          </motion.button>
        </div>

        {/* Footer hint */}
        <p className={`text-center text-[10px] mt-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
          {ASSISTANT_CONVERSATION_PRICE.toLocaleString("ar-SA")} نقطة لكل محادثة من {ASSISTANT_MESSAGES_PER_CONVERSATION.toLocaleString("ar-SA")} {messagesNounAr(ASSISTANT_MESSAGES_PER_CONVERSATION)}
          {!hasChat && <ToolPointsAvailable tool="assistant" price={ASSISTANT_CONVERSATION_PRICE} leading=" · " />}
          {hasChat && <> · الرسالة {Math.min(answered + 1, ASSISTANT_MESSAGES_PER_CONVERSATION).toLocaleString("ar-SA")} من {ASSISTANT_MESSAGES_PER_CONVERSATION.toLocaleString("ar-SA")}</>}
          {charged > 0 && <> · خُصمت {charged.toLocaleString("ar-SA")} نقطة</>}
          {answered >= ASSISTANT_MESSAGES_PER_CONVERSATION && (
            <>
              {" · "}
              <button onClick={clearChat} disabled={loading} className="font-bold underline disabled:opacity-40">ابدأ محادثة جديدة</button>
            </>
          )}
        </p>
        <p className={`text-center text-[10px] mt-1 ${isDark ? "text-zinc-700" : "text-slate-400"}`}>
          إجابات من نصوص مكتبة نظامي وحدها، تُعالَج لدى مزوّد ذكاء اصطناعي خارج المملكة؛ لا تُغني عن مراجعة النص الرسمي ولا عن محامٍ مرخّص.
        </p>
      </div>
    </div>
  );
}
