import type { AmortizationMethod, CategoryCap, Certainty, LenderType, CivilDate, CycleSettings, OccurrenceOverride, DebtDirection, Francs, PlannedItem, Profile, Snapshot, WalletKind } from '@/domain';

export interface NewWallet {
  /** Clé d'opération : un réessai après coupure ne crée rien en double. */
  clientKey?: string;
  name: string;
  kind: WalletKind;
  everyday: boolean;
  openingBalance: Francs;
}

export type NewPlanned = Omit<PlannedItem, 'id'> & { clientKey?: string };

export interface NewOperation {
  /** Clé stable de l'intention d'écriture : la même clé ne crée jamais deux opérations. */
  clientKey: string;
  kind: 'sortie' | 'rentree' | 'transfert';
  walletId: string;
  toWalletId?: string;
  amount: Francs;
  fee?: Francs;
  date: CivilDate;
  label: string;
  category?: string;
  plannedItemId?: string;
  incomeType?: 'principal' | 'petite';
}

export interface NewDebt {
  /** Clé d'opération : un réessai après coupure ne crée rien en double. */
  clientKey?: string;
  direction: DebtDirection;
  person: string;
  initial: Francs;
  dueDate?: CivilDate;
  walletId?: string;
  certainty?: Certainty;
}

export interface NewGoal {
  /** Clé d'opération : un réessai après coupure ne crée rien en double. */
  clientKey?: string;
  name: string;
  target: Francs;
  date: CivilDate;
  pocketWalletId: string;
  fromWalletId?: string;
  plannedDay: number;
}

export interface DebtPaymentInput {
  clientKey: string;
  debtId: string;
  amount: Francs;
  walletId: string;
  date: CivilDate;
}

export interface GoalMovementInput {
  clientKey: string;
  goalId: string;
  walletId: string;
  amount: Francs;
  date: CivilDate;
  withdraw: boolean;
}

export interface NewIntent {
  clientKey: string;
  amount: Francs;
  category: string;
  walletId: string;
  date: CivilDate;
  status: 'en_pause' | 'abandonne' | 'replanifie';
  remindOn?: CivilDate;
  /** Ce que l'on voulait acheter (facultatif). */
  label?: string;
}

/** Erreur réseau : le serveur ne répond pas, la connexion est requise. */
export class ConnectionRequiredError extends Error {
  constructor(cause?: unknown) {
    super('Connexion requise');
    this.cause = cause;
  }
}

/** Écriture refusée par une règle métier (ex. paiement supérieur au reste) : message affichable. */
/** Refus clair (règle métier) ; les montants du message sont mis en forme (« 10000 F » → « 10 000 F ») et la phrase commence par une majuscule. */
export class RefusedError extends Error {
  constructor(message: string) {
    const m = message.replace(/(\d{4,}) F/g, (_, n: string) => `${n.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0F`);
    super(m.charAt(0).toUpperCase() + m.slice(1));
  }
}

export interface FinanceRepository {
  readonly mode: 'demo' | 'compte';
  loadSnapshot(today: CivilDate): Promise<Snapshot>;
  /** Crée le compte et renvoie son identifiant. */
  addWallet(w: NewWallet): Promise<string>;
  addPlanned(p: NewPlanned): Promise<void>;
  /** Renvoie l'identifiant de l'opération (pour proposer « Annuler » juste après). */
  recordOperation(op: NewOperation): Promise<string | void>;
  saveIntent(i: NewIntent): Promise<void>;
  addDebt(d: NewDebt): Promise<void>;
  /** Remboursement atomique : une opération + un règlement ; refuse un montant supérieur au reste. */
  payDebt(p: DebtPaymentInput): Promise<void>;
  cancelDebtPayment(paymentId: string): Promise<void>;
  setDebtStatus(debtId: string, status: 'annulee' | 'remise'): Promise<void>;
  addGoal(g: NewGoal): Promise<void>;
  /** Modifier un objectif (la poche ne change plus une fois des versements faits). */
  updateGoal(id: string, g: NewGoal): Promise<void>;
  /** Effacer un objectif : l'argent déjà mis de côté reste sur le compte d'épargne. */
  deleteGoal(id: string): Promise<void>;
  /** Versement ou retrait réel : transfert atomique entre le quotidien et la poche d'épargne. */
  moveGoal(m: GoalMovementInput): Promise<void>;
  saveCycle(c: CycleSettings): Promise<void>;
  /** Crée ou met à jour le plafond d'une catégorie. */
  setCategoryCap(c: CategoryCap): Promise<void>;
  removeCategoryCap(category: string): Promise<void>;
  /** Achat en pause : reprise (replanifié à une date), achat effectué ou abandon. */
  updateIntent(id: string, status: 'achete' | 'abandonne' | 'replanifie' | 'en_pause', date?: CivilDate): Promise<void>;
  updateOperation(id: string, patch: OperationPatch): Promise<void>;
  deleteOperation(id: string): Promise<void>;
  addRecurring(r: NewRecurring): Promise<void>;
  /** Marque une occurrence payée (ou reçue) : une seule opération par occurrence. */
  settleOccurrence(s: SettleInput): Promise<void>;
  /** Modifie une seule occurrence (null = retire l'exception). */
  setOccurrence(ruleId: string, original: CivilDate, o: OccurrenceOverride | null): Promise<void>;
  /** Modifie cette occurrence et les suivantes. */
  splitRecurring(ruleId: string, fromOriginal: CivilDate, p: { amount: Francs; day: number; label: string; walletId: string }): Promise<void>;
  /** Arrête la dépense mensuelle après une date (dernière occurrence incluse). */
  stopRecurring(ruleId: string, end: CivilDate): Promise<void>;
  /** Date de remboursement (ou d'encaissement) d'une dette ; null = sans date. */
  setDebtDate(debtId: string, dueDate: CivilDate | null): Promise<void>;
  /** Ce qu'on me doit : sûr (compté dans les calculs à sa date) ou pas sûr. */
  setDebtCertainty(debtId: string, certainty: 'attendue' | 'incertaine'): Promise<void>;
  /** Prénom, nom, pays, devise. */
  saveProfile(p: Partial<Profile>): Promise<void>;
  /** Photo de profil choisie dans la galerie (fichier local) ; renvoie le chemin enregistré. */
  setAvatar(localUri: string, mimeType: string): Promise<string>;
  /** Adresse temporaire pour afficher la photo (null si aucune). */
  avatarUrl(path: string): Promise<string | null>;
  /** Modifier une dépense (ou un revenu) mensuel en entier : nom, montant, jour, compte, catégorie. */
  updateRecurring(ruleId: string, p: { label: string; amount: Francs; day: number; walletId: string; category?: string }): Promise<void>;
  /** Supprimer une dépense mensuelle (les paiements déjà faits restent dans l'historique). */
  deleteRecurring(ruleId: string): Promise<void>;
  /** Replanifie une échéance ponctuelle ou une rentrée en retard. */
  reschedulePlanned(id: string, date: CivilDate): Promise<void>;
  /** Supprime une chose prévue saisie à la main (à payer plus tard, argent attendu). */
  deletePlanned(id: string): Promise<void>;
  /** Supprime définitivement le compte et toutes ses données. */
  deleteAccount(): Promise<void>;
  /** Crée le crédit et renvoie son identifiant. */
  addLoan(l: NewLoan): Promise<string>;
  /** Déblocage (installment 0), échéance n, ou remboursement anticipé (installment null). Atomique et idempotent. */
  recordLoanOperation(o: LoanOperationInput): Promise<void>;
  setLoanStatus(id: string, status: 'en_cours' | 'solde'): Promise<void>;
}

export interface NewLoan {
  /** Clé d'opération : un réessai après coupure ne crée rien en double. */
  clientKey?: string;
  label: string;
  lenderType: LenderType;
  principal: Francs;
  annualRate: number;
  months: number;
  firstDueDate: CivilDate;
  method: AmortizationMethod;
  fees: Francs;
  insuranceMonthly: Francs;
  walletId: string;
}

export interface LoanOperationInput {
  clientKey: string;
  loanId: string;
  installment: number | null;
  amount: Francs;
  walletId: string;
  date: CivilDate;
}

export interface NewRecurring {
  /** Clé d'opération : un réessai après coupure ne crée rien en double. */
  clientKey?: string;
  label: string;
  kind: 'sortie' | 'rentree';
  amount: Francs;
  day: number;
  start: CivilDate;
  walletId: string;
  category?: string;
}

export interface SettleInput {
  clientKey: string;
  ruleId: string;
  original: CivilDate;
  amount: Francs;
  walletId: string;
  date: CivilDate;
}

export interface OperationPatch {
  amount: Francs;
  date: CivilDate;
  label: string;
  category?: string;
  walletId: string;
}
