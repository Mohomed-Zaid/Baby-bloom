-- Migration 70: Connect Bank Accounts <-> POS/Sales Invoices <-> Supplier Payments <-> Bank Book & Bank Reconciliation
-- Safe to re-run (idempotent).
--
-- What this migration connects:
--   1. Backfills bank_accounts.ledger_account_id from chart_of_accounts when NULL.
--   2. Updates public.post_invoice_payment_internal(uuid) so every posted invoice/customer
--      payment (cash, bank_transfer, card, cleared cheque) posts a balanced GL journal entry:
--        Dr Bank GL Account (via bank_accounts.ledger_account_id) or Cash GL Account
--        Cr Accounts Receivable (or Sales Revenue fallback)
--   3. Updates public.post_purchase_payment_internal(uuid) so every posted supplier payment
--      (cash, bank, cleared cheque) posts a balanced GL journal entry:
--        Dr Accounts Payable
--        Cr Bank GL Account (via bank_accounts.ledger_account_id) or Cash GL Account
--   4. Backfills balanced GL journal entries for any already-posted invoice_payments and
--      purchase_payments that do not yet have a corresponding journal_entries row, so
--      Cash Book, Bank Book, General Ledger, and Bank Reconciliation immediately reflect them.

-- ============================================================================
-- 1. Backfill missing bank_accounts.ledger_account_id
-- ============================================================================
do $$
declare
  v_ba record;
  v_bank_coa uuid;
begin
  for v_ba in
    select id, company_id
    from public.bank_accounts
    where ledger_account_id is null
      and deleted_at is null
  loop
    begin
      v_bank_coa := public.resolve_account(
        v_ba.company_id,
        array['1020', '1030', '1300'],
        array['%bank%']
      );
      update public.bank_accounts
      set ledger_account_id = v_bank_coa,
          updated_at = now()
      where id = v_ba.id;
    exception when others then
      raise notice 'Could not auto-link bank account % to COA: %', v_ba.id, sqlerrm;
    end;
  end loop;
end $$;

-- ============================================================================
-- 2. Helper: resolve settlement GL account for cash / bank / card / cheque
-- ============================================================================
create or replace function public.resolve_payment_gl_account(
  p_company_id uuid,
  p_payment_method text,
  p_bank_account_id uuid default null
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_coa_id uuid;
begin
  if lower(coalesce(p_payment_method, 'cash')) = 'cash' then
    return public.resolve_account(
      p_company_id,
      array['1000', '1010'],
      array['%cash in hand%', '%cash%']
    );
  end if;

  -- Non-cash (bank, bank_transfer, card, cheque): prefer explicit bank_account_id's ledger_account_id
  if p_bank_account_id is not null then
    select ba.ledger_account_id into v_coa_id
    from public.bank_accounts ba
    where ba.id = p_bank_account_id
      and ba.company_id = p_company_id
      and ba.deleted_at is null;
    if v_coa_id is not null then
      return v_coa_id;
    end if;
  end if;

  -- Next prefer the company's default active bank account
  select ba.ledger_account_id into v_coa_id
  from public.bank_accounts ba
  where ba.company_id = p_company_id
    and ba.is_active = true
    and ba.deleted_at is null
    and ba.ledger_account_id is not null
  order by ba.is_default desc, ba.created_at asc
  limit 1;
  if v_coa_id is not null then
    return v_coa_id;
  end if;

  -- Fallback: resolve Bank GL account directly from chart_of_accounts
  return public.resolve_account(
    p_company_id,
    array['1020', '1030', '1300'],
    array['%bank%']
  );
end;
$$;

revoke all on function public.resolve_payment_gl_account(uuid, text, uuid) from public, anon, authenticated;

-- ============================================================================
-- 3. Update post_invoice_payment_internal to post GL Journal Entries (Bank/Cash Book + Bank Recon)
-- ============================================================================
create or replace function public.post_invoice_payment_internal(p_payment_id uuid)
returns public.invoice_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.invoice_payments%rowtype;
  v_debit_acc uuid;
  v_credit_acc uuid;
  v_je_id uuid;
  v_je_num text;
  v_inv_num text;
  v_narration text;
begin
  select * into pay from public.invoice_payments where id = p_payment_id for update;
  if not found then
    raise exception 'Invoice payment not found';
  end if;
  if pay.status = 'posted' then
    return pay;
  end if;
  if pay.status <> 'draft' then
    raise exception 'Only draft invoice payments can be posted';
  end if;
  if pay.payment_method = 'cheque' and pay.clearing_status <> 'cleared' then
    raise exception 'Cheque payment remains pending until verified by the finance module';
  end if;

  insert into public.customer_ledger_entries(
    company_id, branch_id, customer_id, entry_date, entry_type,
    reference_type, reference_id, reference_number, debit_amount, credit_amount, notes, created_by
  ) values (
    pay.company_id, pay.branch_id, pay.customer_id, pay.payment_date,
    'payment'::public.customer_ledger_entry_type,
    'invoice_payment', pay.id, pay.payment_number, 0, pay.amount, pay.notes, auth.uid()
  );

  -- Post balanced GL journal entry so Cash Book, Bank Book, GL, and Bank Reconciliation stay in sync
  if pay.amount > 0 and not exists (
    select 1 from public.journal_entries
    where company_id = pay.company_id
      and reference_type = 'customer_payment'
      and reference_id = pay.id
  ) then
    v_debit_acc := public.resolve_payment_gl_account(pay.company_id, pay.payment_method::text, pay.bank_account_id);
    begin
      v_credit_acc := public.resolve_account(pay.company_id, array['1100', '1200'], array['%receivable%', '%debtor%']);
    exception when others then
      v_credit_acc := public.resolve_account(pay.company_id, array['4000'], array['%sales%', '%revenue%']);
    end;

    if pay.invoice_id is not null then
      select invoice_number into v_inv_num from public.sales_invoices where id = pay.invoice_id;
    end if;

    v_je_num := public.next_document_number(pay.company_id, pay.branch_id, 'journal');
    v_narration := 'Customer payment ' || pay.payment_number ||
      coalesce(' (' || upper(pay.payment_method::text) || ')', '') ||
      coalesce(' for Invoice ' || v_inv_num, '') ||
      coalesce(' - ' || nullif(btrim(pay.card_reference), ''), '') ||
      coalesce(' - ' || nullif(btrim(pay.notes), ''), '');

    insert into public.journal_entries(
      company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
      description, status, total_debit, total_credit, posted_at, posted_by, created_by
    ) values (
      pay.company_id, pay.branch_id, v_je_num, pay.payment_date, 'customer_payment', pay.id,
      v_narration, 'posted', pay.amount, pay.amount, now(), auth.uid(), auth.uid()
    ) returning id into v_je_id;

    insert into public.journal_entry_lines(
      company_id, journal_entry_id, account_id, debit, credit, description, partner_type, partner_id
    ) values
      (pay.company_id, v_je_id, v_debit_acc, pay.amount, 0, v_narration, 'customer', pay.customer_id),
      (pay.company_id, v_je_id, v_credit_acc, 0, pay.amount, v_narration, 'customer', pay.customer_id);
  end if;

  perform set_config('app.sales_payment_workflow', 'on', true);
  update public.invoice_payments
  set status = 'posted', posted_at = now(), posted_by = auth.uid()
  where id = pay.id
  returning * into pay;

  return pay;
end;
$$;

revoke all on function public.post_invoice_payment_internal(uuid) from public, anon, authenticated;

-- ============================================================================
-- 4. Update post_purchase_payment_internal to post GL Journal Entries (Bank/Cash Book + Bank Recon)
-- ============================================================================
create or replace function public.post_purchase_payment_internal(p_payment_id uuid)
returns public.purchase_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.purchase_payments%rowtype;
  v_debit_acc uuid;
  v_credit_acc uuid;
  v_je_id uuid;
  v_je_num text;
  v_pur_num text;
  v_narration text;
begin
  select * into pay from public.purchase_payments where id = p_payment_id for update;
  if not found then
    raise exception 'Supplier payment not found';
  end if;
  if pay.status = 'posted' then
    return pay;
  end if;
  if pay.status <> 'draft' then
    raise exception 'Only draft supplier payments can be posted';
  end if;
  if pay.payment_method = 'cheque' and pay.clearing_status <> 'cleared' then
    raise exception 'Cheque payment remains pending until verified by the finance module';
  end if;

  insert into public.vendor_ledger_entries(
    company_id, branch_id, vendor_id, entry_date, entry_type,
    reference_type, reference_id, reference_number, debit_amount, credit_amount, notes, created_by
  ) values (
    pay.company_id, pay.branch_id, pay.vendor_id, pay.payment_date,
    case when pay.purchase_id is null then 'supplier_advance'::public.vendor_ledger_entry_type else 'payment'::public.vendor_ledger_entry_type end,
    'purchase_payment', pay.id, pay.payment_number, pay.amount, 0, pay.notes, auth.uid()
  );

  -- Post balanced GL journal entry so Cash Book, Bank Book, GL, and Bank Reconciliation stay in sync
  if pay.amount > 0 and not exists (
    select 1 from public.journal_entries
    where company_id = pay.company_id
      and reference_type = 'supplier_payment'
      and reference_id = pay.id
  ) then
    v_debit_acc := public.resolve_account(pay.company_id, array['2000', '2100'], array['%payable%', '%creditor%']);
    v_credit_acc := public.resolve_payment_gl_account(pay.company_id, pay.payment_method::text, pay.bank_account_id);

    if pay.purchase_id is not null then
      select purchase_number into v_pur_num from public.purchases where id = pay.purchase_id;
    end if;

    v_je_num := public.next_document_number(pay.company_id, pay.branch_id, 'journal');
    v_narration := 'Supplier payment ' || pay.payment_number ||
      coalesce(' (' || upper(pay.payment_method::text) || ')', '') ||
      coalesce(' for Bill ' || v_pur_num, '') ||
      coalesce(' - ' || nullif(btrim(pay.reference_number), ''), '') ||
      coalesce(' - ' || nullif(btrim(pay.notes), ''), '');

    insert into public.journal_entries(
      company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
      description, status, total_debit, total_credit, posted_at, posted_by, created_by
    ) values (
      pay.company_id, pay.branch_id, v_je_num, pay.payment_date, 'supplier_payment', pay.id,
      v_narration, 'posted', pay.amount, pay.amount, now(), auth.uid(), auth.uid()
    ) returning id into v_je_id;

    insert into public.journal_entry_lines(
      company_id, journal_entry_id, account_id, debit, credit, description, partner_type, partner_id
    ) values
      (pay.company_id, v_je_id, v_debit_acc, pay.amount, 0, v_narration, 'vendor', pay.vendor_id),
      (pay.company_id, v_je_id, v_credit_acc, 0, pay.amount, v_narration, 'vendor', pay.vendor_id);
  end if;

  perform set_config('app.purchase_payment_workflow', 'on', true);
  update public.purchase_payments
  set status = 'posted', posted_at = now(), posted_by = auth.uid()
  where id = pay.id
  returning * into pay;

  return pay;
end;
$$;

revoke all on function public.post_purchase_payment_internal(uuid) from public, anon, authenticated;

-- ============================================================================
-- 5. Backfill GL journal entries for already-posted invoice_payments & purchase_payments
-- ============================================================================
do $$
declare
  v_ip record;
  v_pp record;
  v_debit_acc uuid;
  v_credit_acc uuid;
  v_je_id uuid;
  v_je_num text;
  v_narration text;
begin
  -- Backfill posted invoice_payments missing a journal_entries row
  for v_ip in
    select ip.*, si.invoice_number
    from public.invoice_payments ip
    left join public.sales_invoices si on si.id = ip.invoice_id
    where ip.status = 'posted'
      and ip.amount > 0
      and not exists (
        select 1 from public.journal_entries je
        where je.company_id = ip.company_id
          and je.reference_type = 'customer_payment'
          and je.reference_id = ip.id
      )
    order by ip.payment_date asc, ip.created_at asc
  loop
    begin
      v_debit_acc := public.resolve_payment_gl_account(v_ip.company_id, v_ip.payment_method::text, v_ip.bank_account_id);
      begin
        v_credit_acc := public.resolve_account(v_ip.company_id, array['1100', '1200'], array['%receivable%', '%debtor%']);
      exception when others then
        v_credit_acc := public.resolve_account(v_ip.company_id, array['4000'], array['%sales%', '%revenue%']);
      end;

      v_je_num := 'JV-CP-' || left(replace(v_ip.id::text, '-', ''), 8);
      v_narration := 'Customer payment ' || v_ip.payment_number ||
        coalesce(' (' || upper(v_ip.payment_method::text) || ')', '') ||
        coalesce(' for Invoice ' || v_ip.invoice_number, '');

      insert into public.journal_entries(
        company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
        description, status, total_debit, total_credit, posted_at, posted_by, created_by
      ) values (
        v_ip.company_id, v_ip.branch_id, v_je_num, v_ip.payment_date, 'customer_payment', v_ip.id,
        v_narration, 'posted', v_ip.amount, v_ip.amount, coalesce(v_ip.posted_at, now()), v_ip.posted_by, v_ip.created_by
      ) returning id into v_je_id;

      insert into public.journal_entry_lines(
        company_id, journal_entry_id, account_id, debit, credit, description, partner_type, partner_id
      ) values
        (v_ip.company_id, v_je_id, v_debit_acc, v_ip.amount, 0, v_narration, 'customer', v_ip.customer_id),
        (v_ip.company_id, v_je_id, v_credit_acc, 0, v_ip.amount, v_narration, 'customer', v_ip.customer_id);
    exception when others then
      raise notice 'Skipped backfill for invoice_payment %: %', v_ip.id, sqlerrm;
    end;
  end loop;

  -- Backfill posted purchase_payments missing a journal_entries row
  for v_pp in
    select pp.*, p.purchase_number
    from public.purchase_payments pp
    left join public.purchases p on p.id = pp.purchase_id
    where pp.status = 'posted'
      and pp.amount > 0
      and not exists (
        select 1 from public.journal_entries je
        where je.company_id = pp.company_id
          and je.reference_type = 'supplier_payment'
          and je.reference_id = pp.id
      )
    order by pp.payment_date asc, pp.created_at asc
  loop
    begin
      v_debit_acc := public.resolve_account(v_pp.company_id, array['2000', '2100'], array['%payable%', '%creditor%']);
      v_credit_acc := public.resolve_payment_gl_account(v_pp.company_id, v_pp.payment_method::text, v_pp.bank_account_id);

      v_je_num := 'JV-SP-' || left(replace(v_pp.id::text, '-', ''), 8);
      v_narration := 'Supplier payment ' || v_pp.payment_number ||
        coalesce(' (' || upper(v_pp.payment_method::text) || ')', '') ||
        coalesce(' for Bill ' || v_pp.purchase_number, '');

      insert into public.journal_entries(
        company_id, branch_id, entry_number, entry_date, reference_type, reference_id,
        description, status, total_debit, total_credit, posted_at, posted_by, created_by
      ) values (
        v_pp.company_id, v_pp.branch_id, v_je_num, v_pp.payment_date, 'supplier_payment', v_pp.id,
        v_narration, 'posted', v_pp.amount, v_pp.amount, coalesce(v_pp.posted_at, now()), v_pp.posted_by, v_pp.created_by
      ) returning id into v_je_id;

      insert into public.journal_entry_lines(
        company_id, journal_entry_id, account_id, debit, credit, description, partner_type, partner_id
      ) values
        (v_pp.company_id, v_je_id, v_debit_acc, v_pp.amount, 0, v_narration, 'vendor', v_pp.vendor_id),
        (v_pp.company_id, v_je_id, v_credit_acc, 0, v_pp.amount, v_narration, 'vendor', v_pp.vendor_id);
    exception when others then
      raise notice 'Skipped backfill for purchase_payment %: %', v_pp.id, sqlerrm;
    end;
  end loop;
end $$;
