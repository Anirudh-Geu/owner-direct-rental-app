import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { PublicListingDto } from '@rental/contracts';
import { loadSession } from '../../src/auth/sessionStore';
import { translations } from '../../src/i18n';
import { theme } from '../../src/theme';
import {
  addFavorite,
  getPublicListing,
  locationLabel,
  removeFavorite,
  rentLabel,
} from '../../src/discovery/discoveryApi';
import { createContactRequest, createConversation } from '../../src/interactions/interactionsApi';

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const text = translations.en.discovery;
  const [listing, setListing] = useState<
    (PublicListingDto & { media: NonNullable<PublicListingDto['media']> }) | null
  >(null);
  const [token, setToken] = useState<string | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    void loadSession().then((stored) => setToken(stored?.identityToken ?? null));
  }, []);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    void getPublicListing(id)
      .then(setListing)
      .catch((caught) => setError(caught instanceof Error ? caught.message : text.error))
      .finally(() => setLoading(false));
  }, [id, text.error]);

  const toggleFavorite = async () => {
    if (!token || !listing) {
      setMessage(text.signInRequired);
      return;
    }
    if (favorite) {
      await removeFavorite(token, listing.id);
      setFavorite(false);
    } else {
      await addFavorite(token, listing.id);
      setFavorite(true);
    }
  };

  const requestContact = async () => {
    if (!token || !listing) {
      setMessage(text.signInRequired);
      return;
    }
    try {
      await createContactRequest(token, {
        propertyId: listing.id,
        message: text.contactDefaultMessage,
        requestPhoneReveal: false,
      });
      setMessage(text.contactRequested);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : text.error);
    }
  };

  const startChat = async () => {
    if (!token || !listing) {
      setMessage(text.signInRequired);
      return;
    }
    try {
      const conversation = await createConversation(token, {
        propertyId: listing.id,
        initialMessage: text.contactDefaultMessage,
      });
      router.push(`/conversations/${conversation.id}` as never);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : text.error);
    }
  };

  const scheduleVisit = () => {
    if (!token || !listing) {
      setMessage(text.signInRequired);
      return;
    }
    router.push(`/visit-request?propertyId=${encodeURIComponent(listing.id)}` as never);
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text>{text.loading}</Text>
      </View>
    );
  }
  if (error || !listing)
    return (
      <Text accessibilityRole="alert" style={styles.error}>
        {error || text.error}
      </Text>
    );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.gallery}
      >
        {listing.media.length ? (
          listing.media.map((asset) => (
            <Image key={asset.id} source={{ uri: asset.urls.display }} style={styles.heroImage} />
          ))
        ) : (
          <View style={[styles.heroImage, styles.photoFallback]}>
            <Text style={styles.muted}>{text.noPhoto}</Text>
          </View>
        )}
      </ScrollView>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={styles.title}>
            {listing.title ?? text.untitled}
          </Text>
          <Text style={styles.rent}>{rentLabel(listing)}</Text>
          <Text style={styles.muted}>{locationLabel(listing) || text.approximateArea}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={toggleFavorite}
          style={styles.favoriteButton}
        >
          <Text style={styles.favoriteText}>{favorite ? '♥' : '♡'}</Text>
        </Pressable>
      </View>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      <View style={styles.actionRow}>
        <ActionButton title={text.requestContact} onPress={requestContact} />
        <ActionButton title={text.chat} onPress={startChat} />
        <ActionButton title={text.scheduleVisit} onPress={scheduleVisit} />
      </View>
      {listing.safetyWarning ? (
        <Text accessibilityRole="text" style={styles.warning}>
          {listing.safetyWarning}
        </Text>
      ) : null}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{text.details}</Text>
        {listing.description ? <Text style={styles.bodyText}>{listing.description}</Text> : null}
        <Fact
          label={text.publisher}
          value={listing.publisherType === 'pg_manager' ? text.pgManager : text.owner}
        />
        <Fact label={text.zeroBrokerage} value={listing.zeroBrokerageLabel} />
        <Fact
          label={text.availability}
          value={
            listing.details.availabilityDate
              ? new Date(listing.details.availabilityDate).toLocaleDateString()
              : text.askOwner
          }
        />
        {listing.details.bhk !== undefined ? (
          <Fact label="BHK" value={String(listing.details.bhk)} />
        ) : null}
        {listing.details.furnishing ? (
          <Fact label={text.furnishing} value={listing.details.furnishing.replaceAll('_', ' ')} />
        ) : null}
      </View>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{text.safeLocation}</Text>
        <Text style={styles.bodyText}>{text.safeLocationCopy}</Text>
        {listing.location.approximateGeo ? (
          <Text style={styles.muted}>
            {listing.location.approximateGeo.latitude.toFixed(3)},{' '}
            {listing.location.approximateGeo.longitude.toFixed(3)}
          </Text>
        ) : null}
      </View>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{text.amenities}</Text>
        <View style={styles.chips}>
          {listing.amenities.map((item) => (
            <Text key={item} style={styles.chip}>
              {item}
            </Text>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

function ActionButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.actionButton}>
      <Text style={styles.actionButtonText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.colors.background, flex: 1 },
  content: { gap: theme.spacing.md, paddingBottom: theme.spacing.xl },
  centered: {
    alignItems: 'center',
    backgroundColor: theme.colors.background,
    flex: 1,
    gap: theme.spacing.sm,
    justifyContent: 'center',
  },
  gallery: { backgroundColor: '#F2F4F7' },
  heroImage: { height: 300, width: 390 },
  photoFallback: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg },
  headerText: { flex: 1, gap: theme.spacing.xs },
  title: { color: theme.colors.text, fontSize: 24, fontWeight: '800', lineHeight: 30 },
  rent: { color: theme.colors.primary, fontSize: 18, fontWeight: '800' },
  muted: { color: theme.colors.muted },
  favoriteButton: { alignItems: 'center', minHeight: 48, minWidth: 48, justifyContent: 'center' },
  favoriteText: { color: theme.colors.primary, fontSize: 28, fontWeight: '800' },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
  },
  actionButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.sm,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
  },
  actionButtonText: { color: theme.colors.onPrimary, fontWeight: '700' },
  warning: {
    backgroundColor: '#FFF7E6',
    borderRadius: theme.radius.sm,
    color: '#8A4B00',
    marginHorizontal: theme.spacing.lg,
    padding: theme.spacing.md,
  },
  section: { gap: theme.spacing.sm, paddingHorizontal: theme.spacing.lg },
  sectionTitle: { color: theme.colors.text, fontSize: 17, fontWeight: '800' },
  bodyText: { color: theme.colors.text, fontSize: 15, lineHeight: 22 },
  fact: {
    borderBottomColor: theme.colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
  },
  factLabel: { color: theme.colors.muted },
  factValue: {
    color: theme.colors.text,
    fontWeight: '700',
    marginLeft: theme.spacing.md,
    textAlign: 'right',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  chip: {
    backgroundColor: '#F2F4F7',
    borderRadius: theme.radius.sm,
    color: theme.colors.text,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 6,
  },
  message: { color: '#067647', paddingHorizontal: theme.spacing.lg },
  error: { color: theme.colors.danger, padding: theme.spacing.lg },
});
