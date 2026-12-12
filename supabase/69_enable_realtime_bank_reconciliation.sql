-- Migration 69: Enable Supabase Realtime for Bank Reconciliation tables
do $$
declare
  v_tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_tbl in array array[
      'bank_statements',
      'bank_statement_lines',
      'bank_accounts',
      'journal_entries',
      'journal_entry_lines'
    ] loop
      if to_regclass(format('public.%I', v_tbl)) is not null
         and not exists (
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
