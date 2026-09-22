import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import type { FavoriteListingDto } from '@rental/contracts';
import { loadSession } from '../src/auth/sessionStore';
import { translations } from '../src/i18n';
import { theme } from '../src/theme';
import { ListingCard } from '../src/discovery/ListingCard';
import { listFavorites, removeFavorite } from '../src/discovery/discoveryApi';

export default function FavoritesScreen() {
  const text = translations.en.discovery;
  const [token, setToken] = useState<string | null>(null);
  const [results, setResults] = useState<FavoriteListingDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (append = false, authToken = token) => {
      if (!authToken) {
        setLoading(false);
        return;
      }
      setError('');
      if (!append) setLoading(true);
      try {
        const page = await listFavorites(authToken, append ? nextCursor : undefined);
        setResults((current) => (append ? [...current, ...page.results] : page.results));
        setNextCursor(page.nextCursor);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : text.error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [nextCursor, text.error, token],
  );

  useEffect(() => {
    void loadSession().then((stored) => {
      setToken(stored?.identityToken ?? null);
      void load(false, stored?.identityToken ?? null);
    });
  }, []);

  const remove = async (listingId: string) => {
    if (!token) return;
    await removeFavorite(token, listingId);
    setResults((current) => current.filter((item) => item.listingId !== listingId));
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
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(false); }} />}
      ListHeaderComponent={error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      ListEmptyComponent={<Text style={styles.empty}>{text.noFavorites}</Text>}
      onEndReached={() => {
        if (nextCursor && !loading) void load(true);
      }}
      renderItem={({ item }) =>
        item.listing ? (
          <ListingCard
            listing={item.listing}
            favorite
            onFavorite={() => void remove(item.listingId)}
            onPress={() => router.push(`/listings/${item.listingId}` as never)}
          />
        ) : (
          <View style={styles.hidden}>
            <Text style={styles.hiddenTitle}>{text.hiddenFavorite}</Text>
            <Text style={styles.muted}>{text.hiddenFavoriteCopy}</Text>
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.colors.background, flex: 1 },
  list: { gap: theme.spacing.md, padding: theme.spacing.md },
  centered: { alignItems: 'center', backgroundColor: theme.colors.background, flex: 1, gap: theme.spacing.sm, justifyContent: 'center' },
  empty: { color: theme.colors.muted, padding: theme.spacing.lg, textAlign: 'center' },
  error: { color: theme.colors.danger },
  hidden: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, gap: theme.spacing.xs, padding: theme.spacing.md },
  hiddenTitle: { color: theme.colors.text, fontWeight: '800' },
  muted: { color: theme.colors.muted },
});
