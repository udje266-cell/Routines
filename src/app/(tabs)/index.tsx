import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, C, FONT, HeroChip, Card, Label, Pill, Row, Screen, Status, SummaryCard } from '@/components/ui';
import { AppState, Platform, Pressable, Text, View } from 'react-native';

import { Aide, VisiteGuidee } from '@/components/aide';
import { Avatar } from '@/components/avatar';
import { OperationLine } from '@/components/operation-line';
import { DayPanel, MonthCalendar, PlanCard } from '@/components/month-calendar';
import { CycleRing } from '@/components/ring';
import { useFinance } from '@/data/finance-context';
import { useWrite } from '@/data/use-write';
import { addDays, advise, currentCycle, cycleDay, formatDateCourt, formatDateFr, formatFcfa, formatMoneyLong, forecast, greeting, monthBounds, monthPlan, progressOf, projectAdvice, projectPlans, todayBudget, weekPlan, type WeekPlan } from '@/domain';
import { itemIcon } from '@/lib/categories';
import { confirmAction } from '@/lib/confirm';
import { ensurePermission } from '@/lib/notifications';

const F = (n: number) => formatMoneyLong(n);

export default function Aujourdhui() {
  const { snapshot, status, repo, prefs, prefsLoaded, setPrefs } = useFinance();
  // Visite guidée à la première ouverture (et quand on la redemande depuis Plus).
  const tour = prefsLoaded && !prefs.tourSeen && !!snapshot;
  const endTour = () => void setPrefs({ ...prefs, tourSeen: true });
  const pay = useWrite('paiement-accueil');
  const today = snapshot?.today ?? '2026-01-01';
  // Jour choisi dans le calendrier (remis à aujourd'hui quand la date change, par ex. après minuit).
  const [picked, setPicked] = useState<{ day: string; on: string; offset: number } | null>(null);
  const selected = picked && picked.on === today ? picked.day : today;
  const offset = picked && picked.on === today ? picked.offset : 0;
  const setSelected = (d: string) => setPicked({ day: d, on: today, offset });
  // Calculs lourds faits une fois par état des données (pas à chaque toucher d'écran).
  const heavy = useMemo(() => (snapshot ? {
    bills: forecast(snapshot).events.filter((e) => e.item.kind !== 'rentree').slice(0, 3),
    tip: advise(snapshot)[0] ?? null,
    projects: projectPlans(snapshot),
    week: weekPlan(snapshot),
    day: todayBudget(snapshot),
    coming: forecast(snapshot).events.filter((e) => e.item.kind !== 'rentree' && !e.item.id.startsWith('reserve-')),
  } : null), [snapshot]);
  const hour = useHour();
  const insets = useSafeAreaInsets();

  if (!snapshot) {
    return (
      <Screen title="Aujourd’hui" subtitle={formatDateFr(today)}>
        <Label muted>{status === 'chargement' ? 'Chargement de votre budget…' : 'Budget indisponible pour le moment.'}</Label>
      </Screen>
    );
  }

  const cycle = currentCycle(snapshot);
  const { day, length } = cycleDay(today, cycle);
  const { bills, tip, projects } = heavy!;
  const paused = (snapshot.intents ?? []).filter((i) => i.status === 'en_pause');
  const total = snapshot.wallets.filter((w) => w.everyday).reduce((s, w) => s + w.balance, 0);
  const plan = monthPlan(snapshot);
  // Le même calcul que le plan du mois : un seul chiffre partout.
  const b = plan.budget;
  const [now, then] = b.segments;
  // Dépenses à venir d'ici la fin du budget : déjà retirées du chiffre du jour (montrées pour qu'on le voie).
  const coming = heavy!.coming.filter((e) => e.date <= b.end);
  const comingTotal = coming.reduce((s, e) => s + e.item.amount, 0);
  // Calendrier : les deux mois passés, ce mois-ci et les deux suivants, pour planifier jusqu'à 3 mois.
  const firstOfMonth = (k: number) => {
    const [y, m] = today.split('-').map(Number);
    const t = (m - 1) + k;
    return `${y + Math.floor(t / 12)}-${String((((t % 12) + 12) % 12) + 1).padStart(2, '0')}-01`;
  };
  const viewPlan = offset === 0 ? plan : monthPlan(snapshot, firstOfMonth(offset));
  const goMonth = (k: number) => setPicked({ day: k === 0 ? today : firstOfMonth(k), on: today, offset: k });
  // « Bonjour Uriel » le matin, « Bon après-midi », « Bonsoir », « Bonne nuit » selon l'heure du téléphone.
  const first = snapshot.profile?.firstName?.trim();
  const hello = `${greeting(hour)}${first ? ` ${first}` : ''}`;
  // Les entrées et sorties prévues à la main (elles ne sont pas encore des opérations : on les montre à part).
  const upcoming = [...snapshot.planned].filter((p) => p.date >= today).sort((x, y) => (x.date < y.date ? -1 : 1)).slice(0, 5);
  const when = (date: string) => (date === today ? 'Aujourd’hui' : date === addDays(today, 1) ? 'Demain' : formatDateCourt(date));

  // Mes progrès du mois : ce qui avance, pour garder la motivation.
  const { start: mStart } = monthBounds(today);
  const monthOps = (snapshot.operations ?? []).filter((o) => o.date >= mStart && o.date <= today);
  const pocketIds = new Set(snapshot.wallets.filter((w) => !w.everyday).map((w) => w.id));
  const savedMonth = monthOps.filter((o) => o.kind === 'transfert' && pocketIds.has(o.toWalletId ?? '')).reduce((s, o) => s + o.amount, 0)
    - monthOps.filter((o) => o.kind === 'transfert' && pocketIds.has(o.walletId)).reduce((s, o) => s + o.amount, 0);
  const repaidMonth = monthOps.filter((o) => o.debtId && o.kind === 'sortie').reduce((s, o) => s + o.amount, 0);
  const mainGoal = (snapshot.goals ?? []).find((g) => g.status === 'actif');
  const goalPct = mainGoal ? Math.min(100, Math.round((progressOf(mainGoal) / mainGoal.target) * 100)) : null;
  const notedDays = new Set(monthOps.map((o) => o.date)).size;

  return (
    <View style={{ flex: 1, backgroundColor: C.fond }}>
    <Screen title={hello} subtitle={formatDateFr(today)} help={
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginLeft: 'auto' }}>
        <Aide k="calendrier" size={26} />
        <Pressable onPress={() => router.push('/profil')} accessibilityRole="button" accessibilityLabel="Mon profil" hitSlop={8}>
          <Avatar size={46} />
        </Pressable>
      </View>
    }>
      <VisiteGuidee visible={tour} onClose={endTour} />
      {repo?.mode === 'demo' ? <Card tone="attention"><Status tone="attention">Exemple avec de faux chiffres : rien n’est enregistré.</Status></Card> : null}

      {b.shortage ? (
        <SummaryCard label="Il vous manque" amount={F(b.shortage.amount)} tone="rouge" icon="warning-outline" help={<Aide k="manque" />}>
          <Text style={{ fontSize: 15, color: C.texte }}>
            à partir du {formatDateCourt(b.shortage.date)}, pour tout payer d’ici la fin du mois{plan.debtTotal > 0 ? ` (dont ${F(plan.debtTotal)} de dettes)` : ''}. Évitez les dépenses qui peuvent attendre.
          </Text>
          {b.savingsPaused ? <Text style={{ fontSize: 15, color: C.secondaire }}>Vos versements d’épargne sont en pause ce mois-ci.</Text> : null}
        </SummaryCard>
      ) : (
        <SummaryCard label={heavy!.day.spent > 0 ? 'Il me reste à dépenser aujourd’hui' : 'Je peux dépenser aujourd’hui'}
          amount={F(Math.max(0, heavy!.day.left))} help={<Aide k="peutDepenser" />}>
          {heavy!.day.spent > 0 ? (
            <Text style={{ fontSize: 15, color: heavy!.day.left < 0 ? C.risque : C.texte, fontWeight: '700' }}>
              {heavy!.day.left < 0
                ? `Budget du jour ${formatFcfa(heavy!.day.limit)} dépassé de ${formatFcfa(-heavy!.day.left)} : les jours suivants baissent d’autant.`
                : `Budget du jour ${formatFcfa(heavy!.day.limit)} · déjà dépensé ${formatFcfa(heavy!.day.spent)}.`}
            </Text>
          ) : null}
          <Text style={{ fontSize: 15, color: C.texte, fontWeight: '600' }}>
            {heavy!.day.spent > 0 ? (now && then ? `Ensuite ${F(now.perDay)} par jour jusqu’au ${formatDateCourt(now.until)}, puis ${F(then.perDay)}.` : `Ensuite ${F(now?.perDay ?? b.today)} par jour jusqu’à la fin du mois.`) : (now && then ? `Chaque jour jusqu’au ${formatDateCourt(now.until)}, puis ${F(then.perDay)} par jour.` : 'Chaque jour jusqu’à la fin du mois.')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            <HeroChip icon="wallet-outline" text={`${formatFcfa(total)} en tout`} />
            {comingTotal > 0 ? <HeroChip icon="time-outline" text={`${formatFcfa(comingTotal)} à venir`} /> : null}
            {plan.debtTotal > 0 ? <HeroChip icon="layers-outline" text="Dettes gardées" /> : null}
          </View>
          {comingTotal > 0 ? (
            <Text style={{ fontSize: 13, color: C.texte, opacity: 0.75 }} numberOfLines={2}>
              Déjà retiré : {coming.slice(0, 3).map((e) => `${e.item.label} ${formatDateCourt(e.date)}`).join(' · ')}{coming.length > 3 ? '…' : ''}
            </Text>
          ) : null}
          {b.save > 0 ? (
            <Text style={{ fontSize: 15, color: C.mentheTexte, fontWeight: '700' }}>
              À mettre de côté : {F(b.save)} {b.saveOn === today ? 'aujourd’hui' : `le ${formatDateCourt(b.saveOn)}`}
            </Text>
          ) : null}
        </SummaryCard>
      )}

      <WeekCard week={heavy!.week} today={today} />

      {savedMonth > 0 || repaidMonth > 0 || goalPct !== null || notedDays > 0 ? (
        <Card>
          <Text style={{ fontSize: 17, fontWeight: '800', color: C.texte }}>Mes progrès ce mois-ci</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {notedDays > 0 ? <Pill>📝 {notedDays} jour{notedDays > 1 ? 's' : ''} noté{notedDays > 1 ? 's' : ''}</Pill> : null}
            {savedMonth > 0 ? <Pill>🐷 {formatFcfa(savedMonth)} mis de côté</Pill> : null}
            {repaidMonth > 0 ? <Pill>✅ {formatFcfa(repaidMonth)} de dettes remboursées</Pill> : null}
            {goalPct !== null && mainGoal ? <Pill>🎯 {mainGoal.name} : {goalPct} %</Pill> : null}
          </View>
        </Card>
      ) : null}

      {projects.length ? (
        <Card>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.texte }}>Mes projets</Text>
          <Text style={{ fontSize: 14, color: C.secondaire }}>Vos grosses dépenses prévues : comment y arriver avec l’argent attendu. Mis à jour à chaque saisie.</Text>
          {projects.map((pr) => (
            <View key={pr.item.id} style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.bord }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: C.texte }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {pr.item.label} · {formatFcfa(pr.item.amount)} le {formatDateCourt(pr.item.date)}
                </Text>
              </View>
              <Status tone={pr.status === 'ok' ? 'ok' : pr.status === 'serre' ? 'attention' : 'risque'}>
                {pr.status === 'ok' ? 'Ça passe' : pr.status === 'serre' ? 'Serré' : `Il manque ${formatFcfa(pr.missing)}`}
              </Status>
              {projectAdvice(pr, formatFcfa).map((t) => <Text key={t} style={{ fontSize: 15, color: C.texte, lineHeight: 21 }}>{t}</Text>)}
            </View>
          ))}
          <Pressable onPress={() => router.push('/calendrier')} accessibilityRole="button" hitSlop={10} style={{ minHeight: 40, justifyContent: 'center' }}>
            <Text style={{ color: C.violet, fontWeight: '700' }}>Changer une date ou un montant (Agenda) ›</Text>
          </Pressable>
        </Card>
      ) : null}

      {Platform.OS !== 'web' && repo?.mode === 'compte' && prefsLoaded && !(prefs.reminders.enabled && (prefs.reminders.morning || prefs.reminders.evening)) && !prefs.remindersOffered ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="notifications-outline" size={24} color={C.violet} />
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: C.texte }}>Un petit rappel le matin et le soir ?</Text>
          </View>
          <Text style={{ fontSize: 15, color: C.texte }}>À 8 h pour voir votre budget du jour, à 20 h pour noter vos dépenses. Sans montant sur l’écran verrouillé.</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Oui" onPress={async () => {
              const ok = await ensurePermission().catch(() => false);
              await setPrefs({ ...prefs, remindersOffered: true, reminders: ok ? { ...prefs.reminders, enabled: true, morning: true, evening: true } : prefs.reminders });
            }} /></View>
            <View style={{ flex: 1 }}><Button variant="secondaire" label="Plus tard" onPress={() => void setPrefs({ ...prefs, remindersOffered: true })} /></View>
          </View>
        </Card>
      ) : null}

      {/* Calendrier du mois, comme Flo : toucher un jour pour voir ou planifier une entrée ou une sortie. */}
      <MonthCalendar plan={viewPlan} today={today} selected={selected} onSelect={setSelected}
        onPrev={offset > -2 ? () => goMonth(offset - 1) : undefined} onNext={offset < 2 ? () => goMonth(offset + 1) : undefined} />
      {offset === 0 ? <CycleRing day={day} length={length} size={110} /> : null}

      <DayPanel day={selected} today={today} entries={viewPlan.days[selected] ?? []} />
      <PlanCard plan={plan} />

      {pay.error ? <Status tone="risque">{pay.error}</Status> : null}
      {bills.map((e) => {
        const canPay = !!(e.item.recurring || e.item.loan);
        return (
          <View key={e.item.id} style={{ gap: 6 }}>
            <Row icon={itemIcon(e.item.label, e.item.category, e.item.kind, e.item.source)} title={e.item.label}
              sub={e.overdue ? 'En retard · à payer aujourd’hui' : when(e.date)} value={F(e.item.amount)}
              valueColor={e.overdue ? C.risque : undefined} />
            {canPay && (e.overdue || e.date <= addDays(today, 3)) ? (
              <Pressable disabled={pay.busy} accessibilityRole="button" accessibilityLabel={`J’ai payé ${e.item.label}`}
                onPress={() => confirmAction(`J’ai payé ${e.item.label.toLowerCase()} ?`, `${F(e.item.amount)} sortent de votre compte. Vous pourrez l’annuler depuis vos dernières opérations.`, 'Oui, payé',
                  () => { void pay.run((r, clientKey) => e.item.loan
                    ? r.recordLoanOperation({ clientKey, loanId: e.item.loan.loanId, installment: e.item.loan.n, amount: e.item.amount, walletId: e.item.walletId, date: e.date < today ? e.date : today })
                    : r.settleOccurrence({ clientKey, ruleId: e.item.recurring!.ruleId, original: e.item.recurring!.original, amount: e.item.amount, walletId: e.item.walletId, date: e.date < today ? e.date : today })); })}
                style={{ alignSelf: 'flex-end', paddingHorizontal: 14, paddingVertical: 6 }}>
                <Text style={{ color: C.violet, fontWeight: '700', fontSize: 15 }}>✓ J’ai payé {e.item.label.toLowerCase()}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}

      <Button label="Tester un achat" icon="help-circle-outline" onPress={() => router.push('/tester-achat')} />
      <Button label="Ajouter" variant="secondaire" icon="add" onPress={() => router.push('/ajouter')} />

      {!(snapshot.recurring ?? []).some((r) => r.kind === 'rentree') && snapshot.wallets.length > 0 ? (
        <Row icon="briefcase-outline" title="Ajouter mon salaire" sub="Pour un calcul juste jusqu’à la paie"
          onPress={() => router.push({ pathname: '/ajouter', params: { type: 'mensuelle', sens: 'rentree' } })} />
      ) : null}

      {tip ? (
        <Row icon={tip.priority === 1 ? 'alert-circle-outline' : 'bulb-outline'} title={tip.title} sub="Conseil de mon analyste"
          onPress={() => router.push('/analyste')} />
      ) : null}

      {(snapshot.operations ?? []).length ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: C.texte }}>Mes dernières opérations</Text>
            <Pressable onPress={() => router.push('/historique')} accessibilityRole="button" hitSlop={10}>
              <Text style={{ color: C.violet, fontWeight: '700' }}>Tout voir</Text>
            </Pressable>
          </View>
          <Text style={{ fontSize: 14, color: C.secondaire }}>Touchez une ligne pour la modifier ou la supprimer.</Text>
          {[...(snapshot.operations ?? [])].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 4)
            .map((o) => <OperationLine key={o.id} op={o} wallets={snapshot.wallets} />)}
        </Card>
      ) : null}

      {upcoming.length ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: C.texte }}>Prévu prochainement</Text>
            <Pressable onPress={() => router.push('/calendrier')} accessibilityRole="button" hitSlop={10}>
              <Text style={{ color: C.violet, fontWeight: '700' }}>Agenda</Text>
            </Pressable>
          </View>
          <Text style={{ fontSize: 14, color: C.secondaire }}>Ce que vous avez prévu depuis le calendrier ou « Ajouter ». Touchez une ligne pour la confirmer, la déplacer ou l’effacer.</Text>
          {upcoming.map((p) => (
            <Row key={p.id} icon={itemIcon(p.label, p.category, p.kind, p.source)} title={p.label} sub={when(p.date)}
              value={`${p.kind === 'rentree' ? '+' : '−'}${formatFcfa(p.amount)}`} valueColor={p.kind === 'rentree' ? C.mentheTexte : undefined}
              onPress={() => router.push('/calendrier')} />
          ))}
        </Card>
      ) : null}

      {paused.map((i) => (
        <Row key={i.id} icon="pause-circle-outline" title={`${i.label ?? 'Achat en pause'} · ${F(i.amount)}`} sub={`À revoir le ${formatDateCourt(i.date)}`}
          onPress={() => router.push({ pathname: '/achat-en-pause', params: { id: i.id } })} />
      ))}
    </Screen>
    <Pressable onPress={() => router.push('/ajouter')} accessibilityRole="button" accessibilityLabel="Noter une dépense ou de l’argent reçu"
      style={({ pressed }) => ({ position: 'absolute', right: 20, bottom: 104 + Math.max(insets.bottom, 10), width: 62, height: 62, borderRadius: 31, backgroundColor: pressed ? C.violetPresse : C.violet,
        alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } })}>
      <Ionicons name="add" size={34} color="#fff" />
    </Pressable>
    </View>
  );
}

/** L'heure du téléphone, relue au retour dans l'application (pour « Bonjour » / « Bonsoir »). */
function useHour(): number {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && setHour(new Date().getHours()));
    return () => sub.remove();
  }, []);
  return hour;
}

const JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const jour = (d: string) => JOURS[new Date(`${d}T12:00:00`).getDay()];

/** Ma semaine : jour par jour, le prévu, ce qu'on peut dépenser en plus, et ce qui reste le soir. */
function WeekCard({ week, today }: { week: WeekPlan; today: string }) {
  const [all, setAll] = useState(false);
  const days = all ? week.days : week.days.slice(0, 4);
  return (
    <Card tone={week.short ? 'risque' : undefined}>
      <Text style={{ fontSize: 19, fontFamily: FONT.display, color: C.texte }}>Ma semaine</Text>
      {week.short ? (
        <Status tone="risque">
          {jour(week.short.date)} {formatDateCourt(week.short.date)}, il vous manquera {formatFcfa(week.short.amount)}
          {week.short.item ? ` pour « ${week.short.item.label} »` : ''}, même sans rien dépenser d’autre. Trouvez cette somme d’ici là, ou réduisez/reportez une dépense prévue.
        </Status>
      ) : week.plannedOut > 0 ? (
        <Status tone="ok">Ça passe : vos {formatFcfa(week.plannedOut)} prévus cette semaine sont couverts. Suivez la limite du jour.</Status>
      ) : null}
      {days.map((d) => {
        const out = d.outs.reduce((t, x) => t + x.amount, 0);
        const inn = d.ins.reduce((t, x) => t + x.amount, 0);
        return (
          <View key={d.date} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, borderTopWidth: 1, borderColor: C.bord }}>
            <View style={{ width: 52, alignItems: 'center', paddingVertical: 6, borderRadius: 14, backgroundColor: d.date === today ? C.safran : C.lavandeClair }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: C.texte }}>{d.date === today ? 'Auj.' : jour(d.date)}</Text>
              <Text style={{ fontSize: 16, fontFamily: FONT.display, color: C.texte }}>{d.date.slice(8)}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 15, color: C.texte }} numberOfLines={1}>
                {out ? `Prévu : −${formatFcfa(out)} (${d.outs.map((x) => x.label).join(', ')})` : 'Rien de prévu'}
              </Text>
              {inn ? <Text style={{ fontSize: 14, color: C.mentheTexte, fontWeight: '700' }} numberOfLines={1}>Reçu : +{formatFcfa(inn)}</Text> : null}
              <Text style={{ fontSize: 14, color: C.secondaire }}>En plus : {formatFcfa(d.free)} max</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 12, color: C.secondaire }}>le soir</Text>
              <Text style={{ fontSize: 16, fontFamily: FONT.bold, color: d.evening < 0 ? C.risque : C.texte }}>{formatFcfa(d.evening)}</Text>
            </View>
          </View>
        );
      })}
      <Pressable onPress={() => setAll(!all)} accessibilityRole="button" hitSlop={8}>
        <Text style={{ color: C.violet, fontWeight: '700' }}>{all ? 'Voir moins' : 'Voir les 7 jours'}</Text>
      </Pressable>
    </Card>
  );
}
