-- R1-2, R3-4. Apply the existing firm case scope and the task editor contract.
begin;
drop policy if exists "tasks updatable by owner firm or assignee" on public.tasks;
create policy "tasks updatable by owner firm or assignee" on public.tasks
  for update to authenticated using (owner_user_id = auth.uid() or assignee_user_id = auth.uid())
  with check (owner_user_id = auth.uid() or assignee_user_id = auth.uid());

create or replace function public.check_task_assignee_changes()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and old.owner_user_id is distinct from auth.uid()
     and old.assignee_user_id = auth.uid() then
    if (to_jsonb(new) - array['status','completed_at','updated_at'])
       is distinct from (to_jsonb(old) - array['status','completed_at','updated_at']) then
      raise exception 'Task details are changed by the owner only' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      new.completed_at := case when new.status = 'done' then now() else null end;
    else
      new.completed_at := old.completed_at;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.check_task_assignee_changes() from public, anon, authenticated;
drop trigger if exists trg_check_task_assignee_changes on public.tasks;
create trigger trg_check_task_assignee_changes before update on public.tasks
  for each row execute function public.check_task_assignee_changes();

-- The independent SELECT policy on task_steps still follows parent visibility.
drop policy if exists "task steps writable with their task" on public.task_steps;
create policy "task steps writable with their task" on public.task_steps
  for all to authenticated using (exists (
    select 1 from public.tasks t where t.id = task_steps.task_id
      and auth.uid() in (t.owner_user_id, t.assignee_user_id)
  )) with check (exists (
    select 1 from public.tasks t where t.id = task_steps.task_id
      and auth.uid() in (t.owner_user_id, t.assignee_user_id)
  ));

-- Preserve standalone rows, direct ownership/assignment and the configurable Q112 rule.

drop policy if exists "tasks finance case scope" on public.tasks;
create policy "tasks finance case scope" on public.tasks as restrictive
  for select to authenticated using (
    case_request_id is null or firm_id is null or owner_user_id = auth.uid()
    or assignee_user_id = auth.uid() or public.is_admin()
    or not public.firm_case_finance_member(firm_id) or public.firm_case_assigned(case_request_id)
  );

drop policy if exists "hearings finance case scope" on public.hearings;
create policy "hearings finance case scope" on public.hearings as restrictive
  for select to authenticated using (
    case_request_id is null or firm_id is null or owner_user_id = auth.uid()
    or assignee_user_id = auth.uid() or public.is_admin()
    or not public.firm_case_finance_member(firm_id) or public.firm_case_assigned(case_request_id)
  );
commit;
