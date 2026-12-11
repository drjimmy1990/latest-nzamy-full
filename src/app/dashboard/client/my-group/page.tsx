"use client";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
// Ten more icons were imported here and used nowhere — CreditCard, Clock,
// Gavel, ShareNetwork, Bell, ArrowLeft, SealPercent, PaperPlaneTilt, Star and
// Confetti. They are the leftovers of the rotation/billing UI this page shed,
// and each one is a `import` cost on a client bundle for a control that does
// not exist.
import { UsersThree, Crown, Warning, ArrowClockwise } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useClientGroupMembership } from "@/hooks/useClientGroupMembership";
import { getGroupState, getGroupMembers, getGroups } from "@/lib/services/groupService";
import {
  listOk,
  listFailed,
  listViewState,
  itemsOf,
  type ListRead,
} from "@/lib/services/listRead";
import { SkeletonCard } from "../_components/DashboardSkeleton";
import DashboardComingSoon from "@/components/ui/DashboardComingSoon";

// ── Types ────────────────────────────────────────────────────────────────────
/**
 * A member row, reduced to the four fields this page actually renders.
 *
 * WHAT CAME OFF IT: `queriesUsed`, `queriesTotal`, `rotationIndex`,
 * `skippedTurns` and `status`. Every one was filled in by the mapper below
 * with a literal — `queriesUsed: 0`, `queriesTotal: 25`, `skippedTurns: 0` —
 * and none of the five has a column behind it: GET /api/v1/groups/[id]/members
 * returns id, user_id, role, joined_at, status and an embedded profile, and
 * nothing anywhere counts a member's queries. They were invisible today only
 * because the rotation UI that read them was gated behind DashboardComingSoon;
 * left in the shape, they are «٠ / ٢٥ استفسار» waiting to be re-rendered by
 * whoever ungates it. `RotationEntry` went with them — it had no producer and
 * no consumer at all.
 */
interface Member {
  id: string;
  name: string;
  initials: string;
  role: "admin" | "member";
}

// ── Helpers ──────────────────────────────────────────────────────────────────
// A module-level `card` string stood here, shadowed by a theme-aware `card` in
// both components below and therefore read by nothing.
const sp = { type:"spring" as const, stiffness:120, damping:20 };
const stagger = { hidden:{}, visible:{ transition:{ staggerChildren:0.07 } } };
const fadeUp = { hidden:{ opacity:0, y:16 }, visible:{ opacity:1, y:0, transition:sp } };

function Avatar({ initials, size="md", glow=false, isDark=true }: { initials:string; size?:"sm"|"md"|"lg"; glow?:boolean; isDark?:boolean }) {
  const s = size==="lg"?"w-16 h-16 text-xl":size==="sm"?"w-8 h-8 text-xs":"w-11 h-11 text-sm";
  return (
    <div className={`${s} rounded-full bg-gradient-to-br from-emerald-500/30 to-teal-500/20 flex items-center justify-center font-bold flex-shrink-0 ${isDark?"text-emerald-300 border border-emerald-500/20":"text-emerald-700 border border-emerald-500/30"} ${glow?"shadow-lg shadow-emerald-500/20":""}`}>
      {initials}
    </div>
  );
}



// ── Main Page ────────────────────────────────────────────────────────────────
export default function MyGroupPage() {
  const { isDark } = useTheme();
  const membership = useClientGroupMembership();
  const hasGroup = membership.hasGroup;

  // ── The group, in the three states a read has ──────────────────────────────
  //
  // `groupUnreadable` is the one this page did not have. `getGroupState()` now
  // THROWS in supabase mode instead of answering a failed request with this
  // browser's last known group (groupService.ts), and the `.catch(() =>
  // setGroupData(null))` that stood here turned that throw straight back into
  // «لا توجد مجموعة» — the same false statement one layer up.
  //
  // BEWARE OF ONE MORE LAYER ABOVE THIS ONE, which is not fixed here because
  // it is not this change's file: useClientGroupMembership swallows the same
  // throw back to `readClientGroupState()` (src/hooks/useClientGroupMembership.ts:26),
  // so `hasGroup` can still be true purely because this browser once joined a
  // group — under another account, or before being removed from it. That is
  // reported as a follow-up. What this page can guarantee is that it never
  // DRAWS a group out of local defaults: every figure below comes from the row
  // or is withheld.
  const [groupUnreadable, setGroupUnreadable] = useState(false);
  /**
   * The group's own row-derived facts, or null for "the server says this
   * account is in no group". `capacity` is `groups.max_members`, read from the
   * row rather than assumed to be five; null when the groups list could not be
   * read, and then no seat arithmetic is printed at all.
   */
  const [groupInfo, setGroupInfo] = useState<
    { id: string; name: string; capacity: number | null } | null
  >(null);
  const [membersRead, setMembersRead] = useState<ListRead<Member> | null>(null);
  const [loading, setLoading] = useState(true);
  /** Bumped by «إعادة المحاولة»; the loader below refetches when it changes. */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!hasGroup) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const state = await getGroupState();
        if (cancelled) return;
        if (state.status === "none") {
          setGroupInfo(null);
          setMembersRead(null);
          return;
        }
        const groupId = state.groupId ?? "";
        if (!groupId) {
          // The membership is known and the group is not. Nothing can be read
          // about it, so nothing is claimed about it either.
          setGroupInfo({ id: "", name: state.groupName ?? "", capacity: null });
          setMembersRead(listFailed<Member>());
          return;
        }
        // Members and the group row (for its name and its real
        // max_members) in parallel. Each carries its own outcome now, so the
        // `catch { /* keep empty */ }` that used to wrap both — and rendered a
        // roster that could not be read as a group with no members — is gone
        // rather than merely narrowed.
        const [apiMembers, groups] = await Promise.all([
          getGroupMembers(groupId),
          getGroups(),
        ]);
        if (cancelled) return;
        const matched = groups.ok ? groups.items.find((g) => g.id === groupId) ?? null : null;
        setGroupInfo({
          id: groupId,
          // The row's own name first, then the membership state's. Neither is
          // invented: what is gone is the third fallback, DEFAULT_GROUP.name,
          // which printed «الربع القانونية» as the name of a group nobody had
          // named that.
          name: matched?.name || state.groupName || "",
          capacity: typeof matched?.max_members === "number" ? matched.max_members : null,
        });
        setMembersRead(
          apiMembers.ok
            ? listOk(
                apiMembers.items.map((m) => ({
                  id: m.user_id,
                  name: m.profile?.display_name || m.user_id,
                  initials: (m.profile?.display_name || "--").slice(0, 2),
                  role: m.role === "owner" ? ("admin" as const) : ("member" as const),
                })),
              )
            : listFailed<Member>(),
        );
      } catch (err) {
        if (cancelled) return;
        console.error("[my-group] group state read failed:", err);
        setGroupUnreadable(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [hasGroup, attempt]);

  const retry = useCallback(() => {
    setLoading(true);
    setGroupUnreadable(false);
    setGroupInfo(null);
    setMembersRead(null);
    setAttempt((n) => n + 1);
  }, []);

  // Rotation/payer/billing derivations removed — there is no rotation or billing
  // backend, so those values were pure array-index fiction rendered to real
  // users as "money owed". The billing/rotation UI is gated behind
  // DashboardComingSoon below; only the real membership features remain.
  const membersView = listViewState(loading, membersRead);
  const MEMBERS = itemsOf(membersRead);
  const capacity = groupInfo?.capacity ?? null;
  // `displayGroupName`, not `groupName` — that name belongs to the create
  // modal's input state a few lines above.
  const displayGroupName = groupInfo?.name || membership.groupName || "";
  /**
   * «٣ من ٥ أعضاء», «٣ أعضاء», or null.
   *
   * NULL IS A REAL ANSWER HERE and it is the point of the function. This line
   * used to be `{MEMBERS.length}/{GROUP.maxMembers} أعضاء`, printed in two
   * places, with `maxMembers` coming from a local literal — so a group whose
   * roster could not be read announced «٠/٥ أعضاء»: a membership count of zero
   * and a five-seat plan, neither of which anything had said. The seat half is
   * dropped when the group row could not be read, and the whole line is dropped
   * when the roster could not be.
   */
  const membersLabel = membersView === "ready" || membersView === "empty"
    ? (capacity === null
        ? `${MEMBERS.length.toLocaleString("ar-SA")} أعضاء`
        : `${MEMBERS.length.toLocaleString("ar-SA")}/${capacity.toLocaleString("ar-SA")} أعضاء`)
    : null;
  const card = isDark
    ? "relative rounded-[1.5rem] border border-white/10 bg-white/[0.03] backdrop-blur-md overflow-hidden"
    : "relative rounded-[1.5rem] border border-zinc-200 bg-white shadow-sm overflow-hidden";

  if (loading) {
    return (
      <div className={`p-6 md:p-10 space-y-4 max-w-5xl ${isDark ? "text-white" : "text-zinc-900"}`} dir="rtl">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  // The membership itself could not be read. NOT the «قريباً» screen below:
  // that one is for an account in no group, and a client who is in a group
  // would read that their group is not there.
  if (groupUnreadable) {
    return (
      <div className={`p-6 md:p-10 min-h-[60vh] flex flex-col items-center justify-center gap-4 text-center ${isDark ? "text-white" : "text-zinc-900"}`} dir="rtl">
        <div className={`w-16 h-16 rounded-[1.25rem] flex items-center justify-center ${isDark ? "bg-white/5 border border-white/10" : "bg-rose-50 border border-rose-100"}`}>
          <Warning size={30} weight="duotone" className={isDark ? "text-rose-400" : "text-rose-600"} />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold">تعذّرت قراءة بيانات مجموعتك</h1>
          <p className={`text-sm max-w-sm ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
            لم نتمكن من قراءة عضويتك من الخادم، ولا يمكننا تأكيد ما إذا كنت ضمن مجموعة.
          </p>
        </div>
        <motion.button onClick={retry} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} transition={sp}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-[1rem] border text-sm font-bold transition-colors ${isDark ? "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10" : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 shadow-sm"}`}>
          <ArrowClockwise size={16} weight="bold" />
          إعادة المحاولة
        </motion.button>
      </div>
    );
  }

  // `!groupInfo` covers BOTH "this account is in no group" answers: the hook's
  // (`hasGroup === false`) and the server's (`getGroupState()` returned
  // `status: "none"` while the hook's cached localStorage state still said
  // otherwise). The server's answer wins, which is what stops a stale browser
  // from rendering a group page for a membership that has ended.
  // Owner question ح١٤ (package v3, 11 Dec 2026): «ربعي» is not for sale
  // until its price, benefits and delivery are settled — no prices, no create,
  // no join by code (src/lib/groups/groupsClosed.ts closes the API too).
  if (!groupInfo) {
    return (
      <div className={`p-6 md:p-10 min-h-[60vh] flex flex-col items-center justify-center ${isDark ? "text-white" : "text-zinc-900"}`} dir="rtl">
        <DashboardComingSoon
          title="ربعي — قريباً"
          description="الاشتراك الجماعي «ربعي» غير متاح حالياً: لا يمكن إنشاء مجموعة أو الانضمام إلى مجموعة الآن."
        />
      </div>
    );
  }

  return (
    <div className={`p-6 md:p-10 space-y-6 max-w-5xl ${isDark ? "text-white" : "text-zinc-900"}`} dir="rtl">
      {/* ── Header ── */}
      <motion.div variants={stagger} initial="hidden" animate="visible" className="space-y-6">
        <motion.div variants={fadeUp} className="flex items-start justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-[1rem] bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/20 flex items-center justify-center shadow-sm">
              <UsersThree size={24} className={isDark ? "text-emerald-400" : "text-emerald-600"} weight="duotone" />
            </div>
            <div>
              {/* The group's own name, or the section's. «الربع القانونية» —
                  the DEFAULT_GROUP literal that used to be the last fallback
                  here — is a plan on /pricing, not the name of this client's
                  group, and printing it as an <h1> named a group nobody named. */}
              <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>
                {displayGroupName || "مجموعتي"}
              </h1>
              <div className="flex items-center gap-2 mt-1">
                {/* TWO CLAIMS CAME OFF THIS LINE.
                    «{GROUP.plan}» was DEFAULT_GROUP.plan, the literal string
                    «الربع القانونية», printed as this group's subscription
                    plan — `groups` has no plan column and nothing in this
                    platform grants one.
                    «محامٍ متخصص» was an unconditional gold badge asserting a
                    specialist lawyer is attached to the group. No column, no
                    route and no assignment exists for that either.
                    What is left is the membership line, which is read off the
                    roster and the row's own max_members — and is dropped
                    entirely when either could not be read. */}
                {membersLabel ? (
                  <span className={`text-xs font-medium ${isDark ? "text-emerald-400" : "text-emerald-600"}`}>{membersLabel}</span>
                ) : (
                  <span className={`text-xs font-medium ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>تعذّرت قراءة الأعضاء</span>
                )}
              </div>
            </div>
          </div>
        </motion.div>

        {/* ── ح١٤: «ربعي» قريباً — no billing, no rotation, no new members ── */}
        <motion.div variants={fadeUp}>
          <DashboardComingSoon
            title="ربعي — قريباً"
            description="الاشتراك الجماعي «ربعي» غير متاح حالياً: لا فوترة ولا تناوب، ولا دعوة لأعضاء جدد الآن. أعضاء مجموعتك معروضون أدناه."
          />
        </motion.div>

        {/* ── Members List ── */}
        <motion.div variants={fadeUp} className="space-y-3">
          {/* Header */}
          <div className="flex items-center justify-between">
            <p className={`text-sm font-semibold ${isDark ? "text-white" : "text-zinc-900"}`}>أعضاء المجموعة</p>
            {/* «—», not «٠/٥», when the roster could not be read. A rendered
                zero is the same claim as a rendered 42 — and here it would be
                a claim that a group with members has none. */}
            <div className={`flex items-center gap-1.5 text-xs ${isDark ? "text-zinc-500" : "text-zinc-500"}`}>
              <UsersThree size={13} />
              <span className={`font-mono font-semibold ${isDark ? "text-white" : "text-zinc-800"}`}>
                {membersLabel ?? "—"}
              </span>
            </div>
          </div>

          {/* The roster itself could not be read. Never an empty list here: a
              group always has at least the member reading this page, so «لا
              يوجد أعضاء» would be false on its face — and the list simply
              rendering nothing is the silent version of the same thing. */}
          {membersView === "unreadable" && (
            <div className={`${card} flex flex-col items-start gap-3 p-4`}>
              <p className={`flex items-center gap-2 text-[13px] font-medium ${isDark ? "text-rose-400" : "text-rose-600"}`}>
                <Warning size={16} weight="fill" className="flex-shrink-0" />
                تعذّرت قراءة قائمة أعضاء المجموعة.
              </p>
              <motion.button onClick={retry} whileTap={{ scale: 0.97 }} transition={sp}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${isDark ? "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10" : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"}`}>
                <ArrowClockwise size={13} weight="bold" />
                إعادة المحاولة
              </motion.button>
            </div>
          )}

          {/* Members as a clean vertical list */}
          <div className="space-y-2">
            {MEMBERS.map((m, i) => {
              const isAdmin = m.role === "admin";
              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity:0, x: 12 }} animate={{ opacity:1, x:0 }}
                  transition={{ ...sp, delay: i * 0.06 }}
                  className={`flex items-center gap-4 px-4 py-3 rounded-2xl border transition-colors ${isDark ? "border-white/8 bg-white/[0.025] hover:bg-white/[0.04]" : "border-zinc-200 bg-white hover:bg-zinc-50 shadow-sm"}`}
                >
                  {/* Avatar */}
                  <div className="relative flex-shrink-0">
                    <Avatar initials={m.initials} size="md" isDark={isDark} />
                  </div>

                  {/* Name + role */}
                  <div className="flex-1 min-w-0">
                    <p className={`text-[15px] font-semibold leading-tight truncate ${isDark ? "text-white" : "text-zinc-900"}`}>{m.name}</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {isAdmin ? (
                        <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border font-medium ${isDark ? "bg-amber-500/10 border-amber-500/20 text-amber-400" : "bg-amber-50 border-amber-200 text-amber-600"}`}>
                          <Crown size={9} weight="fill" /> مدير
                        </span>
                      ) : (
                        <span className={`text-[11px] ${isDark ? "text-zinc-600" : "text-zinc-500"}`}>عضو</span>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}

          </div>
        </motion.div>

        {/* Group Stats Row removed — quota/cost/consults were DEFAULT_GROUP
            constants (a quota, a per-head price, a monthly consult), not real group data. */}
      </motion.div>
    </div>
  );
}
