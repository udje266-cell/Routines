import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Field, Label, Screen, Status, Title } from '@/components/ui';
import { AmountField, DateField, DayOfMonthField, TileChoice } from '@/components/inputs';
import { useFinance } from '@/data/finance-context';
import { useWrite } from '@/data/use-write';
import { CATEGORY_TILES, categoryLabel, walletIcon } from '@/lib/categories';
import { confirmAction } from '@/lib/confirm';
import {
  addDays, formatDateFr, formatFcfa, monthlyFixedTotal, parseFcfa, ruleOccurrences,
  type RecurringOccurrence, type RecurringRule,
} from '@/domain';

export default function DepensesMensuelles() {
  const { snapshot } = useFinance();
  if (!snapshot) return <Screen><Title>Dépenses du mois</Title></Screen>;
  const rules = (snapshot.recurring ?? []).filter((r) => !r.end || r.end >= snapshot.today);
  const stopped = (snapshot.recurring ?? []).filter((r) => r.end && r.end < snapshot.today);
  const total = monthlyFixedTotal(rules, snapshot.today);
  const income = rules.filter((r) => r.kind === 'rentree').reduce((s, r) => s + r.amount, 0);

  return (
    <Screen>
      <Title>Dépenses du mois</Title>
      <Card tone="ok">
        <Label muted>Dépenses obligatoires chaque mois</Label>
        <Title>{formatFcfa(total)}</Title>
        {income ? <Label>Revenus mensuels enregistrés : {formatFcfa(income)} · reste après charges fixes : {formatFcfa(income - total)}</Label> : null}
        <Label muted>Elles entrent automatiquement dans la prévision, le simulateur d’achat et l’épargne recommandée.</Label>
      </Card>
      <Button label="Ajouter une dépense mensuelle" onPress={() => router.push({ pathname: '/ajouter', params: { type: 'mensuelle' } })} />
      {rules.length === 0 ? <Label muted>Ajoutez votre loyer, l’électricité (CIE), l’eau (SODECI), internet, la tontine, la scolarité…</Label> : null}
      {rules.map((r) => <RuleCard key={r.id} rule={r} />)}
      {stopped.length ? <Label muted>Arrêtées : {stopped.map((r) => r.label).join(', ')}</Label> : null}
    </Screen>
  );
}

function RuleCard({ rule }: { rule: RecurringRule }) {
  const { snapshot } = useFinance();
  const today = snapshot!.today;
  const w = useWrite('mensuelle');
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(rule.label);
  const [amount, setAmount] = useState<number | null>(rule.amount);
  const [day, setDay] = useState(rule.day);
  const [walletId, setWalletId] = useState(rule.walletId);
  const [category, setCategory] = useState(rule.category ?? 'Logement');
  const everyday = snapshot!.wallets.filter((x) => x.everyday);
  const wallet = snapshot!.wallets.find((x) => x.id === rule.walletId)?.name ?? '';
  // Occurrences : la dernière non réglée du mois passé (si en retard) puis les trois prochaines.
  const occ = ruleOccurrences(rule, addDays(today, -31), addDays(today, 100)).filter((o) => !o.settled || o.date >= today).slice(0, 4);
  const lastSettled = [...rule.settled].sort().pop();
  const next = ruleOccurrences(rule, addDays(today, -31), addDays(today, 400)).find((o) => !o.settled && (!lastSettled || o.original > lastSettled));

  async function save() {
    if (!label.trim()) return w.setError('Donnez-lui un nom.');
    if (!amount || amount <= 0) return w.setError('Indiquez le montant.');
    const p = { label: label.trim(), amount, day, walletId, category: rule.kind === 'sortie' ? category : undefined };
    // Changer le jour alors que des mois sont déjà payés : on repart du prochain mois non payé (les mois payés ne bougent pas).
    const split = day !== rule.day && rule.settled.length > 0 && next;
    const ok = await w.run((r) => (split ? r.splitRecurring(rule.id, next!.original, p) : r.updateRecurring(rule.id, p)), p);
    if (ok) setEditing(false);
  }

  const remove = () => rule.settled.length
    ? confirmAction(`Arrêter « ${rule.label} » ?`, 'Plus rien ne sera prévu après aujourd’hui. Les paiements déjà faits restent dans votre historique.', 'Arrêter',
      () => { void w.run((r) => r.stopRecurring(rule.id, addDays(today, -1) < rule.start ? rule.start : addDays(today, -1))); })
    : confirmAction(`Supprimer « ${rule.label} » ?`, 'Elle disparaît du calendrier et des calculs.', 'Supprimer',
      () => { void w.run((r) => r.deleteRecurring(rule.id)); });

  return (
    <Card>
      <Label>{rule.label} · {rule.kind === 'rentree' ? '+' : '−'}{formatFcfa(rule.amount)} le {rule.day} de chaque mois</Label>
      <Label muted>{wallet}{rule.category ? ` · ${categoryLabel(rule.category)}` : ''}{rule.day > 28 ? ' · ramené au dernier jour des mois courts' : ''}</Label>
      {occ.map((o) => <OccurrenceRow key={o.original} rule={rule} occ={o} payable={!o.settled && (o.date <= today || o.original === next?.original)} />)}
      {w.error ? <Status tone="risque">{w.error}</Status> : null}
      {editing ? (
        <>
          <Field label="Nom" value={label} onChangeText={setLabel} />
          <AmountField label="Montant chaque mois" value={amount} onChange={setAmount} />
          <DayOfMonthField label={rule.kind === 'sortie' ? 'À payer le' : 'Reçu le'} value={day} onChange={setDay} />
          <TileChoice label="Compte" rowIcon="wallet-outline" value={walletId} onChange={setWalletId}
            options={everyday.map((x) => ({ value: x.id, label: x.name, icon: walletIcon(x.kind) }))} />
          {rule.kind === 'sortie' ? <TileChoice label="Catégorie" rowIcon="pricetag-outline" value={category} onChange={setCategory} options={CATEGORY_TILES} /> : null}
          <Label muted>
            {day !== rule.day && rule.settled.length && next
              ? `Le nouveau jour s’applique à partir du ${formatDateFr(next.date)} ; les mois déjà payés ne changent pas.`
              : 'Le changement s’applique à tous les mois à venir. Les paiements déjà faits gardent leur montant.'}
          </Label>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Enregistrer" disabled={w.busy} onPress={() => void save()} /></View>
            <View style={{ flex: 1 }}><Button variant="secondaire" label="Fermer" onPress={() => setEditing(false)} /></View>
          </View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Button variant="secondaire" icon="create-outline" label="Modifier" onPress={() => setEditing(true)} /></View>
          <View style={{ flex: 1 }}>
            <Button variant="secondaire" icon="trash-outline" label={rule.settled.length ? 'Arrêter' : 'Supprimer'} disabled={w.busy} onPress={() => void remove()} />
          </View>
        </View>
      )}
    </Card>
  );
}

function OccurrenceRow({ rule, occ, payable }: { rule: RecurringRule; occ: RecurringOccurrence; payable: boolean }) {
  const { snapshot } = useFinance();
  const today = snapshot!.today;
  const pay = useWrite('reglement-mensuel');
  const [edit, setEdit] = useState(false);
  const [amount, setAmount] = useState(String(occ.amount));
  const [date, setDate] = useState(occ.date);
  const late = !occ.settled && occ.date < today;
  const changed = rule.overrides[occ.original];
  const settledOp = (snapshot?.operations ?? []).find((o) => o.recurring?.ruleId === rule.id && o.recurring.original === occ.original);

  async function saveOne() {
    const v = parseFcfa(amount);
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return pay.setError('Indiquez le montant et la date.');
    if (await pay.run((r) => r.setOccurrence(rule.id, occ.original, { date, amount: v }))) setEdit(false);
  }

  return (
    <View style={{ gap: 6, paddingTop: 6 }}>
      {occ.settled ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}><Status tone="ok">{formatDateFr(occ.date)} · {rule.kind === 'rentree' ? 'reçu' : 'payé'}</Status></View>
          {settledOp ? (
            <Button variant="lien" label="Annuler" hint={`Remet ${rule.label} du ${formatDateFr(occ.date)} à ${rule.kind === 'rentree' ? 'recevoir' : 'payer'}`} disabled={pay.busy}
              onPress={() => confirmAction('Annuler ce paiement ?', `${rule.label} du ${formatDateFr(occ.date)} redeviendra ${rule.kind === 'rentree' ? 'à recevoir' : 'à payer'}.`, 'Annuler le paiement',
                () => { void pay.run((r) => r.deleteOperation(settledOp.id)); })} />
          ) : null}
        </View>
      ) : late ? (
        <Status tone="risque">{formatDateFr(occ.date)} · {formatFcfa(occ.amount)} · en retard, à couvrir aujourd’hui</Status>
      ) : (
        <Label>{formatDateFr(occ.date)} · {formatFcfa(occ.amount)}{changed ? ' · modifiée' : ''}</Label>
      )}
      {pay.error ? <Status tone="risque">{pay.error}</Status> : null}
      {edit ? (
        <>
          <AmountField label="Montant pour ce mois (F)" value={parseFcfa(amount)} onChange={(v) => setAmount(v === null ? '' : String(v))} />
          <DateField label="Date pour ce mois" value={date} onChange={setDate} today={today} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Enregistrer" disabled={pay.busy} onPress={saveOne} /></View>
            <View style={{ flex: 1 }}><Button variant="secondaire" label="Sauter ce mois" disabled={pay.busy}
              onPress={() => pay.run((r) => r.setOccurrence(rule.id, occ.original, { skip: true }))} /></View>
          </View>
        </>
      ) : !occ.settled ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {payable ? <View style={{ flex: 1 }}>
            <Button label={rule.kind === 'rentree' ? 'Marquer reçu' : 'Marquer payé'} hint={`${rule.label} du ${formatDateFr(occ.date)}, ${formatFcfa(occ.amount)}`}
              disabled={pay.busy}
              onPress={() => pay.run((r, clientKey) => r.settleOccurrence({
                clientKey, ruleId: rule.id, original: occ.original, amount: occ.amount, walletId: rule.walletId, date: occ.date < today ? occ.date : today,
              }))} />
          </View> : null}
          <View style={{ flex: 1 }}><Button variant="secondaire" label="Modifier ce mois" onPress={() => setEdit(true)} /></View>
        </View>
      ) : null}
    </View>
  );
}
