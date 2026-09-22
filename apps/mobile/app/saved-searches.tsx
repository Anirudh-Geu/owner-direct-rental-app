import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { SavedSearchDto } from '@rental/contracts';
import { loadSession } from '../src/auth/sessionStore';
import { translations } from '../src/i18n';
import { theme } from '../src/theme';
import { deleteSavedSearch, listSavedSearches, updateSavedSearch } from '../src/discovery/discoveryApi';

export default function SavedSearchesScreen() {
  const text = translations.en.discovery;
  const [token, setToken] = useState<string | null>(null);
  const [results, setResults] = useState<SavedSearchDto[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async (authToken = token) => {
    if (!authToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const page = await listSavedSearches(authToken);
      setResults(page.results);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSession().then((stored) => {
      setToken(stored?.identityToken ?? null);
      void load(stored?.identityToken ?? null);
    });
  }, []);

  const remove = async (id: string) => {
    if (!token) return;
    await deleteSavedSearch(token, id);
    setResults((current) => current.filter((item) => item.id !== id));
  };

  const saveName = async (item: SavedSearchDto) => {
    if (!token) return;
    const saved = await updateSavedSearch(token, item.id, {
      expectedVersion: item.version,
      name: editingName,
    });
    setResults((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)));
    setEditingId(null);
    setEditingName('');
  };

  if (!token && !loading) return <Text style={styles.empty}>{text.signInRequired}</Text>;
  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text>{text.loading}</Text>
      </View>
    );
  }

  return (
    <FlatList
      style={styles.screen}
      data={results}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      ListHeaderComponent={error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      ListEmptyComponent={<Text style={styles.empty}>{text.noSavedSearches}</Text>}
      renderItem={({ item }) => (
        <View style={styles.row}>
          {editingId === item.id ? (
            <TextInput
              accessibilityLabel={text.savedSearchName}
              autoFocus
              value={editingName}
              onChangeText={setEditingName}
              style={styles.input}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/explore?city=${encodeURIComponent(item.filters.city ?? '')}` as never)}
              style={styles.body}
            >
              <Text style={styles.title}>{item.name}</Text>
              <Text style={styles.muted}>{summary(item)}</Text>
            </Pressable>
          )}
          <View style={styles.actions}>
            {editingId === item.id ? (
              <Pressable accessibilityRole="button" onPress={() => void saveName(item)} style={styles.action}>
                <Text style={styles.actionText}>{text.save}</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setEditingId(item.id);
                  setEditingName(item.name);
                }}
                style={styles.action}
              >
                <Text style={styles.actionText}>{text.rename}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={() => void remove(item.id)} style={styles.action}>
              <Text style={[styles.actionText, styles.deleteText]}>{text.delete}</Text>
            </Pressable>
          </View>
        </View>
      )}
    />
  );
}

const summary = (item: SavedSearchDto) =>
  [item.filters.q, item.filters.city, item.filters.locality, item.filters.category]
    .filter(Boolean)
    .join(' · ') || 'All live zero-brokerage listings';

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.colors.background, flex: 1 },
  list: { gap: theme.spacing.md, padding: theme.spacing.md },
  centered: { alignItems: 'center', backgroundColor: theme.colors.background, flex: 1, gap: theme.spacing.sm, justifyContent: 'center' },
  empty: { color: theme.colors.muted, padding: theme.spacing.lg, textAlign: 'center' },
  error: { color: theme.colors.danger },
  row: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, gap: theme.spacing.sm, padding: theme.spacing.md },
  body: { gap: theme.spacing.xs, minHeight: 48 },
  title: { color: theme.colors.text, fontSize: 16, fontWeight: '800' },
  muted: { color: theme.colors.muted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  action: { justifyContent: 'center', minHeight: 44, paddingHorizontal: theme.spacing.sm },
  actionText: { color: theme.colors.primary, fontWeight: '800' },
  deleteText: { color: theme.colors.danger },
  input: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, minHeight: 48, paddingHorizontal: theme.spacing.md },
});
