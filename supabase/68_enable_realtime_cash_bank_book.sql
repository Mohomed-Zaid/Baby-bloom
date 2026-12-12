-- Migration 68: Enable Supabase Realtime for Cash & Bank Book Subledger tables
do $$
declare
  v_tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_tbl in array array[
      'journal_entries',
      'journal_entry_lines',
      'income_and_expense_entries',
      'purchase_payments',
      'invoice_payments',
      'bank_accounts',
      'cheques'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_tbl);
      end if;
    end loop;
  end if;
end $$;
