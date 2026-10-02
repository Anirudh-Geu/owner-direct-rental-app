import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type {
  OwnerDashboardResponse,
  OwnerInventoryUnitDto,
  OwnerListingDto,
} from '@rental/contracts';
import { loadSession } from '../src/auth/sessionStore';
import { translations } from '../src/i18n';
import {
  applyOwnerListingOperation,
  createInventoryUnit,
  getOwnerDashboard,
  listInventoryUnits,
  updateInventoryUnit,
} from '../src/listings/listingApi';
import { theme } from '../src/theme';

export default function OwnerDashboard() {
  const [token, setToken] = useState<string | null>(null);
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const [data, setData] = useState<OwnerDashboardResponse | null>(null);
  const [units, setUnits] = useState<Record<string, OwnerInventoryUnitDto[]>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [beds, setBeds] = useState('1');
  const text = translations[locale].owner;
  const stateText = translations[locale].state;

  const refresh = useCallback(async () => {
    const stored = await loadSession();
    if (!stored) throw new Error(stateText.error);
    setToken(stored.identityToken);
    setLocale(stored.user.language);
    const dashboard = await getOwnerDashboard(stored.identityToken);
    setData(dashboard);
    const unitEntries = await Promise.all(
      dashboard.listings
        .filter(
          (listing) => listing.category === 'pg_hostel_bed' || listing.category === 'shared_room',
        )
        .slice(0, 5)
        .map(
          async (listing) =>
            [
              listing.id,
              (await listInventoryUnits(stored.identityToken, listing.id)).results,
            ] as const,
        ),
    );
    setUnits(Object.fromEntries(unitEntries));
  }, [stateText.error]);

  useEffect(() => {
    run(refresh);
  }, [refresh]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : stateText.error);
    } finally {
      setBusy(false);
    }
  };

  const operate = (
    listing: OwnerListingDto,
    operation: 'pause' | 'renew' | 'mark-rented' | 'republish',
  ) =>
    run(async () => {
      if (!token) throw new Error(stateText.error);
      await applyOwnerListingOperation(token, listing.id, operation, {
        expectedVersion: listing.version,
        ...(operation === 'renew' || operation === 'republish'
          ? { availabilityDate: new Date().toISOString() }
          : {}),
      });
      setMessage(text.operationDone);
      await refresh();
    });

  const saveUnit = (listing: OwnerListingDto) =>
    run(async () => {
      if (!token) throw new Error(stateText.error);
      const existing = units[listing.id]?.[0];
      const availableBeds = Math.max(0, Number.parseInt(beds, 10) || 0);
      if (existing) {
        await updateInventoryUnit(token, listing.id, existing.id, {
          expectedVersion: existing.version,
          availableBeds,
          status: availableBeds > 0 ? 'available' : 'occupied',
        });
      } else {
        await createInventoryUnit(token, listing.id, {
          expectedListingVersion: listing.version,
          status: availableBeds > 0 ? 'available' : 'occupied',
          availableBeds,
          totalBeds: Math.max(availableBeds, 1),
        });
      }
      setMessage(text.unitSaved);
      await refresh();
    });

  if (!data && busy) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text>{stateText.loading}</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        {text.title}
      </Text>
      <Text style={styles.subtitle}>{text.privateSafe}</Text>
      {data && (
        <>
          <View style={styles.grid}>
            <Metric label={text.live} value={data.totals.live} />
            <Metric label={text.paused} value={data.totals.paused} />
            <Metric label={text.occupied} value={data.totals.occupied} />
            <Metric label={text.needsAttention} value={data.totals.needsAttention} />
          </View>
          <View style={styles.card}>
            <Text style={styles.section}>{text.metrics}</Text>
            <Text style={styles.muted}>
              {text.contactRequests}: {data.metrics.contactRequests}
            </Text>
            <Text style={styles.muted}>
              {text.visitRequests}: {data.metrics.visitRequests}
            </Text>
            <Text style={styles.muted}>
              {text.responseRate}: {data.metrics.responseRatePct ?? 0}%
            </Text>
          </View>
          {data.leads?.length ? (
            <View style={styles.card}>
              <Text style={styles.section}>{text.leads}</Text>
              {data.leads.map((lead) => (
                <Pressable
                  key={lead.propertyId}
                  accessibilityRole="button"
                  onPress={() => router.push('/conversations' as never)}
                  style={styles.leadRow}
                >
                  <Text style={styles.cardTitle}>{lead.title ?? lead.propertyId}</Text>
                  <Text style={styles.muted}>
                    {text.contactRequests}: {lead.contactRequests} · {text.visitRequests}:{' '}
                    {lead.visitRequests} · {text.unreadMessages}: {lead.unreadMessages}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Text style={styles.section}>{text.listings}</Text>
          {data.listings.length === 0 && <Text style={styles.muted}>{text.noListings}</Text>}
          {data.listings.map((listing) => (
            <View key={listing.id} style={styles.card}>
              <Text style={styles.cardTitle}>{listing.draft.title ?? listing.category}</Text>
              <Text style={styles.muted}>
                {listing.status} · v{listing.version}
              </Text>
              <View style={styles.row}>
                {listing.status === 'live' && (
                  <SmallButton
                    title={text.pause}
                    busy={busy}
                    onPress={() => operate(listing, 'pause')}
                  />
                )}
                {listing.status === 'live' && (
                  <SmallButton
                    title={text.renew}
                    busy={busy}
                    onPress={() => operate(listing, 'renew')}
                  />
                )}
                {['live', 'paused', 'expired'].includes(listing.status) && (
                  <SmallButton
                    title={text.markRented}
                    busy={busy}
                    onPress={() => operate(listing, 'mark-rented')}
                  />
                )}
                {['paused', 'occupied', 'expired'].includes(listing.status) && (
                  <SmallButton
                    title={text.republish}
                    busy={busy}
                    onPress={() => operate(listing, 'republish')}
                  />
                )}
              </View>
              {(listing.category === 'pg_hostel_bed' || listing.category === 'shared_room') && (
                <View style={styles.inventory}>
                  <Text style={styles.label}>{text.inventory}</Text>
                  <Text style={styles.muted}>
                    {text.availableBeds}: {units[listing.id]?.[0]?.availableBeds ?? 0}
                  </Text>
                  <TextInput
                    accessibilityLabel={text.availableBeds}
                    keyboardType="number-pad"
                    onChangeText={setBeds}
                    style={styles.input}
                    value={beds}
                  />
                  <SmallButton
                    title={units[listing.id]?.[0] ? text.updateUnit : text.addUnit}
                    busy={busy}
                    onPress={() => saveUnit(listing)}
                  />
                </View>
              )}
            </View>
          ))}
        </>
      )}
      <Feedback message={message} error={error} />
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

function SmallButton({
  title,
  busy,
  onPress,
}: {
  title: string;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[styles.button, busy && styles.disabled]}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

function Feedback({ message, error }: { message?: string; error?: string }) {
  if (!message && !error) return null;
  return (
    <Text
      accessibilityRole={error ? 'alert' : 'text'}
      style={[styles.feedback, error ? styles.error : styles.success]}
    >
      {error || message}
    </Text>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.background,
  },
  container: {
    flexGrow: 1,
    backgroundColor: theme.colors.background,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  title: { color: theme.colors.text, fontSize: 28, fontWeight: '700', lineHeight: 34 },
  subtitle: { color: theme.colors.muted, fontSize: 16, lineHeight: 23 },
  section: { color: theme.colors.text, fontSize: 18, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  metric: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    minWidth: '46%',
    padding: theme.spacing.md,
  },
  metricValue: { color: theme.colors.text, fontSize: 24, fontWeight: '700' },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
  },
  cardTitle: { color: theme.colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: theme.colors.muted, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  button: {
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.sm,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: theme.spacing.md,
  },
  disabled: { opacity: 0.65 },
  buttonText: { color: theme.colors.onPrimary, fontSize: 14, fontWeight: '700' },
  inventory: {
    borderTopColor: theme.colors.border,
    borderTopWidth: 1,
    gap: theme.spacing.sm,
    paddingTop: theme.spacing.sm,
  },
  label: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  input: {
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    color: theme.colors.text,
    fontSize: 16,
    minHeight: 44,
    padding: theme.spacing.md,
  },
  feedback: { borderRadius: theme.radius.sm, fontSize: 14, padding: theme.spacing.md },
  error: { backgroundColor: '#FEF3F2', color: theme.colors.danger },
  success: { backgroundColor: '#ECFDF3', color: '#067647' },
  leadRow: {
    borderTopColor: theme.colors.border,
    borderTopWidth: 1,
    gap: theme.spacing.xs,
    paddingTop: theme.spacing.sm,
  },
});
