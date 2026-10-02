import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Locale, OwnerListingDto, SelfSelectableRole, UserDto } from '@rental/contracts';
import {
  createSession,
  recordAgeDeclaration,
  recordConsent,
  requestAccountDeletion,
  switchRole,
  type DeviceInfo,
  type SessionEnvelope,
} from '../src/auth/api';
import { loadDeviceInfo } from '../src/auth/deviceIdentity';
import { FirebasePhoneOtpProvider } from '../src/auth/phoneOtpProvider';
import { clearSession, loadSession, saveSession } from '../src/auth/sessionStore';
import { translations } from '../src/i18n';
import { listMyListings } from '../src/listings/listingApi';
import { theme } from '../src/theme';

const roles: SelfSelectableRole[] = ['seeker', 'owner', 'pg_manager'];
type OnboardingText = Record<keyof typeof translations.en.onboarding, string>;

export default function Home() {
  const provider = useRef(new FirebasePhoneOtpProvider()).current;
  const [locale, setLocale] = useState<Locale>('en');
  const text = translations[locale].onboarding;
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [role, setRole] = useState<SelfSelectableRole>('seeker');
  const [identityToken, setIdentityToken] = useState<string | null>(null);
  const [session, setSession] = useState<SessionEnvelope | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [ownerListings, setOwnerListings] = useState<OwnerListingDto[]>([]);

  useEffect(() => {
    Promise.all([
      loadDeviceInfo(platformName(), {
        ...(process.env.EXPO_PUBLIC_APP_ENV ? { appEnv: process.env.EXPO_PUBLIC_APP_ENV } : {}),
        ...(process.env.EXPO_PUBLIC_DEV_DEVICE_ID
          ? { devDeviceId: process.env.EXPO_PUBLIC_DEV_DEVICE_ID }
          : {}),
      }),
      loadSession(),
    ])
      .then(([loadedDevice, stored]) => {
        setDevice(loadedDevice);
        if (stored) {
          setIdentityToken(stored.identityToken);
          setSession({
            user: stored.user,
            permissions: [],
            requiredConsents: [],
            remoteConfig: {
              legalVersions: {
                terms: 'stored',
                privacy: 'stored',
                age: process.env.EXPO_PUBLIC_LEGAL_AGE_VERSION ?? 'age-draft',
              },
            },
          });
          setLocale(stored.user.language);
          setRole(stored.user.activeRole);
          if (stored.user.activeRole === 'owner' || stored.user.activeRole === 'pg_manager') {
            void listMyListings(stored.identityToken)
              .then(setOwnerListings)
              .catch(() => setOwnerListings([]));
          }
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : translations[locale].state.error);
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = () =>
    run(async () => {
      if (!device) throw new Error(translations[locale].state.loading);
      const gate = await provider.start(phone, device);
      setMessage(gate.fictionalTestNumber ? text.fictionalReady : text.resendReady);
    });

  const verifyOtp = () =>
    run(async () => {
      if (!device) throw new Error(translations[locale].state.loading);
      const token = await provider.confirm(otp);
      const created = await createSession(token, { language: locale, activeRole: role, device });
      await Promise.all(
        created.requiredConsents.map((consent) =>
          recordConsent(token, {
            consentType: consent.consentType,
            version: consent.version,
            granted: true,
            language: locale,
            source: 'mobile_onboarding',
          }),
        ),
      );
      setIdentityToken(token);
      setSession(created);
      await saveSession(token, created.user);
    });

  const acceptAge = () =>
    run(async () => {
      if (!identityToken || !session) return;
      const version = session.remoteConfig.legalVersions.age;
      const updated = await recordAgeDeclaration(identityToken, version);
      const next = { ...session, user: updated.user };
      setSession(next);
      await saveSession(identityToken, updated.user);
    });

  const changeRole = (nextRole: SelfSelectableRole) =>
    run(async () => {
      if (!identityToken || !session) return;
      const updated = await switchRole(identityToken, nextRole);
      const next = { ...session, user: updated.user };
      setRole(nextRole);
      setSession(next);
      await saveSession(identityToken, updated.user);
      if (nextRole === 'owner' || nextRole === 'pg_manager') {
        setOwnerListings(await listMyListings(identityToken));
      } else {
        setOwnerListings([]);
      }
    });

  const deleteAccount = () =>
    run(async () => {
      if (!identityToken) return;
      await requestAccountDeletion(identityToken);
      setMessage(text.deletionRequested);
    });

  const signOut = () =>
    run(async () => {
      await provider.signOut();
      await clearSession();
      setIdentityToken(null);
      setSession(null);
    });

  if (loading) return <Centered text={translations[locale].state.loading} />;
  if (session && !session.user.age18Declared) {
    return (
      <AgeDeclaration
        text={text}
        busy={busy}
        message={message}
        error={error}
        onAccept={acceptAge}
        onDelete={deleteAccount}
        onSignOut={signOut}
      />
    );
  }
  if (session) {
    return (
      <Settings
        text={text}
        user={session.user}
        listings={ownerListings}
        busy={busy}
        message={message}
        error={error}
        onRole={changeRole}
        onDelete={deleteAccount}
        onSignOut={signOut}
        onCreateListing={() => router.push('/listing-wizard' as never)}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>
        {text.title}
      </Text>
      <Text style={styles.subtitle}>{text.subtitle}</Text>
      <PrimaryButton
        title={translations[locale].discovery.explore}
        busy={busy}
        onPress={() => router.push('/explore' as never)}
      />
      <Segmented
        label={text.language}
        values={[
          ['en', 'English'],
          ['hi', 'हिन्दी'],
        ]}
        selected={locale}
        onSelect={(value) => setLocale(value as Locale)}
      />
      <Field
        label={text.city}
        value={city}
        placeholder={text.cityPlaceholder}
        onChangeText={setCity}
      />
      <Field
        label={text.phone}
        value={phone}
        placeholder={text.phonePlaceholder}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      <Segmented
        label={text.role}
        values={[
          ['seeker', text.seekerRole],
          ['owner', text.ownerRole],
          ['pg_manager', text.pgManagerRole],
        ]}
        selected={role}
        onSelect={(value) => setRole(value as SelfSelectableRole)}
      />
      <PrimaryButton title={text.sendOtp} busy={busy} onPress={sendOtp} />
      <Field
        label={text.otp}
        value={otp}
        placeholder={text.otpPlaceholder}
        onChangeText={setOtp}
        keyboardType="number-pad"
      />
      <PrimaryButton title={text.verifyOtp} busy={busy} onPress={verifyOtp} />
      <Text style={styles.disclosure}>{text.privacyCopy}</Text>
      <Feedback message={message} error={error} />
    </ScrollView>
  );
}

function AgeDeclaration({
  text,
  busy,
  message,
  error,
  onAccept,
  onDelete,
  onSignOut,
}: {
  text: OnboardingText;
  busy: boolean;
  message: string;
  error: string;
  onAccept: () => void;
  onDelete: () => void;
  onSignOut: () => void;
}) {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        {text.ageTitle}
      </Text>
      <Text style={styles.subtitle}>{text.ageCopy}</Text>
      <PrimaryButton title={text.accept} busy={busy} onPress={onAccept} />
      <PrimaryButton title={text.deleteAccount} busy={busy} onPress={onDelete} danger />
      <PrimaryButton title={text.signOut} busy={busy} onPress={onSignOut} />
      <Feedback message={message} error={error} />
    </View>
  );
}

function Settings({
  text,
  user,
  listings,
  busy,
  message,
  error,
  onRole,
  onDelete,
  onSignOut,
  onCreateListing,
}: {
  text: OnboardingText;
  user: UserDto;
  listings: OwnerListingDto[];
  busy: boolean;
  message: string;
  error: string;
  onRole: (role: SelfSelectableRole) => void;
  onDelete: () => void;
  onSignOut: () => void;
  onCreateListing: () => void;
}) {
  const canPost = user.activeRole === 'owner' || user.activeRole === 'pg_manager';
  const discoveryText = translations[user.language].discovery;
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        {text.settingsTitle}
      </Text>
      <Text style={styles.subtitle}>
        {text.signedInAs}: {user.phoneMasked ?? user.id}
      </Text>
      <Info label={text.phoneVerified} value={user.phoneVerified ? text.yes : text.no} />
      <Info label={text.activeRole} value={roleLabel(text, user.activeRole)} />
      <Info label={text.marketingConsent} value={text.off} />
      {canPost && <OwnerEditStatus text={text} listings={listings} />}
      <PrimaryButton
        title={discoveryText.explore}
        busy={busy}
        onPress={() => router.push('/explore' as never)}
      />
      <PrimaryButton
        title={discoveryText.favorites}
        busy={busy}
        onPress={() => router.push('/favorites' as never)}
      />
      <PrimaryButton
        title={discoveryText.savedSearches}
        busy={busy}
        onPress={() => router.push('/saved-searches' as never)}
      />
      <PrimaryButton
        title={translations[user.language].interaction.conversations}
        busy={busy}
        onPress={() => router.push('/conversations' as never)}
      />
      <View style={styles.row}>
        {roles.map((item) => (
          <Pressable
            key={item}
            accessibilityRole="button"
            onPress={() => onRole(item)}
            style={[styles.choice, item === user.activeRole && styles.choiceSelected]}
          >
            <Text
              style={[styles.choiceText, item === user.activeRole && styles.choiceTextSelected]}
            >
              {roleLabel(text, item)}
            </Text>
          </Pressable>
        ))}
      </View>
      {canPost && (
        <PrimaryButton
          title={text.ownerDashboard}
          busy={busy}
          onPress={() => router.push('/owner-dashboard' as never)}
        />
      )}
      {canPost && (
        <PrimaryButton title={text.createListing} busy={busy} onPress={onCreateListing} />
      )}
      <PrimaryButton title={text.deleteAccount} busy={busy} onPress={onDelete} danger />
      <PrimaryButton title={text.signOut} busy={busy} onPress={onSignOut} />
      <Feedback message={message} error={error} />
    </ScrollView>
  );
}

function OwnerEditStatus({
  text,
  listings,
}: {
  text: OnboardingText;
  listings: OwnerListingDto[];
}) {
  const pending = listings.find((listing) => listing.pendingRevision);
  if (!pending?.pendingRevision) return null;
  const revision = pending.pendingRevision;
  const message =
    revision.status === 'manual_review'
      ? text.editPendingReview
      : revision.status === 'changes_required'
        ? text.editChangesRequired
        : text.editRejected;
  return <Info label={text.listingEditStatus} value={message} />;
}

function Field({
  label,
  value,
  placeholder,
  onChangeText,
  keyboardType,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChangeText: (value: string) => void;
  keyboardType?: 'default' | 'phone-pad' | 'number-pad';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        keyboardType={keyboardType ?? 'default'}
        onChangeText={onChangeText}
        placeholder={placeholder}
        style={styles.input}
        value={value}
      />
    </View>
  );
}

function Segmented({
  label,
  values,
  selected,
  onSelect,
}: {
  label: string;
  values: [string, string][];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {values.map(([value, title]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            onPress={() => onSelect(value)}
            style={[styles.choice, selected === value && styles.choiceSelected]}
          >
            <Text style={[styles.choiceText, selected === value && styles.choiceTextSelected]}>
              {title}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function PrimaryButton({
  title,
  busy,
  danger,
  onPress,
}: {
  title: string;
  busy: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[styles.button, danger && styles.dangerButton, busy && styles.disabled]}
    >
      {busy ? (
        <ActivityIndicator color={theme.colors.onPrimary} />
      ) : (
        <Text style={styles.buttonText}>{title}</Text>
      )}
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

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.info}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function Centered({ text }: { text: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={theme.colors.primary} />
      <Text>{text}</Text>
    </View>
  );
}

const roleLabel = (text: OnboardingText, role: SelfSelectableRole) =>
  role === 'owner' ? text.ownerRole : role === 'pg_manager' ? text.pgManagerRole : text.seekerRole;

const platformName = (): DeviceInfo['platform'] =>
  Platform.OS === 'android' || Platform.OS === 'ios' || Platform.OS === 'web'
    ? Platform.OS
    : 'unknown';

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
  field: { gap: theme.spacing.sm },
  label: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  input: {
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    color: theme.colors.text,
    fontSize: 16,
    minHeight: 48,
    padding: theme.spacing.md,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  choice: {
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
    justifyContent: 'center',
  },
  choiceSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  choiceText: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  choiceTextSelected: { color: theme.colors.onPrimary },
  button: {
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.sm,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
  },
  dangerButton: { backgroundColor: theme.colors.danger },
  disabled: { opacity: 0.65 },
  buttonText: { color: theme.colors.onPrimary, fontSize: 16, fontWeight: '700' },
  disclosure: { color: theme.colors.muted, fontSize: 13, lineHeight: 19 },
  feedback: { borderRadius: theme.radius.sm, fontSize: 14, padding: theme.spacing.md },
  error: { backgroundColor: '#FEF3F2', color: theme.colors.danger },
  success: { backgroundColor: '#ECFDF3', color: '#067647' },
  info: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    padding: theme.spacing.md,
  },
  infoValue: { color: theme.colors.muted, fontSize: 15, marginTop: theme.spacing.xs },
});
