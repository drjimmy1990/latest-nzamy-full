"use client";

import { useState, useRef, useEffect } from "react";
import { motion } from "framer-motion";
import {
  ChatCircle,
  PaperPlaneTilt,
  MagnifyingGlass,
  Lock,
  SealCheck,
  Paperclip,
  X,
  Warning,
  Archive,
  ArrowSquareOut,
  ArrowClockwise,
  ChatSlash,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@/hooks/useChat";
import { roomRequestTitle } from "@/lib/services/chatService";
import { SkeletonThreadList, SkeletonMessages } from "../_components/DashboardSkeleton";

// ─── Types ────────────────────────────────────────────────────────────────────

type MsgSender = "lawyer" | "client" | "system";
type ThreadStatus = "active" | "closed" | "waiting";

interface Message {
  id: string;
  sender: MsgSender;
  text: string;
  time: string;
}

interface Thread {
  id: string;
  lawyerName: string;
  lawyerInitial: string;
  lawyerColor: string;
  specialty: string;
  caseTitle: string;
  caseId: string;
  lastMessage: string;
  lastTime: string;
  unread: number;
  status: ThreadStatus;
  closedReason?: string;
  messages: Message[];
}

// C-04 (audit 2026-12-10): no voice / video call buttons and no call dialog.
// The platform has no calling feature, and the dialog's text about calls
// "within paid consultations" described one that does not exist (the
// consultation page removed its call buttons for the same reason).

// ─── Closed Thread Banner ─────────────────────────────────────────────────────

function ClosedBanner({ caseId, reason }: { caseId: string; reason?: string }) {
  return (
    <div className="px-5 pb-3">
      <div className="rounded-2xl border border-gray-200 dark:border-white/8 bg-gray-50 dark:bg-white/3 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gray-100 dark:bg-white/8 flex items-center justify-center">
            <Archive size={18} className="text-gray-400" />
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">هذه المحادثة مؤرشفة</p>
            {reason && <p className="text-xs text-gray-400 mt-0.5">{reason}</p>}
          </div>
        </div>
        {caseId && (
          <Link
            href={`/dashboard/client/cases?id=${caseId}`}
            className="sm:ms-auto flex items-center gap-1.5 text-xs font-bold text-[#0B3D2E] dark:text-emerald-400 hover:underline"
          >
            <ArrowSquareOut size={13} />
            عرض ملف القضية
          </Link>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function MessagesPage() {
  const router = useRouter();
  const chat = useChat();

  // Map ChatRoom → Thread[]
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (chat.loading) return;
    if (chat.rooms.length === 0) {
      setThreads([]);
      setLoading(false);
      return;
    }
    const mapped: Thread[] = chat.rooms.map((room) => ({
      id: room.id,
      lawyerName: room.name || "غرفة محادثة",
      lawyerInitial: (room.name || "غ")[0],
      lawyerColor: room.type === "case" ? "bg-emerald-600" : "bg-indigo-600",
      specialty: "",
      // A-53: the request's own title when the room list carries it.
      caseTitle: roomRequestTitle(room) || room.name || "",
      caseId: room.related_id || "",
      lastMessage: room.last_message?.content || "",
      lastTime: room.last_message?.created_at || "",
      unread: room.unread_count || 0,
      status: "active" as ThreadStatus,
      messages: [],
    }));
    setThreads(mapped);
    setLoading(false);
  }, [chat.loading, chat.rooms]);

  // Load messages for active room
  useEffect(() => {
    if (!chat.activeRoomId || chat.messages.length === 0) return;
    setThreads(prev => prev.map(t => {
      if (t.id !== chat.activeRoomId) return t;
      return {
        ...t,
        messages: chat.messages.map(m => ({
          id: m.id,
          sender: (m.sender_name === "client" ? "client" : m.message_type === "system" ? "system" : "lawyer") as MsgSender,
          text: m.content,
          time: m.created_at,
        })),
      };
    }));
  }, [chat.activeRoomId, chat.messages]);

  // ── State ──
  const [activeThreadId, setActiveThreadId] = useState<string>("");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);

  // Auto-select first thread when loaded
  useEffect(() => {
    if (threads.length > 0 && !activeThreadId) {
      setActiveThreadId(threads[0].id);
      chat.setActiveRoom(threads[0].id);
    }
  }, [threads, activeThreadId, chat]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const isClosed = activeThread?.status === "closed";
  // A-42: the open thread's own message read failed (not another room's, not
  // "nothing written yet") — said in the thread, with a retry.
  const threadUnreadable =
    chat.activeRoomId === activeThread?.id
    && chat.messagesRoomId === chat.activeRoomId
    && chat.messagesState === "unreadable";

  // Auto-scroll to bottom on new messages or thread switch
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThreadId, activeThread?.messages?.length]);

  const filtered = threads.filter(
    (t) =>
      t.lawyerName.includes(search) ||
      t.caseTitle.includes(search) ||
      t.lastMessage.includes(search)
  );

  // ── Handlers ──

  function selectThread(threadId: string) {
    setActiveThreadId(threadId);
    chat.setActiveRoom(threadId);
    // Mark unread → read
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? { ...t, unread: 0 }
          : t
      )
    );
  }

  async function sendMessage() {
    if (!input.trim() || isClosed || !activeThread) return;
    const text = input.trim();
    const tempId = `msg-${Date.now()}`;
    const newMsg: Message = {
      id: tempId,
      sender: "client",
      text,
      time: "الآن",
    };
    setSendError(null);
    // Update local state optimistically
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId
          ? { ...t, lastMessage: text, lastTime: "الآن", messages: [...t.messages, newMsg] }
          : t
      )
    );
    setInput("");
    // Send via service — surface errors and revert the optimistic bubble on failure
    try {
      await chat.sendMessage(text);
    } catch (err) {
      console.error("[messages] send failed:", err);
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== activeThreadId) return t;
          const revertedMessages = t.messages.filter((m) => m.id !== tempId);
          const prevLast = revertedMessages[revertedMessages.length - 1];
          return {
            ...t,
            messages: revertedMessages,
            lastMessage: prevLast?.text ?? "",
            lastTime: prevLast?.time ?? "",
          };
        }),
      );
      setInput(text); // restore so the user can retry
      setSendError("تعذّر إرسال الرسالة. تحقق من الاتصال وحاول مرة أخرى.");
    }
  }


  const STATUS_BADGE: Record<ThreadStatus, { label: string; cls: string }> = {
    active:  { label: "نشط",           cls: "text-emerald-600 dark:text-emerald-400" },
    waiting: { label: "قيد المراجعة",  cls: "text-amber-600 dark:text-amber-400" },
    closed:  { label: "مؤرشف",         cls: "text-gray-400" },
  };

  /*
    THIS GUARD USED TO READ `loading || !activeThread`, AND THAT «||» WAS A
    PERMANENT SPINNER.

    `activeThread` is `threads.find(...) || threads[0]`, so `!activeThread` is
    exactly `threads.length === 0` — and a client with no chat rooms therefore
    sat on the loading skeleton for ever, being told their conversations were
    on the way. A spinner that never resolves is the same defect as «لا توجد
    محادثات» over a broken read, only slower: it is a claim about what is
    coming that nothing supports.

    The two are separated below. Loading is loading; nothing to show is its own
    screen.
  */
  if (loading) {
    return (
      <div className="flex h-[calc(100vh-4rem)]" dir="rtl">
        <div className="w-full md:w-[380px] p-4">
          <SkeletonThreadList count={3} />
        </div>
        <div className="hidden md:flex flex-1 items-center justify-center">
          <SkeletonMessages count={5} />
        </div>
      </div>
    );
  }

  if (!activeThread) {
    /*
      WHY THIS SCREEN DOES NOT SAY «لا توجد محادثات», AND WHY IT DOES NOT SAY
      «تعذّرت القراءة» EITHER.

      Both would be guesses. The rooms arrive through useChat(), whose
      `UseChatReturn` (src/hooks/useChat.ts:20-27) exposes `rooms`, `messages`,
      `loading` and nothing else — and whose `refreshRooms` swallows a failure
      into an empty catch block at :41-45 ("Keep existing state"), leaving
      `rooms` at its initial `[]`. So from this page an unreadable room list and
      a client with no rooms are byte-identical, and asserting either one would
      be inventing the distinction this whole sweep exists to preserve.

      What is said instead is only what is true: there is nothing to show, here
      is where a conversation comes from, and here is a button that asks again.
      The hook is not this change's file; exposing the failure — as a
      `ListRead<ChatRoom>` or a `roomsUnreadable` flag — is reported as a
      follow-up, and the day it lands this branch splits into the honest two.
    */
    return (
      <div className="flex h-[calc(100vh-4rem)] items-center justify-center p-6" dir="rtl">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-100 dark:bg-white/5">
            <ChatCircle size={30} weight="duotone" className="text-gray-400 dark:text-zinc-500" />
          </div>
          <div className="space-y-1.5">
            <p className="text-base font-bold text-gray-900 dark:text-white">لا توجد محادثات لعرضها</p>
            <p className="text-sm leading-relaxed text-gray-500 dark:text-zinc-400">
              تُفتح المحادثة مع فريق نظامي من صفحة الاستشارة أو الطلب. وإن كنت
              تتوقع محادثة قائمة، فقد لا تكون القائمة قد وصلت — أعد المحاولة.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => { void chat.refreshRooms(); }}
              className="flex items-center gap-1.5 rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/5"
            >
              <ArrowClockwise size={14} weight="bold" />
              إعادة المحاولة
            </button>
            <Link
              href="/dashboard/client/consultation"
              className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0a3328]"
            >
              استشاراتي
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>

      <div className="flex h-[calc(100vh-4rem)] overflow-hidden" dir="rtl">

        {/* ── Thread Sidebar ──────────────────────────────────────────── */}
        <aside className="w-80 flex-shrink-0 flex flex-col border-l border-gray-100 dark:border-white/8 bg-white dark:bg-[#161b22]">
          <div className="p-4 border-b border-gray-100 dark:border-white/8">
            <h1 className="text-base font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
              <ChatCircle size={18} weight="duotone" className="text-[#0B3D2E] dark:text-emerald-400" />
              رسائلي
            </h1>
            <div className="relative">
              <MagnifyingGlass size={15} className="absolute top-1/2 -translate-y-1/2 right-3 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث في رسائلك..."
                className="w-full rounded-xl bg-gray-50 dark:bg-white/5 border border-gray-200 dark:border-white/8 text-sm pr-9 pl-3 py-2 outline-none focus:ring-2 focus:ring-[#0B3D2E]/20 text-gray-900 dark:text-white placeholder:text-gray-400"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-400">لا توجد نتائج</div>
            ) : (
              filtered.map((thread) => (
                <button
                  key={thread.id}
                  onClick={() => selectThread(thread.id)}
                  className={`w-full p-4 text-start border-b border-gray-50 dark:border-white/5 transition-colors hover:bg-gray-50 dark:hover:bg-white/5 ${
                    activeThread.id === thread.id
                      ? "bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/10 border-r-2 border-r-[#0B3D2E]"
                      : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="relative flex-shrink-0">
                      <div className={`w-10 h-10 rounded-full ${thread.lawyerColor} text-white font-bold text-sm flex items-center justify-center ${thread.status === "closed" ? "opacity-50" : ""}`}>
                        {thread.lawyerInitial}
                      </div>
                      {thread.status === "closed" && (
                        <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center">
                          <Lock size={8} className="text-gray-500" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className={`text-sm font-bold truncate ${thread.status === "closed" ? "text-gray-400" : "text-gray-900 dark:text-white"}`}>
                          {thread.lawyerName}
                        </span>
                        <span className="text-[10px] text-gray-400 flex-shrink-0 mr-2">{thread.lastTime}</span>
                      </div>
                      <p className={`text-[11px] font-medium mb-1 truncate ${thread.status === "closed" ? "text-gray-400" : "text-[#0B3D2E] dark:text-emerald-400"}`}>
                        {thread.caseTitle}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate leading-relaxed">{thread.lastMessage}</p>
                    </div>
                    {thread.unread > 0 && (
                      <span className="w-5 h-5 rounded-full bg-[#0B3D2E] text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                        {thread.unread}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* ── Chat View ──────────────────────────────────────────────── */}
        <div className="flex-1 flex flex-col bg-gray-50 dark:bg-[#0c0f12] min-w-0">

          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 bg-white dark:bg-[#161b22] border-b border-gray-100 dark:border-white/8">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full ${activeThread.lawyerColor} text-white font-bold text-sm flex items-center justify-center ${isClosed ? "opacity-50" : ""}`}>
                {activeThread.lawyerInitial}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-gray-900 dark:text-white">{activeThread.lawyerName}</span>
                  {!isClosed && <SealCheck size={14} weight="fill" className="text-[#0B3D2E] dark:text-emerald-400" />}
                  <span className={`text-[10px] font-medium ${STATUS_BADGE[activeThread.status].cls}`}>
                    {STATUS_BADGE[activeThread.status].label}
                  </span>
                </div>
                {activeThread.caseId && (
                  <Link href={`/dashboard/client/cases?id=${activeThread.caseId}`} className="text-xs text-[#0B3D2E] dark:text-emerald-400 hover:underline">
                    ملف القضية رقم {activeThread.caseId}
                  </Link>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1">
              {/* The «⋮» overflow button stood here. It was a bare <button>
                  with no onClick and no menu component behind it anywhere in
                  the tree — the universal affordance for "more actions on this
                  conversation", opening nothing.

                  NOT re-wired, and the reason is that there is no action to
                  put in it: `useChat` returns rooms, messages, sendMessage and
                  refreshRooms and nothing else (src/hooks/useChat.ts:196-220) —
                  no archive, no mute, no close, no leave. The `Archive` icon on
                  this page is decoration inside ClosedBanner, not a control.
                  A menu whose only entry duplicated the «ملف القضية» link two
                  lines above would be a menu for the sake of the button.
                  When a thread action exists on the hook, the menu comes back
                  with it. */}
            </div>
          </div>

          {/* Closed case banner */}
          {isClosed && (
            <div className="px-5 pt-4">
              <ClosedBanner caseId={activeThread.caseId} reason={activeThread.closedReason} />
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
            {threadUnreadable ? (
              <div role="alert" className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                <Warning size={14} weight="fill" className="flex-shrink-0" />
                <span>تعذّر تحميل الرسائل.</span>
                <button
                  type="button"
                  onClick={chat.retryMessages}
                  className="inline-flex items-center gap-1 font-bold underline underline-offset-2"
                >
                  <ArrowClockwise size={12} weight="bold" />
                  إعادة المحاولة
                </button>
              </div>
            ) : null}
            {activeThread.messages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className={`flex ${msg.sender === "client" ? "justify-start" : msg.sender === "system" ? "justify-center" : "justify-end"}`}
              >
                {msg.sender === "system" ? (
                  <span className="text-xs text-gray-400 bg-gray-100 dark:bg-white/5 px-3 py-1.5 rounded-full">
                    {msg.text}
                  </span>
                ) : (
                  <div className={`max-w-[70%] flex flex-col gap-1 ${msg.sender === "client" ? "items-start" : "items-end"}`}>
                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        msg.sender === "client"
                          ? "bg-[#0B3D2E] text-white rounded-tr-sm"
                          : "bg-white dark:bg-[#1e2530] text-gray-800 dark:text-gray-300 border border-gray-100 dark:border-white/8 rounded-tl-sm shadow-sm"
                      }`}
                    >
                      {msg.text}
                    </div>
                    {/* No read receipt. Every message the client sent showed a
                        green «read» tick the instant it appeared, because the
                        mapper set `read: true` on every row it built — the
                        server was never asked and never answered. A receipt is
                        computable in principle (chat_participants.last_read_at
                        exists and this room's GET already updates it) but
                        GET /api/v1/chat/rooms/[id]/messages returns messages
                        only, with no participant row to compare against. Until
                        it does, the timestamp is the whole truth we have. */}
                    <div className={`flex items-center gap-1 text-[10px] text-gray-400 ${msg.sender === "client" ? "flex-row" : "flex-row-reverse"}`}>
                      <span>{msg.time}</span>
                    </div>
                  </div>
                )}
              </motion.div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Security note */}
          <div className="px-5 py-1.5">
            <div className="flex items-center gap-2 text-[11px] text-gray-400 justify-center">
              <Lock size={11} />
              <span>المحادثات محمية وسرية — لا تشارك معلومات حساسة خارج المنصة</span>
            </div>
          </div>

          {/* Send error banner */}
          {sendError && (
            <div className="px-5 pb-2">
              <div className="flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/30 bg-red-50 dark:bg-red-900/15 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                <Warning size={14} weight="fill" className="flex-shrink-0" />
                <span>{sendError}</span>
                <button
                  onClick={() => setSendError(null)}
                  className="ms-auto text-red-400 hover:text-red-600 dark:hover:text-red-300"
                  aria-label="إغلاق"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Input — disabled when closed */}
          <div className="px-5 pb-5">
            {isClosed ? (
              <div className="flex items-center gap-3 bg-gray-100 dark:bg-white/5 rounded-2xl border border-gray-200 dark:border-white/8 px-4 py-3">
                <ChatSlash size={18} className="text-gray-400 flex-shrink-0" />
                <p className="text-sm text-gray-400">
                  هذه المحادثة مؤرشفة — يمكنك فتح قضية جديدة أو حجز استشارة مع محامٍ آخر.
                </p>
                <Link
                  href="/dashboard/client/consultation"
                  className="ms-auto flex-shrink-0 text-xs font-bold text-[#0B3D2E] dark:text-emerald-400 hover:underline whitespace-nowrap"
                >
                  احجز الآن ←
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-white dark:bg-[#161b22] rounded-2xl border border-gray-200 dark:border-white/10 px-4 py-2 shadow-sm">
                {/* The attach button was here. It was a bare <button> with no
                    onClick — a client attaching evidence to their lawyer got
                    silence, which is worse than no button at all.
                    It is NOT re-wired, and the reason is a permission boundary,
                    not effort: chat_messages already carries file_url/file_name/
                    file_size and the POST route already forwards `metadata`, so
                    a file could be uploaded through the existing documents API
                    and referenced from a message in a few lines — but
                    `attachments` is owner-scoped by RLS, so the LAWYER on the
                    other side could not open what the client had just "sent".
                    A delivered attachment the recipient cannot read is the same
                    class of lie as the button that did nothing.
                    Sending the client to the path that does work instead. */}
                <Link
                  href="/dashboard/client/documents"
                  title="لإرسال مستند، ارفعه في «مستنداتي» ثم أرفقه بطلب الخدمة"
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-white transition-colors"
                >
                  <Paperclip size={18} />
                </Link>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  placeholder="اكتب رسالتك لمحاميك..."
                  className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 outline-none"
                />
                <motion.button
                  onClick={sendMessage}
                  whileTap={{ scale: 0.9 }}
                  disabled={!input.trim()}
                  className={`p-2 rounded-xl transition-all ${
                    input.trim()
                      ? "bg-[#0B3D2E] text-white hover:bg-[#0a3328] shadow-sm"
                      : "bg-gray-100 dark:bg-white/5 text-gray-300 dark:text-gray-600 cursor-not-allowed"
                  }`}
                >
                  <PaperPlaneTilt size={17} weight="fill" />
                </motion.button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
