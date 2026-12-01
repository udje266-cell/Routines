import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { useFinance } from '@/data/finance-context';

/**
 * Système visuel de Mes Finances, d'après les maquettes validées :
 * fond lavande très clair, grands titres, cartes teintées (lavande pour les montants, menthe pour le positif),
 * actions en violet, texte marine (couleur du logo). Rouge et ambre réservés aux alertes, toujours avec icône et libellé.
 */
export const C = {
  // Action principale : terracotta (« violet » garde son nom pour ne pas toucher tous les écrans)
  violet: '#C8441C',
  violetPresse: '#A23614',
  violetClair: '#FBE6DC',
  marine: '#1A1530',
  marineDoux: '#2D2648',
  lavande: '#F6C453',
  lavandeClair: '#F4ECDF',
  menthe: '#7FDDB0',
  mentheVif: '#2FB37A',
  mentheClair: '#DDF3E7',
  /** Vert foncé pour du texte sur fond clair (contraste ≥ 4,5:1). */
  mentheTexte: '#11683F',
  texte: '#1A1530',
  secondaire: '#6A6275',
  fond: '#F8F3EA',
  carte: '#FFFDF9',
  bord: '#EDE3D2',
  risque: '#B42318',
  risqueClair: '#FDECEA',
  attention: '#8A5A00',
  attentionClair: '#FDF0D5',
  safran: '#F6C453',
  corail: '#F2895A',
};

/** Police d'affichage (titres et montants) : Bricolage Grotesque, chargée au démarrage. */
export const FONT = { display: 'BricolageGrotesque_800ExtraBold', bold: 'BricolageGrotesque_700Bold', medium: 'BricolageGrotesque_600SemiBold' };

/** Ombre douce commune aux cartes. */
const shadow = { elevation: 2, shadowColor: '#3B2A10', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } };

/** Motif « wax » : cercles concentriques et losanges, en filigrane derrière les cartes principales. */
export function Wax({ color = '#1A1530', opacity = 0.09, width, height }: { color?: string; opacity?: number; width: number; height: number }) {
  if (!width || !height) return null;
  return (
    <Svg style={{ position: 'absolute', top: 0, left: 0 }} width={width} height={height} viewBox="0 0 320 160" preserveAspectRatio="xMaxYMid slice" pointerEvents="none">
      <G opacity={opacity} fill="none" stroke={color} strokeWidth={6}>
        <Circle cx={290} cy={30} r={22} /><Circle cx={290} cy={30} r={46} /><Circle cx={290} cy={30} r={70} />
        <Path d="M180 150 l18 -18 l18 18 l-18 18 z M216 150 l18 -18 l18 18 l-18 18 z M252 150 l18 -18 l18 18 l-18 18 z" />
      </G>
    </Svg>
  );
}

/** Fond en dégradé (safran → corail par défaut). */
export function Gradient({ from = C.safran, to = C.corail }: { from?: string; to?: string; id?: string }) {
  return <LinearGradient colors={[from, to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

type Icon = keyof typeof Ionicons.glyphMap;

/**
 * Écran défilant. Avec `title`, affiche un grand titre (écrans d'onglets, sans barre d'en-tête)
 * et respecte la barre d'état du téléphone.
 */
export function Screen({ children, title, subtitle, help }: { children: ReactNode; title?: string; subtitle?: string; help?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: C.fond }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={[s.screen, title ? { paddingTop: insets.top + 12 } : null]}>
      {title ? (
        <View style={{ marginBottom: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={[s.bigTitle, { flexShrink: 1 }]} accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{title}</Text>
            {help}
          </View>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
      ) : null}
      <ConnectionBanner />
      {children}
    </ScrollView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={s.title} accessibilityRole="header">{children}</Text>;
}

export function Label({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[s.label, muted && { color: C.secondaire }]}>{children}</Text>;
}

/** Montant en très gros (« 15 000 F CFA »). */
export function BigAmount({ children, color, compact }: { children: ReactNode; color?: string; compact?: boolean }) {
  return (
    <Text style={[s.big, compact && { fontSize: 28 }, color ? { color } : null]} adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1}>
      {children}
    </Text>
  );
}

/** Carte de synthèse teintée : un libellé, un grand montant, une ligne d'explication. */
export function SummaryCard({ label, amount, tone = 'lavande', icon, children, help }: {
  label: string; amount: string; tone?: 'lavande' | 'menthe' | 'ambre' | 'rouge'; icon?: Icon; children?: ReactNode; help?: ReactNode;
}) {
  const grad = { lavande: [C.safran, C.corail], menthe: ['#BDEFD5', '#7FDDB0'], ambre: ['#FFF1CF', '#F9D98A'], rouge: ['#FDECEA', '#F8C6BF'] }[tone];
  const fg = tone === 'rouge' ? C.risque : C.texte;
  // Taille mesurée : sur Android, un dessin en « 100 % » garde la taille du premier affichage.
  const [size, setSize] = useState({ w: 0, h: 0 });
  return (
    <View style={[s.summary, shadow, { backgroundColor: grad[1] }]} accessible accessibilityLabel={`${label} : ${amount}`}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Gradient from={grad[0]} to={grad[1]} />
      <Wax width={size.w} height={size.h} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {icon ? (
          <View style={[s.iconBox, { backgroundColor: 'rgba(255,255,255,0.55)', borderRadius: 24 }]}>
            <Ionicons name={icon} size={26} color={tone === 'rouge' ? C.risque : tone === 'ambre' ? C.attention : C.texte} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[s.summaryLabel, { color: fg, flexShrink: 1 }]}>{label}</Text>
            {help}
          </View>
          <BigAmount color={fg} compact={!!icon}>{amount}</BigAmount>
        </View>
      </View>
      {children ? <View style={{ gap: 4 }}>{children}</View> : null}
    </View>
  );
}

/** Ancienne carte « héros », désormais au style des maquettes (lavande). */
export function Hero({ label, value, children, help }: { label: string; value: string; children?: ReactNode; help?: ReactNode }) {
  return <SummaryCard label={label} amount={value} help={help}>{children}</SummaryCard>;
}

export function HeroText({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return <Text style={{ color: strong ? C.texte : C.texte, fontSize: 15, fontWeight: strong ? '700' : '400' }}>{children}</Text>;
}

export function Card({ children, tone }: { children: ReactNode; tone?: 'ok' | 'risque' | 'attention' }) {
  const bg = tone === 'risque' ? C.risqueClair : tone === 'attention' ? C.attentionClair : tone === 'ok' ? C.mentheClair : C.carte;
  return <View style={[s.card, shadow, { backgroundColor: bg }]}>{children}</View>;
}

/** Statut lisible par icône ET libellé (pas seulement par la couleur). */
export function Status({ tone, children }: { tone: 'ok' | 'risque' | 'attention'; children: ReactNode }) {
  const icon: Icon = tone === 'ok' ? 'checkmark-circle' : tone === 'risque' ? 'warning' : 'information-circle';
  const color = tone === 'ok' ? C.mentheTexte : tone === 'risque' ? C.risque : C.attention;
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={20} color={color} style={{ marginTop: 1 }} importantForAccessibility="no" />
      <Text style={[s.status, { color, flexShrink: 1 }]}>{children}</Text>
    </View>
  );
}

export function Button({ label, onPress, variant = 'primaire', hint, disabled, icon }: {
  label: string; onPress: () => void; variant?: 'primaire' | 'secondaire' | 'lien'; hint?: string; disabled?: boolean; icon?: Icon;
}) {
  const primary = variant === 'primaire';
  const link = variant === 'lien';
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.btn, primary ? s.btnP : link ? null : s.btnS, pressed && primary && { backgroundColor: C.violetPresse },
        (pressed || disabled) && !primary && { opacity: 0.6 }, disabled && primary && { opacity: 0.5 }]}>
      {icon ? <Ionicons name={icon} size={20} color={primary ? '#fff' : C.violet} /> : null}
      <Text style={[s.btnText, { color: primary ? '#fff' : C.violet }, link && { textDecorationLine: 'underline' }]}>{label}</Text>
    </Pressable>
  );
}

/** Ligne de liste : icône dans un carré arrondi, titre, sous-titre, valeur à droite, flèche si cliquable. */
export function Row({ icon, title, sub, value, valueColor, onPress, tone }: {
  icon?: Icon; title: string; sub?: string; value?: string; valueColor?: string; onPress?: () => void; tone?: 'menthe' | 'lavande';
}) {
  const body = (
    <View style={[s.row, shadow, tone === 'menthe' && { backgroundColor: C.mentheClair }]}>
      {icon ? (
        <View style={[s.iconBox, { backgroundColor: tone === 'menthe' ? 'rgba(255,255,255,0.6)' : C.violetClair }]}>
          <Ionicons name={icon} size={22} color={C.violet} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{title}</Text>
        {sub ? <Text style={s.rowSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {value ? <Text style={[s.rowValue, valueColor ? { color: valueColor } : null]}>{value}</Text> : null}
      {onPress ? <Ionicons name="chevron-forward" size={20} color={C.secondaire} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[title, sub, value].filter(Boolean).join(', ')}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {body}
    </Pressable>
  );
}

/** Pastille (« À revoir le 13 nov. », « 10 000 F CFA »). */
export function Pill({ children, tone = 'menthe' }: { children: ReactNode; tone?: 'menthe' | 'lavande' }) {
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: tone === 'menthe' ? C.mentheClair : C.violetClair }}>
      <Text style={{ color: C.texte, fontWeight: '700', fontSize: 15 }}>{children}</Text>
    </View>
  );
}

export function Field({ label, error, icon, ...props }: TextInputProps & { label: string; error?: string | null; icon?: Icon }) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.fieldLabel}>{label}</Text> : null}
      <View style={[s.inputBox, error ? { borderColor: C.risque } : null]}>
        {icon ? <Ionicons name={icon} size={20} color={C.secondaire} /> : null}
        <TextInput accessibilityLabel={label || props.placeholder} style={s.input} placeholderTextColor={C.secondaire} {...props} />
      </View>
      {error ? <Text style={{ color: C.risque }} accessibilityLiveRegion="polite">⚠ {error}</Text> : null}
    </View>
  );
}

/** Choix : sélecteur à onglets pour 2 ou 3 options courtes, pastilles au-delà. */
export function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  const segmented = options.length <= 3;
  return (
    <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={label || undefined}>
      {label ? <Text style={s.fieldLabel}>{label}</Text> : null}
      <View style={segmented ? s.segment : { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }}
              accessibilityLabel={o.label}
              style={[segmented ? s.segItem : s.chip, on && { backgroundColor: C.marine, borderColor: C.marine }]}>
              <Text style={{ color: on ? '#fff' : C.texte, fontSize: 15, fontWeight: on ? '700' : '500', textAlign: 'center' }} numberOfLines={2}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ConnectionBanner() {
  const { status, refresh, repo } = useFinance();
  if (status !== 'connexion_requise') return null;
  return (
    <Card tone="attention">
      <Status tone="attention">Pas de connexion Internet. Vérifiez votre réseau.</Status>
      <Label muted>Ce que vous avez saisi est gardé tant que l’application reste ouverte.</Label>
      {repo ? <Button label="Réessayer" variant="secondaire" onPress={refresh} /> : null}
    </Card>
  );
}

const s = StyleSheet.create({
  screen: { padding: 20, gap: 16, paddingBottom: 120 },
  bigTitle: { fontSize: 36, fontFamily: FONT.display, color: C.texte, letterSpacing: -0.8 },
  subtitle: { fontSize: 17, color: C.secondaire, fontWeight: '600', letterSpacing: 0.3 },
  title: { fontSize: 24, fontFamily: FONT.display, color: C.texte, letterSpacing: -0.4 },
  label: { fontSize: 16, color: C.texte, lineHeight: 23 },
  big: { fontSize: 40, fontFamily: FONT.display, color: C.texte, letterSpacing: -1 },
  summary: { borderRadius: 28, padding: 22, gap: 10, overflow: 'hidden' },
  summaryLabel: { fontSize: 16, fontFamily: FONT.bold, letterSpacing: 0.2 },
  iconBox: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 24, padding: 18, gap: 12, backgroundColor: C.carte },
  status: { fontSize: 16, fontWeight: '600', lineHeight: 22 },
  btn: { minHeight: 54, borderRadius: 27, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  btnP: { backgroundColor: C.violet, ...shadow },
  btnS: { backgroundColor: C.carte, borderWidth: 1.5, borderColor: C.violet },
  btnText: { fontSize: 17, fontFamily: FONT.bold, flexShrink: 1, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 20, backgroundColor: C.carte },
  rowTitle: { fontSize: 17, fontWeight: '700', color: C.texte },
  rowSub: { fontSize: 14, color: C.secondaire, marginTop: 2 },
  rowValue: { fontSize: 17, fontFamily: FONT.bold, color: C.texte },
  fieldLabel: { fontSize: 15, color: C.texte, fontWeight: '700' },
  inputBox: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderWidth: 1.5, borderColor: C.bord, borderRadius: 18, paddingHorizontal: 16, backgroundColor: C.carte },
  input: { flexGrow: 1, flexBasis: 0, width: 0, minWidth: 0, fontSize: 17, color: C.texte, paddingVertical: 10 },
  segment: { flexDirection: 'row', padding: 4, borderRadius: 22, backgroundColor: C.lavandeClair, gap: 4 },
  segItem: { flex: 1, minHeight: 44, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderWidth: 1, borderColor: 'transparent' },
  chip: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 22, borderWidth: 1.5, borderColor: C.bord, backgroundColor: C.carte },
});

/** Pastille translucide posée sur la carte principale. */
export function HeroChip({ icon, text }: { icon: Icon; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.45)' }}>
      <Ionicons name={icon} size={15} color={C.texte} />
      <Text style={{ fontSize: 14, fontWeight: '700', color: C.texte }}>{text}</Text>
    </View>
  );
}
