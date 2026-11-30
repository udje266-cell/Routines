import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { useFinance } from '@/data/finance-context';

import { C } from './ui';

/** Photo de profil (ou initiales sur fond violet clair). */
export function Avatar({ size = 44 }: { size?: number }) {
  const { snapshot, repo } = useFinance();
  const p = snapshot?.profile;
  const path = p?.avatarPath ?? null;
  // Adresse temporaire de la photo, rattachée au chemin demandé (une ancienne photo ne s'affiche jamais).
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null);
  const url = path && loaded?.path === path ? loaded.url : null;

  useEffect(() => {
    if (!path || !repo) return;
    let alive = true;
    repo.avatarUrl(path).then((u) => alive && setLoaded({ path, url: u })).catch(() => alive && setLoaded({ path, url: null }));
    return () => {
      alive = false;
    };
  }, [path, repo]);

  const initials = `${p?.firstName?.[0] ?? ''}${p?.lastName?.[0] ?? ''}`.toUpperCase() || '🙂';
  const box = { width: size, height: size, borderRadius: size / 2 };
  return url ? (
    <Image source={{ uri: url }} style={box} accessibilityLabel="Ma photo de profil" />
  ) : (
    <View style={[box, { backgroundColor: C.lavande, alignItems: 'center', justifyContent: 'center' }]} accessibilityLabel="Mon profil">
      <Text style={{ color: C.violet, fontWeight: '800', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}
