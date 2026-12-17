import { isUuid } from "@/lib/admin/viewAsCore";
import { tasks } from "@/lib/admin/teamControl";
import { noStore, readStaffMfaCaller } from "@/lib/auth/staffMfaRoute";
import { hasVerifiedTotp } from "@/lib/auth/staffMfa";
import { createServiceClient } from "@/lib/supabase/server";

async function handle(task: string | null, ticket: string | null) {
  const c = await readStaffMfaCaller();
  if (!c.ok) return c.response;
  const db = await createServiceClient();
  const { data: row, error } = await db
    .from("team_controls")
    .select("tasks,address")
    .eq("user_id", c.user.id)
    .eq("enabled", true)
    .maybeSingle();
  if (error) return noStore({ error: "تعذّر جلب المهام" }, 503);
  const denied = () => noStore({ error: "المهمة غير متاحة لهذا الحساب." }, 403);
  if (!row || row.address !== c.user.email?.toLowerCase() || !c.user.email_confirmed_at) return denied();
  if (!hasVerifiedTotp(c.user) || c.aal !== "aal2") return noStore({ mfa: true }, 403);
  if (!task) return noStore({ tasks: row.tasks });
  if (!Object.hasOwn(tasks, task) || !row.tasks.includes(task)) return denied();
  const { data, error: failure } = await db.rpc("team_task", {
    p_actor: c.user.id,
    p_task: task,
    p_ticket: ticket,
  });
  if (failure) return noStore({ error: "تعذّر تنفيذ المهمة." }, 503);
  return data === null ? denied() : noStore({ data });
}
export async function GET(request: Request) {
  const task = new URL(request.url).searchParams.get("task");
  if (task === "resolve") return noStore({ error: "طريقة غير متاحة" }, 405);
  return handle(task, null);
}
export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return noStore({}, 415);
  const body = await request.json().catch(() => null);
  if (typeof body?.ticket !== "string" || !isUuid(body.ticket)) return noStore({ error: "طلب غير صالح" }, 400);
  return handle("resolve", body.ticket);
}
