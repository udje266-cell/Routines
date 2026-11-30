import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { TileChoice } from '@/components/inputs';
import { Button, C, Card, Field, Label, Screen, Status } from '@/components/ui';
import { useFinance } from '@/data/finance-context';
import { useWrite } from '@/data/use-write';
import { CURRENCIES } from '@/domain';
import { COUNTRIES, countryOf } from '@/lib/pays';

/** Mon profil : photo, prénom, nom, pays et monnaie. */
export default function Profil() {
  const { snapshot, repo } = useFinance();
  if (!snapshot) return <Screen><Label muted>Chargement…</Label></Screen>;
  return <ProfilForm key={repo?.mode} />;
}

function ProfilForm() {
  const { snapshot, notify } = useFinance();
  const p = snapshot!.profile ?? { country: 'CI', currency: 'XOF' };
  const [firstName, setFirstName] = useState(p.firstName ?? '');
  const [lastName, setLastName] = useState(p.lastName ?? '');
  const [country, setCountry] = useState(p.country);
  const [currency, setCurrency] = useState(p.currency);
  const w = useWrite('profil');
  const photo = useWrite('photo');

  async function pickPhoto() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8, exif: false });
    if (r.canceled || !r.assets[0]) return;
    // Photo réduite et réencodée en JPEG : plus légère, et sans ses métadonnées (dont la position GPS).
    let uri: string;
    try {
      uri = (await manipulateAsync(r.assets[0].uri, [{ resize: { width: 512 } }], { compress: 0.7, format: SaveFormat.JPEG })).uri;
    } catch {
      return photo.setError('Impossible de préparer cette photo.');
    }
    if (await photo.run((repo) => repo.setAvatar(uri, 'image/jpeg'), { uri })) notify('Photo de profil mise à jour');
  }

  async function save() {
    if (!firstName.trim()) return w.setError('Indiquez votre prénom.');
    if (await w.run((repo) => repo.saveProfile({ firstName, lastName, country, currency }), { firstName, lastName, country, currency })) {
      notify('Profil enregistré');
      router.back();
    }
  }

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 10 }}>
        <Pressable onPress={pickPhoto} disabled={photo.busy} accessibilityRole="button" accessibilityLabel="Changer ma photo de profil">
          <Avatar size={110} />
        </Pressable>
        <Pressable onPress={pickPhoto} disabled={photo.busy} accessibilityRole="button" hitSlop={10} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: C.violet, fontWeight: '700', fontSize: 16 }}>{photo.busy ? 'Envoi de la photo…' : 'Changer ma photo'}</Text>
        </Pressable>
        {photo.error ? <Status tone="risque">{photo.error}</Status> : null}
      </View>

      <Card>
        <Field label="Prénom" icon="person-outline" value={firstName} onChangeText={setFirstName} />
        <Field label="Nom" icon="person-outline" value={lastName} onChangeText={setLastName} />
        <TileChoice label="Pays" rowIcon="earth-outline" value={country}
          onChange={(c) => { setCountry(c); setCurrency(countryOf(c).currency); }}
          options={COUNTRIES.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}`, icon: 'flag-outline' as const }))} />
        <TileChoice label="Monnaie" rowIcon="cash-outline" value={currency} onChange={setCurrency}
          options={Object.entries(CURRENCIES).map(([code, c]) => ({ value: code, label: `${c.name} (${c.long})`, icon: 'cash-outline' as const }))} />
        {currency !== p.currency ? (
          <Status tone="attention">Les montants déjà notés ne sont pas convertis : ils s’afficheront dans la nouvelle monnaie.</Status>
        ) : null}
      </Card>

      {w.error ? <Status tone="risque">{w.error}</Status> : null}
      <Button label="Enregistrer" disabled={w.busy} onPress={() => void save()} />
      <Button label="Convertisseur de devises" variant="secondaire" icon="swap-horizontal-outline" onPress={() => router.push('/convertisseur')} />
    </Screen>
  );
}
