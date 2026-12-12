-- Migration 67: Enable Supabase Realtime for Direct Income & Expense Vouchers
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'income_and_expense_entries'
     )
  then
    alter publication supabase_realtime add table public.income_and_expense_entries;
  end if;
end $$;
