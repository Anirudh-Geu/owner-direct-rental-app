import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { PublicListingDto } from '@rental/contracts';
import { theme } from '../theme';
import { locationLabel, rentLabel } from './discoveryApi';

export function ListingCard({
  listing,
  favorite,
  onPress,
  onFavorite,
}: {
  listing: PublicListingDto;
  favorite?: boolean;
  onPress: () => void;
  onFavorite?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${listing.title ?? 'listing'}`}
      onPress={onPress}
      style={styles.card}
    >
      {listing.coverPhoto ? (
        <Image source={{ uri: listing.coverPhoto.urls.thumbnail }} style={styles.photo} />
      ) : (
        <View style={[styles.photo, styles.photoFallback]}>
          <Text style={styles.photoFallbackText}>No photo</Text>
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.headerRow}>
          <Text numberOfLines={2} style={styles.title}>
            {listing.title ?? 'Untitled listing'}
          </Text>
          {onFavorite ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={favorite ? 'Remove from favorites' : 'Save to favorites'}
              hitSlop={10}
              onPress={(event) => {
                event.stopPropagation();
                onFavorite();
              }}
              style={styles.favoriteButton}
            >
              <Text style={styles.favoriteText}>{favorite ? '♥' : '♡'}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.rent}>{rentLabel(listing)}</Text>
        <Text numberOfLines={1} style={styles.muted}>
          {locationLabel(listing) || 'Approximate area'}
        </Text>
        <View style={styles.chips}>
          <Text style={styles.chip}>{listing.zeroBrokerageLabel}</Text>
          <Text style={styles.chip}>
            {listing.publisherType === 'pg_manager' ? 'PG manager' : 'Owner listed'}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.md,
    padding: theme.spacing.sm,
  },
  photo: { backgroundColor: '#F2F4F7', borderRadius: theme.radius.sm, height: 112, width: 112 },
  photoFallback: { alignItems: 'center', justifyContent: 'center' },
  photoFallbackText: { color: theme.colors.muted, fontSize: 12 },
  body: { flex: 1, gap: theme.spacing.xs, minWidth: 0 },
  headerRow: { alignItems: 'flex-start', flexDirection: 'row', gap: theme.spacing.sm },
  title: { color: theme.colors.text, flex: 1, fontSize: 16, fontWeight: '700', lineHeight: 21 },
  rent: { color: theme.colors.primary, fontSize: 15, fontWeight: '700' },
  muted: { color: theme.colors.muted, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs, marginTop: theme.spacing.xs },
  chip: {
    backgroundColor: '#ECFDF3',
    borderRadius: theme.radius.sm,
    color: '#067647',
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 4,
  },
  favoriteButton: {
    alignItems: 'center',
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
  },
  favoriteText: { color: theme.colors.primary, fontSize: 22, fontWeight: '700' },
});
