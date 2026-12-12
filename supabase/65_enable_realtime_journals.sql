-- Migration 65: Enable Supabase Realtime for Journal Entries & Debit/Credit Notes
-- Idempotent: safely adds journal_entries, journal_entry_lines, and debit_credit_notes
-- to the supabase_realtime publication if not already present.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'journal_entries'
    ) then
      alter publication supabase_realtime add table public.journal_entries;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'journal_entry_lines'
    ) then
      alter publication supabase_realtime add table public.journal_entry_lines;
    end if;

    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'debit_credit_notes'
    ) then
      alter publication supabase_realtime add table public.debit_credit_notes;
    end if;
  end if;
end $$;
