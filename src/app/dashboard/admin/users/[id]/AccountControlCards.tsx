"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Prohibit } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { fullAccountTypeLabelAr } from "@/lib/admin/accountTypeConvert";
import { ADMIN_BAN_ACTION_AR } from "@/lib/auth/accountBan";
import TargetedGrants from "../../offers/_components/TargetedGrants";
import DeleteAndBanDialog from "../DeleteAndBanDialog";
import AccountHistoryCard from "./AccountHistoryCard";
import ActivityLabelCard from "./ActivityLabelCard";
import StaffRoleCard from "./StaffRoleCard";

/**
 * What release 30 adds to the account's page (owner v9 OWN15-02, 16 Dec 2026)
 * so that it is the one place for an account: the activity label, grants and
 * offers for this account, the single history, its role in the team, and the
 * permanent deletion with a ban. Everything else the owner asked for was
 * already on the page. Each part follows the permission its route asks for.
 */
export default function AccountControlCards({ account, onChanged }: { account: { id: string; display_name: string | null; user_type: string; account_kind?: string | null }; onChanged: () => void }) {
  const { staffRole } = useUser();
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [banOpen, setBanOpen] = useState(false);
  const card = "rounded-2xl border border-white/[0.06] bg-zinc-900/60";
  const superAdmin = staffRole === "super_admin";
  const isStaff = account.user_type === "admin";
  const name = account.display_name?.trim() || "بدون اسم";
  const changed = () => {
    setVersion((v) => v + 1);
    onChanged();
  };

  return (
    <div className="space-y-5">
      <ActivityLabelCard userId={account.id} card={card} />
      {/* a staff account receives no grants (the server refuses it too) */}
      {isStaff ? null : <TargetedGrants account={{ id: account.id, name }} onGranted={changed} />}
      <AccountHistoryCard userId={account.id} card={card} version={version} />
      {superAdmin ? <StaffRoleCard userId={account.id} isStaff={isStaff} typeLabel={fullAccountTypeLabelAr(account.user_type, account.account_kind)} card={card} onChanged={changed} /> : null}
      {superAdmin && !isStaff ? (
        <section className={`${card} flex flex-wrap items-center justify-between gap-3 p-5`} aria-label="حذف الحساب نهائيًا">
          <p className="min-w-0 text-[12px] leading-6 text-zinc-400">حذف الحساب نهائيًا ومنع التسجيل ببياناته مرة أخرى. يلزم سبب وعبارة تأكيد، ولا يمكن التراجع عن الحذف.</p>
          <button type="button" onClick={() => setBanOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-2 text-[12px] font-bold text-red-400 hover:bg-red-500/20">
            <Prohibit size={14} aria-hidden /> {ADMIN_BAN_ACTION_AR}
          </button>
        </section>
      ) : null}
      {banOpen ? (
        <DeleteAndBanDialog userId={account.id} userLabel={name} onClose={() => setBanOpen(false)} onAnswered={() => {}} onDone={() => router.push("/dashboard/admin/users")} />
      ) : null}
    </div>
  );
}
