import { Aide } from '@/components/aide';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button, C, Card, HeroChip, SummaryCard, Choice, Field, Label, Pill, Screen, Status } from '@/components/ui';
import { AmountField, DateField, DayOfMonthField } from '@/components/inputs';
import { useFinance } from '@/data/finance-context';
import { useWrite } from '@/data/use-write';
import { confirmAction } from '@/lib/confirm';
import {
  addDays, adviseSavings, formatDateCourt, formatDateFr, formatFcfa, formatMoneyLong, goalRemaining, goalSchedule, incomeStats, parseFcfa, progressOf,
  currentCycle, monthEndOutlook, monthPlan, upcomingEssentials, type SavingsGoal, type Snapshot,
} from '@/domain';

function advice(snap: Snapshot) {
  const st = incomeStats(snap.operations ?? [], snap.today, currentCycle(snap).start);
  const essentials = upcomingEssentials(snap);
  const a = adviseSavings({
    today: snap.today, income: st.mainMonthly, smallIncome: st.smallMonthly, essentials,
    goals: (snap.goals ?? []).filter((g) => g.status === 'actif').map((g) => ({ id: g.id, name: g.name, target: g.target, saved: progressOf(g), date: g.date })),
  });
  return { a, st, essentials };
}

export default function Epargne() {
  const { snapshot } = useFinance();
  const [adding, setAdding] = useState(false);
  if (!snapshot) return <Screen title="Épargne"><Label muted>Chargement…</Label></Screen>;

  const pockets = snapshot.wallets.filter((w) => !w.everyday);
  const goals = snapshot.goals ?? [];
  const saved = pockets.reduce((s, w) => s + w.balance, 0);
  const { a, st, essentials } = advice(snapshot);
  // Ce que le budget du mois permet vraiment (même calcul que l'accueil : factures, dettes, vie courante gardées).
  const plan = monthPlan(snapshot);
  const thisMonth = plan.budget.goals.possible + plan.budget.save;
  // En fin de mois (3 derniers jours) : ce qui reste vraiment ; avant : une prévision.
  const outlook = monthEndOutlook(snapshot);
  const endOfMonth = (Date.parse(outlook.end) - Date.parse(snapshot.today)) / 86_400_000 <= 2;
  const capacity = Math.max(0, Math.min(a.recommended, plan.budget.capacity));

  return (
    <Screen title="Épargne" help={<Aide k="epargne" size={26} />}>
      <SummaryCard label="Mis de côté" amount={formatMoneyLong(saved)} tone="menthe">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <HeroChip icon="flag-outline" text={`${goals.filter((g) => g.status === 'actif').length} objectif${goals.filter((g) => g.status === 'actif').length > 1 ? 's' : ''}`} />
          {thisMonth > 0 ? <HeroChip icon="calendar-outline" text={`${formatFcfa(thisMonth)} ce mois-ci`} /> : null}
        </View>
      </SummaryCard>
      {goals.map((g) => <GoalCard key={g.id} goal={g} capacity={capacity} />)}

      {pockets.length === 0 ? (
        <Card tone="attention">
          <Status tone="attention">Créez d’abord un compte Épargne pour y mettre votre argent de côté.</Status>
          <Button label="Créer mon compte Épargne" onPress={() => router.push({ pathname: '/ajouter', params: { type: 'portefeuille' } })} />
        </Card>
      ) : adding ? (
        <NewGoalForm onDone={() => setAdding(false)} defaults={a.addedDefaultGoal} />
      ) : (
        <Button variant={goals.length ? 'secondaire' : 'primaire'} icon="add" label={goals.length ? 'Nouvel objectif' : 'Créer mon coussin de sécurité'} onPress={() => setAdding(true)} />
      )}

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="bulb-outline" size={22} color={C.violet} />
          <Text style={{ fontSize: 17, fontWeight: '700', color: C.texte, flex: 1 }}>Combien mettre de côté ?</Text>
        </View>
        {(() => {
          // Ce qui reste vraiment, une fois gardé l'argent du début du mois prochain (et la vie courante d'ici la fin du mois).
          const have = Math.max(0, outlook.endBalance);
          const keep = outlook.earlyNext.total;
          const free = have - keep - (endOfMonth ? 0 : plan.living);
          const intro = endOfMonth ? `Il vous reste aujourd’hui ${formatFcfa(have)}.` : `D’après vos prévisions, vous aurez ${formatFcfa(have)} à la fin du mois.`;
          const keepTxt = keep > 0 ? ` Il faut en garder ${formatFcfa(keep)} pour le début du mois prochain (${outlook.earlyNext.items.slice(0, 2).map((x) => x.label).join(', ')}).` : '';
          const livingTxt = !endOfMonth && plan.living > 0 ? ` Votre vie courante d’ici là est estimée à ${formatFcfa(plan.living)}.` : '';
          return free <= 0 ? (
            <Status tone="risque">
              {intro}{keepTxt}{livingTxt} Il vous manquera {formatFcfa(-free)} : pas d’épargne possible ce mois-ci. Reportez vos versements et gardez cet argent.
            </Status>
          ) : (
            <Label>
              {intro}{keepTxt}{livingTxt} Il vous restera donc {formatFcfa(free)} de libre : vous pouvez mettre de côté{' '}
              <Text style={{ fontWeight: '800' }}>{formatFcfa(Math.min(thisMonth, free))}</Text>{endOfMonth ? ' maintenant' : ' ce mois-ci'}.
            </Label>
          );
        })()}
        {plan.budget.goals.possible < plan.budget.goals.planned ? (
          <Status tone="attention">
            {plan.budget.goals.possible === 0
              ? `Versements en pause ce mois-ci : il ne vous resterait pas assez (prévu : ${formatFcfa(plan.budget.goals.planned)}).`
              : `Versement ramené à ${formatFcfa(plan.budget.goals.possible)} au lieu de ${formatFcfa(plan.budget.goals.planned)} : c’est ce que votre fin de mois permet.`}
          </Status>
        ) : null}
        <Label muted>Repère : viser {formatFcfa(a.recommended)} par mois quand c’est possible, et au moins {formatFcfa(a.minimum)} les mois difficiles.</Label>
        {st.smallMonthly ? (
          <Label>{plan.budget.shortage
            ? 'Ce mois-ci, gardez vos petites sommes pour payer vos factures : l’argent manque déjà.'
            : `Astuce : à chaque petite somme reçue, mettez-en une part de côté tout de suite (jusqu’à ${Math.round(a.smallIncomeRule.rate * 100)} %).`}</Label>
        ) : null}
        <Label muted>Déjà de côté en tout : {formatFcfa(saved)}. Calcul fait sur vos revenus récents et {formatFcfa(essentials)} de factures sur 30 jours.</Label>
      </Card>
    </Screen>
  );
}

function NewGoalForm({ onDone, defaults, goal }: { onDone: () => void; defaults: { name: string; target: number; date: string } | null; goal?: SavingsGoal }) {
  const { snapshot } = useFinance();
  const pockets = (snapshot?.wallets ?? []).filter((w) => !w.everyday);
  const everyday = (snapshot?.wallets ?? []).filter((w) => w.everyday);
  const [name, setName] = useState(goal?.name ?? defaults?.name ?? '');
  const [target, setTarget] = useState(goal ? String(goal.target) : defaults ? String(defaults.target) : '');
  const [date, setDate] = useState(goal?.date ?? defaults?.date ?? addDays(snapshot!.today, 180));
  const [day, setDay] = useState(String(goal?.plannedDay ?? 28));
  const [pocket, setPocket] = useState(goal?.pocketWalletId ?? pockets[0]?.id ?? '');
  const [from, setFrom] = useState(goal ? goal.fromWalletId ?? '' : everyday[0]?.id ?? '');
  const pocketLocked = !!goal && goal.movements.length > 0;
  const { run, busy, error, setError } = useWrite('objectif');

  async function save() {
    const value = parseFcfa(target);
    const d = Number(day);
    if (!name.trim() || !value) return setError('Nom et somme cible requis.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Choisissez une date.');
    if (!(d >= 1 && d <= 31)) return setError('Jour de versement entre 1 et 31.');
    const g = { name: name.trim(), target: value, date, pocketWalletId: pocket, fromWalletId: from || undefined, plannedDay: d };
    if (await run((repo, clientKey) => (goal ? repo.updateGoal(goal.id, g) : repo.addGoal({ ...g, clientKey })), g)) onDone();
  }

  return (
    <Card>
      <Field label="Pour quoi ?" icon="flag-outline" value={name} onChangeText={setName} placeholder="Ex. Coussin de sécurité, moto, mariage" />
      <AmountField label="Combien voulez-vous avoir ?" value={parseFcfa(target)} onChange={(v) => setTarget(v === null ? '' : String(v))} />
      <DateField label="À atteindre pour le" value={date} onChange={setDate} today={snapshot!.today} min={snapshot!.today} />
      <DayOfMonthField label="Mettre de côté le" value={Number(day) || 28} onChange={(d) => setDay(String(d))} />
      {goal ? <Text style={{ fontSize: 18, fontWeight: '800', color: C.texte }}>Modifier l’objectif</Text> : null}
      {pocketLocked ? null : <Choice label="Rangé sur" value={pocket} onChange={setPocket} options={pockets.map((w) => ({ value: w.id, label: w.name }))} />}
      <Choice label="Pris sur" value={from} onChange={setFrom} options={everyday.map((w) => ({ value: w.id, label: w.name }))} />
      {error ? <Status tone="risque">{error}</Status> : null}
      <Button label="Enregistrer" disabled={busy} onPress={() => void save()} />
      <Button label="Fermer" variant="lien" onPress={onDone} />
    </Card>
  );
}

function GoalCard({ goal, capacity }: { goal: SavingsGoal; capacity: number }) {
  const { snapshot } = useFinance();
  const everyday = (snapshot?.wallets ?? []).filter((w) => w.everyday);
  const [open, setOpen] = useState<null | 'verser' | 'retirer'>(null);
  const [editing, setEditing] = useState(false);
  const del = useWrite('objectif-suppr');
  const [amount, setAmount] = useState<number | null>(null);
  const [walletId, setWalletId] = useState(goal.fromWalletId ?? everyday[0]?.id ?? '');
  const mv = useWrite('objectif-mvt');
  const progress = progressOf(goal);
  const pct = Math.min(100, Math.round((progress / goal.target) * 100));
  const schedule = goalSchedule(goal, snapshot!.today, capacity || undefined);
  const next0 = schedule.installments[0];
  // Ce mois-ci, le versement est ramené à ce que le budget permet (réparti entre les objectifs au prorata).
  const b = snapshot ? monthPlan(snapshot).budget : null;
  const ratio = b && b.goals.planned > 0 ? b.goals.possible / b.goals.planned : 1;
  const inMonth = next0 && next0.date.slice(0, 7) === snapshot!.today.slice(0, 7);
  const next = next0 && inMonth && ratio < 1 ? { ...next0, amount: Math.floor(next0.amount * ratio), reduced: true } : next0 ? { ...next0, reduced: false } : null;

  const move = () =>
    amount && open && mv.run((repo, clientKey) => repo.moveGoal({ clientKey, goalId: goal.id, walletId, amount, date: snapshot!.today, withdraw: open === 'retirer' }))
      .then((ok) => { if (ok) { setAmount(null); setOpen(null); } });

  // Un objectif qui contient de l'argent se vide d'abord (« Retirer »), sinon l'épargne perdrait son lien.
  const remove = () => progress > 0
    ? del.setError(`Retirez d’abord les ${formatFcfa(progress)} de « ${goal.name} » (bouton « Retirer de l’argent »), puis effacez-le.`)
    : confirmAction('Effacer cet objectif ?', `« ${goal.name} » sera effacé, ainsi que ses versements prévus.`, 'Effacer',
      () => { void del.run((r) => r.deleteGoal(goal.id)); });

  if (editing) return <NewGoalForm goal={goal} defaults={null} onDone={() => setEditing(false)} />;

  return (
    <>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.mentheClair, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialCommunityIcons name="piggy-bank-outline" size={28} color={C.texte} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 19, fontWeight: '800', color: C.texte }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{goal.name}{goal.status === 'abandonne' ? ' · arrêté' : ''}</Text>
            <Text style={{ fontSize: 15, color: C.texte }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatFcfa(progress)} sur {formatFcfa(goal.target)}</Text>
          </View>
        </View>
        <View accessible accessibilityRole="progressbar" accessibilityLabel={`${goal.name} : ${pct} %`}
          accessibilityValue={{ min: 0, max: 100, now: pct }} style={{ height: 14, borderRadius: 7, backgroundColor: C.violetClair }}>
          <View style={{ width: `${pct}%`, height: 14, borderRadius: 7, backgroundColor: C.mentheVif }} />
        </View>
        {goalRemaining(goal) === 0 ? <Status tone="ok">Objectif atteint, bravo !</Status> : null}
        {del.error ? <Status tone="risque">{del.error}</Status> : null}
        <View style={{ flexDirection: 'row', gap: 20, justifyContent: 'flex-end' }}>
          <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel={`Modifier l’objectif ${goal.name}`} hitSlop={10}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }}>
            <Ionicons name="create-outline" size={18} color={C.violet} />
            <Text style={{ color: C.violet, fontWeight: '700', fontSize: 15 }}>Modifier</Text>
          </Pressable>
          <Pressable onPress={() => void remove()} disabled={del.busy} accessibilityRole="button" accessibilityLabel={`Effacer l’objectif ${goal.name}`} hitSlop={10}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }}>
            <Ionicons name="trash-outline" size={18} color={C.risque} />
            <Text style={{ color: C.risque, fontWeight: '700', fontSize: 15 }}>Effacer</Text>
          </Pressable>
        </View>
        {schedule.suggestedDate ? (
          <Status tone="attention">À ce rythme ({formatFcfa(schedule.perInstallment)} par mois), vous l’atteindrez le {formatDateFr(schedule.suggestedDate)}.</Status>
        ) : null}
      </Card>

      {next ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.violetClair, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="calendar-outline" size={24} color={C.texte} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: C.texte }}>Prochain versement</Text>
              <Text style={{ fontSize: 16, color: C.texte }}>{formatDateCourt(next.date)}</Text>
              <Pill>{formatMoneyLong(next.amount)}</Pill>
              {next.reduced ? <Text style={{ fontSize: 14, color: C.attention }}>Ajusté à votre budget ce mois-ci (prévu : {formatFcfa(next0!.amount)})</Text> : null}
            </View>
          </View>
        </Card>
      ) : null}

      {open ? (
        <Card>
          <AmountField label={open === 'verser' ? 'Combien mettez-vous de côté ?' : 'Combien retirez-vous ?'} value={amount} onChange={setAmount} autoFocus
            hint={open === 'retirer' ? `Vous avez ${formatFcfa(progress)} sur cet objectif.` : undefined} />
          <Choice label={open === 'verser' ? 'Depuis le compte' : 'Vers le compte'} value={walletId} onChange={setWalletId} options={everyday.map((w) => ({ value: w.id, label: w.name }))} />
          {mv.error ? <Status tone="risque">{mv.error}</Status> : null}
          <Button label="Enregistrer" disabled={mv.busy || !amount} onPress={move} />
          <Button label="Fermer" variant="lien" onPress={() => setOpen(null)} />
        </Card>
      ) : (
        <>
          <Button label="Ajouter un versement" hint={`Pour ${goal.name}`} onPress={() => { setAmount(next?.amount ?? null); setOpen('verser'); }} />
          {progress > 0 ? (
            <Pressable onPress={() => setOpen('retirer')} accessibilityRole="button" accessibilityLabel={`Retirer de l’argent de ${goal.name}`}
              style={{ alignItems: 'center', justifyContent: 'center', minHeight: 44 }}>
              <Text style={{ color: C.violet, fontWeight: '600', fontSize: 15 }}>Retirer de l’argent</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </>
  );
}
