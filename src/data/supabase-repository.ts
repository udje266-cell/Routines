import type { SupabaseClient } from '@supabase/supabase-js';

import {
  addDays, type CategoryCap, type CivilDate, type CycleSettings, type Debt, type IntentRecord, type LoanRecord, type OccurrenceOverride, type Operation,
  type PlannedItem, type RecurringRule, type SavingsGoal, type Wallet, type Profile,
} from '@/domain';

import {
  ConnectionRequiredError, RefusedError, type DebtPaymentInput, type FinanceRepository, type GoalMovementInput, type NewDebt,
  type NewGoal, type LoanOperationInput, type NewIntent, type NewLoan, type NewOperation, type NewPlanned, type NewRecurring, type NewWallet, type OperationPatch, type SettleInput,
} from './repository';

// Lignes brutes de PostgREST, converties explicitement vers les types du domaine.
type Row = Record<string, any>;

function isNetworkError(e: unknown): boolean {
  const msg = String((e as { message?: string })?.message ?? e);
  return /network|fetch|timeout|Failed to fetch|Network request failed/i.test(msg);
}

async function run<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try {
    res = await p;
  } catch (e) {
    // Seule une vraie coupure devient « connexion requise » ; un autre problème n'est pas masqué.
    if (isNetworkError(e)) throw new ConnectionRequiredError(e);
    throw e;
  }
  if (res.error) {
    if (isNetworkError(res.error)) throw new ConnectionRequiredError(res.error);
    const err = res.error as { code?: string; message?: string };
    if (err.code === '22023' || err.code === 'P0002') throw new RefusedError(err.message ?? 'Refusé');
    // Contraintes de la base : un message clair plutôt que « Enregistrement refusé ».
    if (err.code === '23514') throw new RefusedError('Une information est invalide ou trop longue (nom, catégorie ou montant) : corrigez-la puis réessayez.');
    if (err.code === '23503') throw new RefusedError('Ce compte ou cet élément n’existe plus : rouvrez l’écran puis réessayez.');
    if (err.code === 'P0001') throw new RefusedError(err.message ?? 'Refusé');
    if (err.code === '23505') throw new RefusedError('C’est déjà enregistré.');
    if (err.code === '42501') throw new RefusedError('Action non autorisée pour ce compte.');
    if (err.code === 'PGRST301' || err.code === '401' || /JWT|token/i.test(err.message ?? '')) throw new RefusedError('Votre session a expiré : reconnectez-vous.');
    throw res.error;
  }
  return res.data;
}

/** Création sans doublon : avec une clé d'opération, un réessai retrouve la ligne déjà créée. */
async function insertOnce(db: SupabaseClient, table: string, row: Record<string, unknown>, clientKey?: string): Promise<string> {
  if (!clientKey) return (await run(db.from(table).insert(row).select('id').single()) as { id: string }).id;
  try {
    const created = await run(db.from(table).upsert({ ...row, client_key: clientKey }, { onConflict: 'user_id,client_key', ignoreDuplicates: true }).select('id'));
    const id = (created as { id: string }[] | null)?.[0]?.id;
    if (id) return id;
    return (await run(db.from(table).select('id').eq('client_key', clientKey).single()) as { id: string }).id;
  } catch (e) {
    // Serveur pas encore à jour (colonne client_key absente) : création simple.
    const code = (e as { code?: string }).code;
    if (code === 'PGRST204' || code === '42703' || code === '42P10') return (await run(db.from(table).insert(row).select('id').single()) as { id: string }).id;
    throw e;
  }
}

export class SupabaseRepository implements FinanceRepository {
  readonly mode = 'compte' as const;
  constructor(private db: SupabaseClient) {}

  async loadSnapshot(today: CivilDate) {
    const from = addDays(today, -120);
    const [wallets, balances, planned, ops, debts, goals, settings, caps, intents, rules, loans] = await Promise.all([
      run(this.db.from('wallets').select('id,name,kind,everyday').order('created_at')),
      run(this.db.from('wallet_balances').select('wallet_id,balance')),
      run(this.db.from('planned_items').select('*').eq('status', 'prevue').order('due_date')),
      // historique récent + tous les mouvements d'objectifs (pour la progression)
      run(this.db.from('operations').select('*').or(`op_date.gte.${from},goal_id.not.is.null,loan_id.not.is.null`).order('op_date')),
      run(this.db.from('debts').select('*, debt_payments(id, amount, paid_on)').order('created_at')),
      run(this.db.from('goals').select('*').order('created_at')),
      run(this.db.from('user_settings').select('*').maybeSingle()),
      run(this.db.from('category_caps').select('category,cap,pleasure').order('category')),
      run(this.db.from('purchase_intents').select('*').gte('created_on', from).order('created_at', { ascending: false })),
      run(this.db.from('recurring_rules').select('*, recurring_overrides(*)').order('day')),
      run(this.db.from('loans').select('*').order('created_at')),
    ]);
    const st = settings as Row | null;
    const operations = (ops as Row[]).map((o): Operation => ({
      id: o.id, kind: o.kind, walletId: o.wallet_id, toWalletId: o.to_wallet_id ?? undefined, amount: Number(o.amount),
      fee: Number(o.fee), date: o.op_date, label: o.label, category: o.category ?? undefined,
      incomeType: o.income_type ?? undefined, debtId: o.debt_id ?? undefined, goalId: o.goal_id ?? undefined,
      recurring: o.recurring_rule_id ? { ruleId: o.recurring_rule_id, original: o.recurring_original } : undefined,
      loanId: o.loan_id ?? undefined,
      loanInstallment: o.loan_installment ?? null,
      plannedItemId: o.planned_item_id ?? undefined,
    }));
    const bal = new Map((balances as { wallet_id: string; balance: number }[]).map((b) => [b.wallet_id, Number(b.balance)]));
    return {
      today,
      wallets: (wallets as Omit<Wallet, 'balance'>[]).map((w) => ({ ...w, balance: bal.get(w.id) ?? 0 })),
      planned: (planned as Record<string, never>[]).map(
        (p): PlannedItem => ({
          id: p.id, kind: p.kind, label: p.label, amount: Number(p.amount), date: p.due_date,
          walletId: p.wallet_id, toWalletId: p.to_wallet_id ?? undefined, certainty: p.certainty ?? undefined,
          fundedByIncomeId: p.funded_by_income_id ?? undefined, category: p.category ?? undefined, source: p.source ?? undefined,
        }),
      ),
      operations: operations.filter((o) => o.date >= from),
      profile: {
        firstName: st?.first_name ?? undefined, lastName: st?.last_name ?? undefined,
        country: st?.country ?? 'CI', currency: st?.currency ?? 'XOF', avatarPath: st?.avatar_path ?? undefined,
      },
      cycle: {
        startDay: st?.cycle_start_day ?? 1, freeStart: st?.free_start ?? undefined, freeNextStart: st?.free_next_start ?? undefined,
      } satisfies CycleSettings,
      categories: (caps as Row[]).map((c): CategoryCap => ({ category: c.category, cap: Number(c.cap), pleasure: c.pleasure })),
      loans: (loans as Row[]).map((l): LoanRecord => {
        const mine = operations.filter((o) => o.loanId === l.id);
        return {
          id: l.id, label: l.label, lenderType: l.lender_type, principal: Number(l.principal), annualRate: Number(l.annual_rate),
          months: l.months, firstDueDate: l.first_due_date, method: l.method, fees: Number(l.fees),
          insuranceMonthly: Number(l.insurance_monthly), walletId: l.wallet_id, status: l.status,
          paid: mine.filter((o) => (o.loanInstallment ?? 0) >= 1).map((o) => o.loanInstallment!),
          extras: mine.filter((o) => o.loanInstallment === null).map((o) => ({ date: o.date, amount: o.amount })),
          disbursed: mine.some((o) => o.loanInstallment === 0),
        };
      }),
      recurring: (rules as Row[]).map((r): RecurringRule => ({
        id: r.id, label: r.label, kind: r.kind, amount: Number(r.amount), day: r.day, start: r.start_date, end: r.end_date ?? undefined,
        walletId: r.wallet_id, category: r.category ?? undefined,
        overrides: Object.fromEntries((r.recurring_overrides as Row[]).map((o) => [o.original_date, {
          date: o.new_date ?? undefined, amount: o.new_amount != null ? Number(o.new_amount) : undefined, skip: o.skip,
        }])),
        settled: operations.filter((o) => o.recurring?.ruleId === r.id).map((o) => o.recurring!.original),
      })),
      intents: (intents as Row[]).map((i): IntentRecord => ({
        id: i.id, amount: Number(i.amount), category: i.category, walletId: i.wallet_id, date: i.planned_date, status: i.status, createdOn: i.created_on, label: i.label ?? undefined,
      })),
      debts: (debts as Row[]).map((d): Debt => ({
        id: d.id, direction: d.direction, person: d.person, initial: Number(d.initial_amount), dueDate: d.due_date ?? undefined,
        walletId: d.wallet_id ?? undefined, certainty: d.certainty ?? undefined, status: d.status,
        payments: (d.debt_payments as Row[]).map((p) => ({ id: p.id, amount: Number(p.amount), date: p.paid_on })),
      })),
      goals: (goals as Row[]).map((g): SavingsGoal => ({
        id: g.id, name: g.name, target: Number(g.target_amount), date: g.target_date, pocketWalletId: g.pocket_wallet_id,
        fromWalletId: g.from_wallet_id ?? undefined, plannedDay: g.planned_day, status: g.status,
        movements: operations.filter((o) => o.goalId === g.id).map((o) => ({
          id: o.id, date: o.date, amount: o.toWalletId === g.pocket_wallet_id ? o.amount : -o.amount,
        })),
      })),
    };
  }

  async addWallet(w: NewWallet) {
    return insertOnce(this.db, 'wallets', { name: w.name, kind: w.kind, everyday: w.everyday, opening_balance: w.openingBalance }, w.clientKey);
  }

  async addPlanned(p: NewPlanned) {
    await insertOnce(this.db, 'planned_items', {
      kind: p.kind, label: p.label.slice(0, 80), amount: p.amount, due_date: p.date, wallet_id: p.walletId,
      to_wallet_id: p.toWalletId ?? null, certainty: p.kind === 'rentree' ? p.certainty ?? 'attendue' : null,
      funded_by_income_id: p.fundedByIncomeId ?? null, category: p.category ? p.category.slice(0, 40) : null, source: p.source ?? null,
    }, p.clientKey);
  }

  async recordOperation(op: NewOperation) {
    const row = await run(
      this.db.rpc('record_operation', {
        p_client_key: op.clientKey, p_kind: op.kind, p_wallet_id: op.walletId, p_amount: op.amount,
        p_op_date: op.date, p_label: (op.label ?? '').slice(0, 80), p_category: op.category ? op.category.slice(0, 40) : null,
        p_to_wallet_id: op.toWalletId ?? null, p_fee: op.fee ?? 0, p_planned_item_id: op.plannedItemId ?? null,
        p_income_type: op.kind === 'rentree' ? op.incomeType ?? 'principal' : null,
      }),
    );
    return (row as { id?: string } | null)?.id;
  }

  async saveIntent(i: NewIntent) {
    const row = { client_key: i.clientKey, amount: i.amount, category: i.category, wallet_id: i.walletId, planned_date: i.date, status: i.status, remind_on: i.remindOn ?? null };
    const save = (r: Record<string, unknown>) => run(this.db.from('purchase_intents').upsert(r, { onConflict: 'user_id,client_key', ignoreDuplicates: true }));
    try {
      await save(i.label ? { ...row, label: i.label } : row);
    } catch (e) {
      // Colonne « label » pas encore créée sur le serveur : on enregistre sans le nom plutôt que d'échouer.
      const code = (e as { code?: string }).code;
      if (i.label && (code === 'PGRST204' || code === '42703')) await save(row);
      else throw e;
    }
  }

  async addDebt(d: NewDebt) {
    await insertOnce(this.db, 'debts', {
      direction: d.direction, person: d.person, initial_amount: d.initial, due_date: d.dueDate ?? null, wallet_id: d.walletId ?? null,
      certainty: d.direction === 'on_me_doit' ? d.certainty ?? 'incertaine' : null,
    }, d.clientKey);
  }

  async payDebt(p: DebtPaymentInput) {
    await run(this.db.rpc('record_debt_payment', {
      p_client_key: p.clientKey, p_debt_id: p.debtId, p_amount: p.amount, p_wallet_id: p.walletId, p_date: p.date,
    }));
  }

  async cancelDebtPayment(paymentId: string) {
    await run(this.db.rpc('cancel_debt_payment', { p_payment_id: paymentId }));
  }

  async setDebtStatus(debtId: string, status: 'annulee' | 'remise') {
    await run(this.db.from('debts').update({ status }).eq('id', debtId));
  }

  async addGoal(g: NewGoal) {
    await insertOnce(this.db, 'goals', {
      name: g.name, target_amount: g.target, target_date: g.date, pocket_wallet_id: g.pocketWalletId,
      from_wallet_id: g.fromWalletId ?? null, planned_day: g.plannedDay,
    }, g.clientKey);
  }

  async updateGoal(id: string, g: NewGoal) {
    await run(this.db.from('goals').update({
      name: g.name, target_amount: g.target, target_date: g.date, pocket_wallet_id: g.pocketWalletId,
      from_wallet_id: g.fromWalletId ?? null, planned_day: g.plannedDay,
    }).eq('id', id));
  }

  async deleteGoal(id: string) {
    await run(this.db.from('goals').delete().eq('id', id));
  }

  async moveGoal(m: GoalMovementInput) {
    await run(this.db.rpc('record_goal_movement', {
      p_client_key: m.clientKey, p_goal_id: m.goalId, p_wallet_id: m.walletId, p_amount: m.amount, p_date: m.date, p_withdraw: m.withdraw,
    }));
  }

  async saveCycle(c: CycleSettings) {
    await run(this.db.from('user_settings').upsert({
      cycle_start_day: c.startDay, free_start: c.freeStart ?? null, free_next_start: c.freeNextStart ?? null,
    }, { onConflict: 'user_id' }));
  }

  async saveProfile(p: Partial<Profile>) {
    const row: Record<string, unknown> = {};
    if (p.firstName !== undefined) row.first_name = p.firstName.trim().slice(0, 40) || null;
    if (p.lastName !== undefined) row.last_name = p.lastName.trim().slice(0, 40) || null;
    if (p.country) row.country = p.country;
    if (p.currency) row.currency = p.currency;
    if (p.avatarPath !== undefined) row.avatar_path = p.avatarPath || null;
    await run(this.db.from('user_settings').upsert(row, { onConflict: 'user_id' }));
  }

  async setAvatar(localUri: string, mimeType: string) {
    const { data: u, error } = await this.db.auth.getUser();
    if (error && isNetworkError(error)) throw new ConnectionRequiredError(error);
    if (!u.user) throw new RefusedError('Votre session a expiré : reconnectez-vous.');
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    // Nom unique à chaque changement : l'ancienne photo n'est pas resservie depuis un cache.
    const path = `${u.user.id}/profil-${Date.now()}.${ext}`;
    let body: ArrayBuffer;
    try {
      body = await (await fetch(localUri)).arrayBuffer();
    } catch {
      throw new RefusedError('Impossible de lire cette photo.');
    }
    if (body.byteLength > 2 * 1024 * 1024) throw new RefusedError('Photo trop lourde (2 Mo au plus).');
    await run(this.db.storage.from('avatars').upload(path, body, { contentType: mimeType, upsert: true }));
    try {
      await this.saveProfile({ avatarPath: path });
    } catch (e) {
      await this.db.storage.from('avatars').remove([path]); // pas de photo orpheline
      throw e;
    }
    // Les anciennes photos du dossier sont effacées (au mieux : une coupure ici ne bloque pas le changement).
    const files = await this.db.storage.from('avatars').list(u.user.id);
    const old = (files.data ?? []).map((f) => `${u.user!.id}/${f.name}`).filter((x) => x !== path);
    if (old.length) await this.db.storage.from('avatars').remove(old);
    return path;
  }

  async avatarUrl(path: string) {
    const { data } = await this.db.storage.from('avatars').createSignedUrl(path, 3600);
    return data?.signedUrl ?? null;
  }

  async setCategoryCap(c: CategoryCap) {
    await run(this.db.from('category_caps').upsert({ category: c.category, cap: c.cap, pleasure: c.pleasure }, { onConflict: 'user_id,category' }));
  }

  async removeCategoryCap(category: string) {
    await run(this.db.from('category_caps').delete().eq('category', category));
  }

  async updateIntent(id: string, status: 'achete' | 'abandonne' | 'replanifie' | 'en_pause', date?: CivilDate) {
    await run(this.db.from('purchase_intents').update({ status, ...(date ? { planned_date: date } : {}) }).eq('id', id));
  }

  async updateOperation(id: string, p: OperationPatch) {
    await run(this.db.rpc('update_operation', {
      p_id: id, p_amount: p.amount, p_op_date: p.date, p_label: p.label, p_category: p.category ?? null, p_wallet_id: p.walletId,
    }));
  }

  async deleteOperation(id: string) {
    await run(this.db.rpc('delete_operation', { p_id: id }));
  }

  async addRecurring(r: NewRecurring) {
    await insertOnce(this.db, 'recurring_rules', {
      label: r.label, kind: r.kind, amount: r.amount, day: r.day, start_date: r.start, wallet_id: r.walletId, category: r.category ?? null,
    }, r.clientKey);
  }

  async settleOccurrence(x: SettleInput) {
    await run(this.db.rpc('settle_occurrence', {
      p_client_key: x.clientKey, p_rule_id: x.ruleId, p_original: x.original, p_amount: x.amount, p_wallet_id: x.walletId, p_op_date: x.date,
    }));
  }

  async setOccurrence(ruleId: string, original: string, o: OccurrenceOverride | null) {
    if (!o) {
      await run(this.db.from('recurring_overrides').delete().eq('rule_id', ruleId).eq('original_date', original));
      return;
    }
    await run(this.db.from('recurring_overrides').upsert({
      rule_id: ruleId, original_date: original, new_date: o.date ?? null, new_amount: o.amount ?? null, skip: o.skip ?? false,
    }, { onConflict: 'rule_id,original_date' }));
  }

  async splitRecurring(ruleId: string, fromOriginal: string, p: { amount: number; day: number; label: string; walletId: string }) {
    await run(this.db.rpc('split_recurring_rule', {
      p_rule_id: ruleId, p_from_original: fromOriginal, p_amount: p.amount, p_day: p.day, p_label: p.label, p_wallet_id: p.walletId,
    }));
  }

  async updateRecurring(ruleId: string, p: { label: string; amount: number; day: number; walletId: string; category?: string }) {
    await run(this.db.from('recurring_rules').update({
      label: p.label.slice(0, 80), amount: p.amount, day: p.day, wallet_id: p.walletId, category: p.category ? p.category.slice(0, 40) : null,
    }).eq('id', ruleId));
  }

  async deleteRecurring(ruleId: string) {
    await run(this.db.from('recurring_rules').delete().eq('id', ruleId));
  }

  async setDebtCertainty(debtId: string, certainty: 'attendue' | 'incertaine') {
    await run(this.db.from('debts').update({ certainty }).eq('id', debtId));
  }

  async setDebtDate(debtId: string, dueDate: string | null) {
    await run(this.db.from('debts').update({ due_date: dueDate }).eq('id', debtId));
  }

  async stopRecurring(ruleId: string, end: string) {
    await run(this.db.from('recurring_rules').update({ end_date: end }).eq('id', ruleId));
  }

  async reschedulePlanned(id: string, date: string) {
    await run(this.db.from('planned_items').update({ due_date: date }).eq('id', id));
  }

  async deletePlanned(id: string) {
    await run(this.db.from('planned_items').delete().eq('id', id));
  }

  async deleteAccount() {
    // La photo de profil n'est pas reliée au compte par la base : on l'efface d'abord (sinon, on ne supprime rien).
    const { data: u } = await this.db.auth.getUser();
    if (u.user) {
      const files = await run(this.db.storage.from('avatars').list(u.user.id));
      const paths = (files ?? []).map((f) => `${u.user!.id}/${f.name}`);
      if (paths.length) await run(this.db.storage.from('avatars').remove(paths));
    }
    await run(this.db.rpc('delete_my_account'));
  }

  async addLoan(l: NewLoan) {
    return insertOnce(this.db, 'loans', {
      label: l.label, lender_type: l.lenderType, principal: l.principal, annual_rate: l.annualRate, months: l.months,
      first_due_date: l.firstDueDate, method: l.method, fees: l.fees, insurance_monthly: l.insuranceMonthly, wallet_id: l.walletId,
    }, l.clientKey);
  }

  async recordLoanOperation(o: LoanOperationInput) {
    await run(this.db.rpc('record_loan_operation', {
      p_client_key: o.clientKey, p_loan_id: o.loanId, p_installment: o.installment, p_amount: o.amount, p_wallet_id: o.walletId, p_date: o.date,
    }));
  }

  async setLoanStatus(id: string, status: 'en_cours' | 'solde') {
    await run(this.db.from('loans').update({ status }).eq('id', id));
  }
}
