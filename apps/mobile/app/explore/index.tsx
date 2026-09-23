import { useCallback, useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ListingCategory, PublicListingDto, PublicMapPointDto } from '@rental/contracts';
import { loadSession } from '../../src/auth/sessionStore';
import { translations } from '../../src/i18n';
import { theme } from '../../src/theme';
import { ListingCard } from '../../src/discovery/ListingCard';
import {
  addFavorite,
  createSavedSearch,
  discoverListings,
  getMapListings,
  locationLabel,
  removeFavorite,
  searchListings,
  type DiscoveryFilters,
} from '../../src/discovery/discoveryApi';

const categories: ListingCategory[] = [
  'pg_hostel_bed',
  'shared_room',
  'independent_room',
  'studio_1rk',
  'flat',
  'independent_house',
];

export default function ExploreScreen() {
  const text = translations.en.discovery;
  const [token, setToken] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [category, setCategory] = useState<ListingCategory | ''>('');
  const [maxRent, setMaxRent] = useState('');
  const [zeroOnly, setZeroOnly] = useState(true);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const [results, setResults] = useState<PublicListingDto[]>([]);
  const [mapResults, setMapResults] = useState<PublicMapPointDto[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const filters = useMemo<DiscoveryFilters>(
    () => ({
      ...(query.trim() ? { q: query.trim() } : {}),
      ...(city.trim() ? { city: city.trim() } : {}),
      ...(category ? { category } : {}),
      ...(maxRent.trim() ? { maxRent: Number(maxRent) } : {}),
      ...(zeroOnly ? { zeroBrokerageOnly: true } : {}),
      limit: 20,
    }),
    [category, city, maxRent, query, zeroOnly],
  );

  const load = useCallback(
    async (append = false) => {
      setError('');
      setMessage('');
      if (!append) setLoading(true);
      try {
        const requestFilters = {
          ...filters,
          ...(append && nextCursor ? { cursor: nextCursor } : {}),
        };
        const page = query.trim()
          ? await searchListings(requestFilters)
          : await discoverListings(requestFilters);
        setResults((current) => (append ? [...current, ...page.results] : page.results));
        setNextCursor(page.nextCursor);
        setMapResults(await getMapListings({ ...filters, limit: 100 }));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : text.error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filters, nextCursor, query, text.error],
  );

  useEffect(() => {
    void loadSession().then((stored) => setToken(stored?.identityToken ?? null));
  }, []);

  useEffect(() => {
    void load(false);
  }, [filters]);

  const refresh = () => {
    setRefreshing(true);
    void load(false);
  };

  const toggleFavorite = async (listingId: string) => {
    if (!token) {
      setMessage(text.signInRequired);
      return;
    }
    const next = new Set(favorites);
    if (next.has(listingId)) {
      next.delete(listingId);
      setFavorites(next);
      await removeFavorite(token, listingId);
      return;
    }
    next.add(listingId);
    setFavorites(next);
    await addFavorite(token, listingId);
  };

  const saveSearch = async () => {
    if (!token) {
      setMessage(text.signInRequired);
      return;
    }
    await createSavedSearch(token, {
      name: query.trim() || city.trim() || text.defaultSavedSearchName,
      filters: {
        ...(query.trim() ? { q: query.trim() } : {}),
        ...(city.trim() ? { city: city.trim() } : {}),
        ...(category ? { category } : {}),
        ...(maxRent.trim() ? { maxRent: Number(maxRent) } : {}),
        ...(zeroOnly ? { zeroBrokerageOnly: true } : {}),
      },
    });
    setMessage(text.savedSearchCreated);
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={styles.filterBar}
        contentContainerStyle={styles.filterContent}
      >
        <TextInput
          accessibilityLabel={text.search}
          placeholder={text.searchPlaceholder}
          value={query}
          onChangeText={setQuery}
          style={styles.searchInput}
          returnKeyType="search"
        />
        <TextInput
          accessibilityLabel={text.city}
          placeholder={text.city}
          value={city}
          onChangeText={setCity}
          style={styles.smallInput}
        />
        <TextInput
          accessibilityLabel={text.maxRent}
          keyboardType="number-pad"
          placeholder={text.maxRent}
          value={maxRent}
          onChangeText={setMaxRent}
          style={styles.smallInput}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => setZeroOnly((value) => !value)}
          style={[styles.filterButton, zeroOnly && styles.filterSelected]}
        >
          <Text style={[styles.filterText, zeroOnly && styles.filterTextSelected]}>{text.zeroOnly}</Text>
        </Pressable>
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryBar}>
        <Choice selected={!category} title={text.all} onPress={() => setCategory('')} />
        {categories.map((item) => (
          <Choice
            key={item}
            selected={category === item}
            title={text.categories[item]}
            onPress={() => setCategory(item)}
          />
        ))}
      </ScrollView>
      <View style={styles.toolbar}>
        <View style={styles.segment}>
          <Choice selected={mode === 'list'} title={text.list} onPress={() => setMode('list')} />
          <Choice selected={mode === 'map'} title={text.map} onPress={() => setMode('map')} />
        </View>
        <Pressable accessibilityRole="button" onPress={saveSearch} style={styles.saveButton}>
          <Text style={styles.saveButtonText}>{text.saveSearch}</Text>
        </Pressable>
      </View>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text>{text.loading}</Text>
        </View>
      ) : mode === 'map' ? (
        <FlatList
          data={mapResults}
          keyExtractor={(item) => item.listingId}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListEmptyComponent={<Text style={styles.empty}>{text.empty}</Text>}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/listings/${item.listingId}` as never)}
              style={styles.mapPoint}
            >
              <Text style={styles.title}>{item.title ?? text.untitled}</Text>
              <Text style={styles.muted}>{locationLabel(item)}</Text>
              <Text style={styles.muted}>
                {item.location.approximateGeo.latitude.toFixed(3)}, {item.location.approximateGeo.longitude.toFixed(3)}
              </Text>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListEmptyComponent={<Text style={styles.empty}>{text.empty}</Text>}
          onEndReached={() => {
            if (nextCursor && !loading) void load(true);
          }}
          renderItem={({ item }) => (
            <ListingCard
              listing={item}
              favorite={favorites.has(item.id)}
              onFavorite={() => void toggleFavorite(item.id)}
              onPress={() => router.push(`/listings/${item.id}` as never)}
            />
          )}
        />
      )}
    </View>
  );
}

function Choice({ selected, title, onPress }: { selected: boolean; title: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.filterButton, selected && styles.filterSelected]}
    >
      <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.colors.background, flex: 1 },
  filterBar: { maxHeight: 72 },
  filterContent: { gap: theme.spacing.sm, padding: theme.spacing.md },
  searchInput: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, minHeight: 48, minWidth: 220, paddingHorizontal: theme.spacing.md },
  smallInput: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, minHeight: 48, minWidth: 120, paddingHorizontal: theme.spacing.md },
  filterButton: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, justifyContent: 'center', minHeight: 44, paddingHorizontal: theme.spacing.md },
  filterSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  filterText: { color: theme.colors.text, fontWeight: '700' },
  filterTextSelected: { color: theme.colors.onPrimary },
  categoryBar: { gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.sm },
  toolbar: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.sm },
  segment: { flexDirection: 'row', gap: theme.spacing.sm },
  saveButton: { minHeight: 44, justifyContent: 'center' },
  saveButtonText: { color: theme.colors.primary, fontWeight: '700' },
  message: { color: '#067647', paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.sm },
  error: { color: theme.colors.danger, paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.sm },
  centered: { alignItems: 'center', flex: 1, gap: theme.spacing.sm, justifyContent: 'center' },
  list: { gap: theme.spacing.md, padding: theme.spacing.md },
  empty: { color: theme.colors.muted, padding: theme.spacing.lg, textAlign: 'center' },
  mapPoint: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, gap: theme.spacing.xs, padding: theme.spacing.md },
  title: { color: theme.colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: theme.colors.muted },
});
