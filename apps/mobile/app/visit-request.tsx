import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { loadSession } from '../src/auth/sessionStore';
import { createVisitRequest } from '../src/interactions/interactionsApi';
import { translations } from '../src/i18n';
import { theme } from '../src/theme';

const defaultWindow = () => {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
};

export default function VisitRequestScreen() {
  const { propertyId } = useLocalSearchParams<{ propertyId: string }>();
  const [token, setToken] = useState('');
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const [startsAt, setStartsAt] = useState(defaultWindow().startsAt);
  const [endsAt, setEndsAt] = useState(defaultWindow().endsAt);
  const [visitorCount, setVisitorCount] = useState('1');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const text = translations[locale].interaction;

  useEffect(() => {
    void loadSession().then((stored) => {
      if (!stored) {
        setError(text.signInRequired);
        return;
      }
      setToken(stored.identityToken);
      setLocale(stored.user.language);
    });
  }, [text.signInRequired]);

  const submit = async () => {
    if (!propertyId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await createVisitRequest(token, {
        propertyId,
        dateWindows: [{ startsAt, endsAt }],
        visitorCount: Math.max(1, Number.parseInt(visitorCount, 10) || 1),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setMessage(text.visitRequested);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : translations[locale].state.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        {text.scheduleVisit}
      </Text>
      <Text style={styles.warning}>{text.safetyWarning}</Text>
      <Field label={text.startsAt} value={startsAt} onChangeText={setStartsAt} />
      <Field label={text.endsAt} value={endsAt} onChangeText={setEndsAt} />
      <Field
        label={text.visitorCount}
        value={visitorCount}
        onChangeText={setVisitorCount}
        keyboardType="number-pad"
      />
      <Field label={text.note} value={note} onChangeText={setNote} multiline />
      <Pressable
        accessibilityRole="button"
        disabled={busy || !token}
        onPress={submit}
        style={[styles.button, (busy || !token) && styles.disabled]}
      >
        {busy ? (
          <ActivityIndicator color={theme.colors.onPrimary} />
        ) : (
          <Text style={styles.buttonText}>{text.requestVisit}</Text>
        )}
      </Pressable>
      {message ? <Text style={styles.success}>{message}</Text> : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </ScrollView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  keyboardType,
  multiline,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  keyboardType?: 'default' | 'number-pad';
  multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType ?? 'default'}
        multiline={multiline}
        onChangeText={onChangeText}
        style={[styles.input, multiline && styles.multiline]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.background,
    flexGrow: 1,
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  title: { color: theme.colors.text, fontSize: 28, fontWeight: '700', lineHeight: 34 },
  warning: {
    backgroundColor: '#FFF7E6',
    borderRadius: theme.radius.sm,
    color: '#8A4B00',
    padding: theme.spacing.md,
  },
  field: { gap: theme.spacing.sm },
  label: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  input: {
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    color: theme.colors.text,
    minHeight: 48,
    padding: theme.spacing.md,
  },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  button: {
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.sm,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
  },
  disabled: { opacity: 0.65 },
  buttonText: { color: theme.colors.onPrimary, fontSize: 16, fontWeight: '700' },
  success: {
    backgroundColor: '#ECFDF3',
    borderRadius: theme.radius.sm,
    color: '#067647',
    padding: theme.spacing.md,
  },
  error: {
    backgroundColor: '#FEF3F2',
    borderRadius: theme.radius.sm,
    color: theme.colors.danger,
    padding: theme.spacing.md,
  },
});
