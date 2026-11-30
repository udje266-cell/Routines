import {
  addDays, checkPayment, ruleOccurrences, progressOf, statusAfterPayments,
  type CategoryCap, type CivilDate, type CycleSettings, type IntentRecord, type LoanRecord, type OccurrenceOverride, type RecurringRule, type Debt, type Operation, type PlannedItem, type SavingsGoal, type Wallet, type Profile,
} from '@/domain';

import {
  RefusedError, type DebtPaymentInput, type FinanceRepository, type GoalMovementInput, type NewDebt, type NewGoal,
  type LoanOperationInput, type NewIntent, type NewLoan, type NewOperation, type NewRecurring, type OperationPatch, type SettleInput, type NewPlanned, type NewWallet,
} from './repository';

/**
 * Parcours de découverte : données fictives en mémoire, jamais envoyées au serveur ni mélangées
 * aux données personnelles. Applique les mêmes règles que les fonctions serveur (idempotence, reste dû…).
 */
export class DemoRepository implements FinanceRepository {
  readonly mode = 'demo' as const;
  private wallets: Wallet[] = [];
  private planned: PlannedItem[] = [];
  private ops: Operation[] = [];
  private debts: Debt[] = [];
  private goals: SavingsGoal[] = [];
  private paymentOps = new Map<string, string>(); // règlement → opération
  private intents: IntentRecord[] = [];
  private intentKeys = new Set<string>();
  private cycle: CycleSettings = { startDay: 1 };
  private caps: CategoryCap[] = [];
  private today: CivilDate;
  private rules: RecurringRule[] = [];
  private loans: LoanRecord[] = [];
  private seq = 0;

  constructor(today: CivilDate, seed = true) {
    this.today = today;
    if (!seed) return;
    this.caps = [
      { category: 'Sorties', cap: 25_000, pleasure: true },
      { category: 'Alimentation', cap: 45_000, pleasure: false },
      { category: 'Transport', cap: 20_000, pleasure: false },
    ];
    this.wallets = [
      { id: 'demo-wave', name: 'Wave', kind: 'wave', everyday: true, balance: 160_000 },
      { id: 'demo-om', name: 'Orange Money', kind: 'orange_money', everyday: true, balance: 4_500 },
      { id: 'demo-esp', name: 'Espèces', kind: 'especes', everyday: true, balance: 6_000 },
      { id: 'demo-ep', name: 'Épargne', kind: 'epargne', everyday: false, balance: 15_000 },
    ];
    this.planned = [];
    // Historique fictif du mois : salaire + nombreuses petites sommes reçues et dépensées.
    const start = `${today.slice(0, 8)}01`;
    const day = (n: number) => { const d = addDays(start, n); return d > today ? today : d; };
    this.ops.push({ id: this.id(), kind: 'rentree', walletId: 'demo-wave', amount: 120_000, date: start, label: 'Salaire', incomeType: 'principal' });
    [5_000, 2_000, 10_000, 3_000, 5_000, 7_500, 2_500, 5_000].forEach((a, i) =>
      this.ops.push({ id: this.id(), kind: 'rentree', walletId: 'demo-esp', amount: a, date: day(i + 1), label: 'Petite somme', incomeType: 'petite' }));
    const cats = ['Alimentation', 'Transport', 'Sorties', 'Alimentation', 'Sorties', 'Transport'];
    [3_000, 1_500, 12_000, 2_000, 6_500, 4_000, 15_000, 2_500, 8_000, 3_500, 25_000, 1_000].forEach((a, i) =>
      this.ops.push({ id: this.id(), kind: 'sortie', walletId: 'demo-esp', amount: a, date: day(i), label: cats[i % 6], category: cats[i % 6] }));
    // Deux mois précédents (historique seulement : les soldes actuels ne changent pas), pour que
    // l'analyste ait des tendances à comparer : sorties en forte hausse ce mois-ci, épargne régulière avant.
    for (const back of [2, 1]) {
      const [y, m] = start.split('-').map(Number);
      const k = m - 1 - back;
      const first = `${y + Math.floor(k / 12)}-${String(((k % 12) + 12) % 12 + 1).padStart(2, '0')}-01`;
      const at = (n: number) => addDays(first, n);
      this.ops.push({ id: this.id(), kind: 'rentree', walletId: 'demo-wave', amount: 120_000, date: first, label: 'Salaire', incomeType: 'principal' });
      this.ops.push({ id: this.id(), kind: 'transfert', walletId: 'demo-wave', toWalletId: 'demo-ep', amount: 10_000, date: at(1), label: 'Épargne' });
      this.ops.push({ id: this.id(), kind: 'sortie', walletId: 'demo-wave', amount: 25_000, date: at(12), label: 'Loyer', category: 'Logement' });
      for (let i = 0; i < 6; i++)
        this.ops.push({ id: this.id(), kind: 'rentree', walletId: 'demo-esp', amount: 6_000, date: at(1 + i * 4), label: 'Petite somme', incomeType: 'petite' });
      for (let i = 0; i < 12; i++)
        this.ops.push({ id: this.id(), kind: 'sortie', walletId: 'demo-esp', amount: 2_000, date: at(i * 2), label: 'Alimentation', category: 'Alimentation' });
      for (let i = 0; i < 8; i++)
        this.ops.push({ id: this.id(), kind: 'sortie', walletId: 'demo-esp', amount: 1_000, date: at(i * 3), label: 'Transport', category: 'Transport' });
      this.ops.push({ id: this.id(), kind: 'sortie', walletId: 'demo-esp', amount: 6_000, date: at(5), label: 'Sorties', category: 'Sorties' });
      this.ops.push({ id: this.id(), kind: 'sortie', walletId: 'demo-esp', amount: 6_000, date: at(19), label: 'Sorties', category: 'Sorties' });
    }
    this.intents.push({ id: this.id(), amount: 18_000, category: 'Habillement', walletId: 'demo-wave', date: addDays(today, 1), status: 'en_pause', createdOn: today });
    // Dépenses obligatoires de chaque mois (montants fictifs, ordres de grandeur d'Abidjan).
    const rule = (id: string, label: string, amount: number, day: number, category: string): RecurringRule => ({
      id, label, kind: 'sortie', amount, day, start: today, walletId: 'demo-wave', category, overrides: {}, settled: [],
    });
    this.rules = [
      rule('demo-loyer', 'Loyer', 25_000, Number(addDays(today, 1).slice(8)), 'Logement'),
      rule('demo-cie', 'Électricité (CIE)', 12_000, 20, 'Logement'),
      rule('demo-sodeci', 'Eau (SODECI)', 6_000, 20, 'Logement'),
      rule('demo-internet', 'Internet', 15_000, 5, 'Logement'),
      rule('demo-tontine', 'Tontine', 10_000, 28, 'Famille'),
      // Salaire le 1er de chaque mois (celui de ce mois-ci est déjà reçu).
      { id: 'demo-salaire', label: 'Salaire', kind: 'rentree', amount: 120_000, day: 1, start: `${today.slice(0, 8)}01`, walletId: 'demo-wave',
        overrides: {}, settled: [`${today.slice(0, 8)}01`] },
    ];
    // Crédit fictif : prêt microfinance de 300 000 F sur 10 mois à 22 %.
    this.loans = [{
      id: 'demo-pret', label: 'Prêt microfinance', lenderType: 'microfinance', principal: 300_000, annualRate: 0.22, months: 10,
      firstDueDate: addDays(today, 8), method: 'annuite', fees: 6_000, insuranceMonthly: 500, walletId: 'demo-wave',
      paid: [], extras: [], status: 'en_cours', disbursed: true,
    }];
    this.debts = [
      { id: 'demo-dette', direction: 'je_dois', person: 'Koffi', initial: 20_000, dueDate: addDays(today, 10), walletId: 'demo-wave', status: 'ouverte', payments: [] },
      { id: 'demo-creance', direction: 'on_me_doit', person: 'Mariam', initial: 15_000, status: 'ouverte', certainty: 'incertaine', payments: [] },
    ];
    this.goals = [{
      id: 'demo-fonds', name: 'Fonds d’urgence', target: 255_000, date: addDays(today, 365), pocketWalletId: 'demo-ep',
      fromWalletId: 'demo-wave', plannedDay: 28, status: 'actif', movements: [{ id: 'demo-m0', amount: 15_000, date: addDays(start, -40) }],
    }];
  }

  /** Mêmes règles que le serveur : versements, règlements et crédits depuis un compte du quotidien. */
  private everyday(walletId?: string) {
    if (!this.wallets.find((w) => w.id === walletId)?.everyday) throw new RefusedError('Choisissez un portefeuille du quotidien.');
  }

  private settledPlanned = new Map<string, PlannedItem & { full: boolean }>();

  private id() {
    return `demo-${++this.seq}`;
  }

  private seen(key: string) {
    return this.ops.some((o) => o.id === `op-${key}`);
  }

  private apply(o: Operation) {
    const w = (id?: string) => {
      const x = this.wallets.find((y) => y.id === id);
      if (!x) throw new RefusedError('Ce compte n’existe plus.');
      return x;
    };
    const from = w(o.walletId);
    const to = o.kind === 'transfert' ? w(o.toWalletId) : null;
    if (o.kind === 'rentree') from.balance += o.amount;
    else {
      from.balance -= o.amount + (o.fee ?? 0);
      if (to) to.balance += o.amount;
    }
    this.ops.push(o);
  }

  private unapply(opId: string) {
    const o = this.ops.find((x) => x.id === opId);
    if (!o) return;
    const w = (id?: string) => this.wallets.find((x) => x.id === id)!;
    if (o.kind === 'rentree') w(o.walletId).balance -= o.amount;
    else w(o.walletId).balance += o.amount + (o.fee ?? 0);
    this.ops = this.ops.filter((x) => x !== o);
  }

  async loadSnapshot(today: CivilDate) {
    return {
      today,
      profile: { ...this.profile },
      wallets: this.wallets.map((w) => ({ ...w })),
      planned: this.planned.map((p) => ({ ...p })),
      operations: this.ops.map((o) => ({ ...o })),
      debts: this.debts.map((d) => ({ ...d, payments: [...d.payments] })),
      goals: this.goals.map((g) => ({ ...g, movements: [...g.movements] })),
      categories: this.caps.map((c) => ({ ...c })),
      intents: this.intents.map((i) => ({ ...i })),
      cycle: { ...this.cycle },
      loans: this.loans.map((l) => ({ ...l, paid: [...l.paid], extras: [...l.extras] })),
      recurring: this.rules.map((r) => ({ ...r, overrides: { ...r.overrides }, settled: [...r.settled] })),
    };
  }

  async addWallet(w: NewWallet) {
    const id = this.id();
    this.wallets.push({ id, name: w.name, kind: w.kind, everyday: w.everyday, balance: w.openingBalance });
    return id;
  }

  async addPlanned(p: NewPlanned) {
    this.planned.push({ ...p, id: this.id() });
  }

  async recordOperation(op: NewOperation) {
    if (this.seen(op.clientKey)) return `op-${op.clientKey}`;
    const from = this.wallets.find((x) => x.id === op.walletId);
    if (!from) throw new RefusedError('Portefeuille inconnu');
    if (op.kind !== 'transfert' && !from.everyday) throw new RefusedError('Choisissez un portefeuille du quotidien.');
    const pocket = (id?: string) => this.goals.some((g) => g.status === 'actif' && g.pocketWalletId === id);
    if (op.kind === 'transfert' && (pocket(op.walletId) || pocket(op.toWalletId)))
      throw new RefusedError('Pour l’épargne d’un objectif, utilisez « Ajouter un versement » ou « Retirer ».');
    const planned = op.plannedItemId ? this.planned.find((x) => x.id === op.plannedItemId) : undefined;
    if (planned && planned.kind !== op.kind) throw new RefusedError('L’opération ne correspond pas à l’échéance.');
    this.apply({
      id: `op-${op.clientKey}`, kind: op.kind, walletId: op.walletId, toWalletId: op.toWalletId, amount: op.amount, fee: op.fee,
      date: op.date, label: op.label, category: op.category, incomeType: op.kind === 'rentree' ? op.incomeType ?? 'principal' : undefined,
      plannedItemId: op.plannedItemId,
    });
    if (op.plannedItemId) {
      const p = this.planned.find((x) => x.id === op.plannedItemId);
      if (p) {
        // Gardé pour pouvoir annuler (« je ne l'ai pas reçu ») : l'échéance redevient attendue.
        this.settledPlanned.set(`op-${op.clientKey}`, { ...p, amount: op.amount >= p.amount ? p.amount : op.amount, full: op.amount >= p.amount });
        if (op.amount >= p.amount) this.planned = this.planned.filter((x) => x !== p);
        else p.amount -= op.amount;
      }
    }
    return `op-${op.clientKey}`;
  }

  async saveIntent(i: NewIntent) {
    if (this.intentKeys.has(i.clientKey)) return;
    this.intentKeys.add(i.clientKey);
    this.intents.unshift({ id: this.id(), amount: i.amount, category: i.category, walletId: i.walletId, date: i.date, status: i.status, createdOn: this.today, label: i.label });
  }

  async addDebt(d: NewDebt) {
    this.debts.push({
      id: this.id(), direction: d.direction, person: d.person, initial: d.initial, dueDate: d.dueDate, walletId: d.walletId,
      certainty: d.direction === 'on_me_doit' ? d.certainty ?? 'incertaine' : undefined, status: 'ouverte', payments: [],
    });
  }

  async payDebt(p: DebtPaymentInput) {
    if (this.seen(p.clientKey)) return;
    const d = this.debts.find((x) => x.id === p.debtId);
    if (!d) throw new RefusedError('Dette introuvable');
    if (!this.wallets.find((w) => w.id === p.walletId)?.everyday) throw new RefusedError('Choisissez un portefeuille du quotidien.');
    const err = checkPayment(d, p.amount);
    if (err) throw new RefusedError(err);
    const opId = `op-${p.clientKey}`;
    this.apply({
      id: opId, kind: d.direction === 'je_dois' ? 'sortie' : 'rentree', walletId: p.walletId, amount: p.amount, date: p.date,
      label: d.direction === 'je_dois' ? `Remboursement à ${d.person}` : `Remboursement de ${d.person}`, debtId: d.id,
    });
    const payId = this.id();
    this.paymentOps.set(payId, opId);
    d.payments.push({ id: payId, amount: p.amount, date: p.date });
    d.status = statusAfterPayments(d);
  }

  async cancelDebtPayment(paymentId: string) {
    const d = this.debts.find((x) => x.payments.some((p) => p.id === paymentId));
    if (!d) throw new RefusedError('Règlement introuvable');
    this.unapply(this.paymentOps.get(paymentId)!);
    d.payments = d.payments.filter((p) => p.id !== paymentId);
    d.status = statusAfterPayments(d);
  }

  async setDebtStatus(debtId: string, status: 'annulee' | 'remise') {
    const d = this.debts.find((x) => x.id === debtId);
    if (!d) return;
    if (d.status === 'annulee' || d.status === 'remise') throw new RefusedError('Cette dette est close : créez-en une nouvelle si besoin.');
    if (status === 'annulee' && d.payments.length) throw new RefusedError('Des remboursements existent : annulez-les d’abord, ou choisissez « pardonnée ».');
    d.status = status;
  }

  async addGoal(g: NewGoal) {
    this.goals.push({ ...g, id: this.id(), status: 'actif', movements: [] });
  }

  async updateGoal(id: string, g: NewGoal) {
    const x = this.goals.find((y) => y.id === id);
    if (!x) throw new RefusedError('Objectif introuvable');
    if (g.pocketWalletId !== x.pocketWalletId && x.movements.length) throw new RefusedError('Poche non modifiable : des versements existent.');
    Object.assign(x, g);
  }

  async deleteGoal(id: string) {
    const g = this.goals.find((x) => x.id === id);
    if (g && progressOf(g) !== 0) throw new RefusedError(`Retirez d’abord les ${progressOf(g)} F de cet objectif, puis effacez-le.`);
    this.goals = this.goals.filter((x) => x.id !== id);
  }

  async moveGoal(m: GoalMovementInput) {
    if (this.seen(m.clientKey)) return;
    const g = this.goals.find((x) => x.id === m.goalId);
    if (!g) throw new RefusedError('Objectif introuvable');
    if (!m.withdraw && g.status !== 'actif') throw new RefusedError('Cet objectif n’est plus actif.');
    this.everyday(m.walletId);
    if (m.withdraw && m.amount > progressOf(g)) throw new RefusedError(`Retrait supérieur à l’épargne (${progressOf(g)} F)`);
    const src = this.wallets.find((w) => w.id === m.walletId);
    if (!m.withdraw && src && src.balance < m.amount) throw new RefusedError(`Pas assez d’argent sur ce compte (${src.balance} F disponibles).`);
    this.apply({
      id: `op-${m.clientKey}`, kind: 'transfert', amount: m.amount, date: m.date, goalId: g.id,
      walletId: m.withdraw ? g.pocketWalletId : m.walletId, toWalletId: m.withdraw ? m.walletId : g.pocketWalletId,
      label: `${m.withdraw ? 'Retrait' : 'Épargne'} : ${g.name}`,
    });
    g.movements.push({ id: `op-${m.clientKey}`, amount: m.withdraw ? -m.amount : m.amount, date: m.date });
  }

  async saveCycle(c: CycleSettings) {
    this.cycle = { ...c };
  }

  async setCategoryCap(c: CategoryCap) {
    this.caps = [...this.caps.filter((x) => x.category !== c.category), c].sort((a, b) => a.category.localeCompare(b.category));
  }

  async removeCategoryCap(category: string) {
    this.caps = this.caps.filter((x) => x.category !== category);
  }

  async updateIntent(id: string, status: IntentRecord['status'], date?: CivilDate) {
    const i = this.intents.find((x) => x.id === id);
    if (i) Object.assign(i, { status }, date ? { date } : {});
  }

  private editable(id: string) {
    const o = this.ops.find((x) => x.id === id);
    if (!o) throw new RefusedError('Opération introuvable');
    if (o.debtId) throw new RefusedError('Annulez ce remboursement depuis la dette.');
    return o;
  }

  async updateOperation(id: string, p: OperationPatch) {
    const o = this.editable(id);
    // Comme le serveur : une opération liée se corrige depuis sa dette, son crédit, son objectif ou sa facture.
    if (o.goalId || o.recurring || o.loanId || o.plannedItemId) throw new RefusedError('Opération liée : supprimez-la puis ressaisissez-la si besoin.');
    if (o.kind !== 'transfert') this.everyday(p.walletId);
    this.unapply(id);
    this.apply({ ...o, amount: p.amount, date: p.date, label: p.label, category: p.category, walletId: p.walletId });
  }

  async deleteOperation(id: string) {
    const o = this.editable(id);
    const back = this.settledPlanned.get(id);
    if (back) {
      const { full, ...item } = back;
      const still = this.planned.find((x) => x.id === item.id);
      if (still) still.amount += item.amount;
      else if (full) this.planned.push(item);
      this.settledPlanned.delete(id);
    }
    if (o.goalId) {
      const g = this.goals.find((x) => x.id === o.goalId)!;
      const left = g.movements.filter((m) => m.id !== id).reduce((s, m) => s + m.amount, 0);
      if (left < 0) throw new RefusedError('Suppression impossible : l’épargne deviendrait négative.');
      g.movements = g.movements.filter((m) => m.id !== id);
    }
    if (o.loanId) {
      // Annuler une opération de crédit la retire de l'échéancier (elle redevient due).
      const l = this.loans.find((y) => y.id === o.loanId);
      if (l && o.loanInstallment === 0) l.disbursed = false;
      else if (l && o.loanInstallment === null) l.extras = l.extras.filter((e) => !(e.date === o.date && e.amount === o.amount));
      else if (l) l.paid = l.paid.filter((n) => n !== o.loanInstallment);
    }
    if (o.recurring) {
      const r = this.rules.find((y) => y.id === o.recurring!.ruleId);
      if (r) r.settled = r.settled.filter((d) => d !== o.recurring!.original);
    }
    this.unapply(id);
  }

  async addRecurring(r: NewRecurring) {
    this.everyday(r.walletId);
    this.rules.push({ ...r, id: this.id(), overrides: {}, settled: [] });
  }

  async settleOccurrence(x: SettleInput) {
    if (this.seen(x.clientKey)) return;
    const r = this.rules.find((y) => y.id === x.ruleId);
    if (!r) throw new RefusedError('Dépense mensuelle introuvable');
    if (r.settled.includes(x.original)) throw new RefusedError('Cette échéance est déjà réglée.');
    if (!ruleOccurrences(r, x.original, x.original).some((o) => o.original === x.original))
      throw new RefusedError('Cette date n’est pas une échéance de la dépense mensuelle.');
    this.everyday(x.walletId);
    this.apply({
      id: `op-${x.clientKey}`, kind: r.kind, walletId: x.walletId, amount: x.amount, date: x.date, label: r.label, category: r.category,
      incomeType: r.kind === 'rentree' ? 'principal' : undefined, recurring: { ruleId: r.id, original: x.original },
    });
    r.settled.push(x.original);
  }

  async setOccurrence(ruleId: string, original: CivilDate, o: OccurrenceOverride | null) {
    const r = this.rules.find((y) => y.id === ruleId);
    if (!r) return;
    if (o) r.overrides[original] = o;
    else delete r.overrides[original];
  }

  async splitRecurring(ruleId: string, fromOriginal: CivilDate, p: { amount: number; day: number; label: string; walletId: string }) {
    const r = this.rules.find((y) => y.id === ruleId);
    if (!r) return;
    if (r.settled.some((d) => d >= fromOriginal)) throw new RefusedError('Une échéance à partir de cette date est déjà réglée : modifiez à partir de la suivante.');
    if (fromOriginal <= r.start) return void Object.assign(r, p);
    const moved = Object.fromEntries(Object.entries(r.overrides).filter(([d]) => d >= fromOriginal));
    for (const d of Object.keys(moved)) delete r.overrides[d];
    this.rules.push({ ...r, ...p, id: this.id(), start: fromOriginal, overrides: moved, settled: [] });
    r.end = addDays(fromOriginal, -1);
  }

  async updateRecurring(ruleId: string, p: { label: string; amount: number; day: number; walletId: string; category?: string }) {
    const r = this.rules.find((y) => y.id === ruleId);
    if (!r) return;
    this.everyday(p.walletId);
    if (p.day !== r.day && r.settled.length) throw new RefusedError('Des mois sont déjà payés : changez le jour à partir du prochain mois.');
    Object.assign(r, p);
  }

  async deleteRecurring(ruleId: string) {
    this.rules = this.rules.filter((y) => y.id !== ruleId);
  }

  private profile: Profile = { firstName: 'Awa', country: 'CI', currency: 'XOF' };

  async saveProfile(p: Partial<Profile>) {
    this.profile = { ...this.profile, ...p };
  }

  async setAvatar(localUri: string) {
    this.profile.avatarPath = localUri;
    return localUri;
  }

  async avatarUrl(path: string) {
    return path;
  }

  async setDebtCertainty(debtId: string, certainty: 'attendue' | 'incertaine') {
    const d = this.debts.find((x) => x.id === debtId);
    if (d) d.certainty = certainty;
  }

  async setDebtDate(debtId: string, dueDate: CivilDate | null) {
    const d = this.debts.find((x) => x.id === debtId);
    if (d) d.dueDate = dueDate ?? undefined;
  }

  async stopRecurring(ruleId: string, end: CivilDate) {
    const r = this.rules.find((y) => y.id === ruleId);
    if (r) r.end = end;
  }

  async reschedulePlanned(id: string, date: CivilDate) {
    const p = this.planned.find((x) => x.id === id);
    if (p) p.date = date;
  }

  async deletePlanned(id: string) {
    if (this.ops.some((o) => o.plannedItemId === id)) throw new RefusedError('Un paiement est lié à cette échéance : annulez-le d’abord (« Je ne l’ai pas reçu »).');
    this.planned = this.planned.filter((p) => p.id !== id);
  }

  async deleteAccount() {
    throw new RefusedError('La découverte n’a pas de compte : quittez-la simplement.');
  }

  async addLoan(l: NewLoan) {
    if (!this.wallets.find((w) => w.id === l.walletId)?.everyday) throw new RefusedError('Choisissez un portefeuille du quotidien.');
    const id = this.id();
    this.loans.push({ ...l, id, paid: [], extras: [], status: 'en_cours', disbursed: false });
    return id;
  }

  async recordLoanOperation(o: LoanOperationInput) {
    if (this.seen(o.clientKey)) return;
    const l = this.loans.find((x) => x.id === o.loanId);
    if (!l) throw new RefusedError('Crédit introuvable');
    if (l.status === 'solde') throw new RefusedError('Ce crédit est déjà soldé.');
    this.everyday(o.walletId);
    if (o.installment && o.installment > l.months) throw new RefusedError('Échéance inexistante.');
    const early = l.extras.reduce((s, e) => s + e.amount, 0);
    if (o.installment === null && early + o.amount > l.principal)
      throw new RefusedError(`Remboursement anticipé supérieur au reste emprunté (${l.principal - early} F).`);
    if (o.installment === 0 && (l.disbursed || o.amount !== l.principal - l.fees))
      throw new RefusedError(`Le déblocage correspond au montant emprunté moins les frais (${l.principal - l.fees} F).`);
    if (o.installment && l.paid.includes(o.installment)) throw new RefusedError('Cette échéance est déjà enregistrée.');
    this.apply({
      id: `op-${o.clientKey}`, kind: o.installment === 0 ? 'rentree' : 'sortie', walletId: o.walletId, amount: o.amount, date: o.date,
      label: `${o.installment === 0 ? 'Déblocage' : o.installment === null ? 'Remboursement anticipé' : 'Échéance'} : ${l.label}`,
      category: 'Crédit', loanId: l.id, loanInstallment: o.installment,
    });
    if (o.installment === 0) l.disbursed = true;
    else if (o.installment === null) l.extras.push({ date: o.date, amount: o.amount });
    else l.paid.push(o.installment);
  }

  async setLoanStatus(id: string, status: 'en_cours' | 'solde') {
    const l = this.loans.find((x) => x.id === id);
    if (l) l.status = status;
  }
}
