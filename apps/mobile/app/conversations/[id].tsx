import { useCallback, useEffect, useState } from 'react';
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
import type { ConversationDto, MessageDto, QuickQuestionKey } from '@rental/contracts';
import { loadSession } from '../../src/auth/sessionStore';
import {
  getConversation,
  listMessages,
  markConversationRead,
  sendQuickQuestion,
  sendTextMessage,
} from '../../src/interactions/interactionsApi';
import { translations } from '../../src/i18n';
import { theme } from '../../src/theme';

const quickQuestions: QuickQuestionKey[] = [
  'publisher_role_confirm',
  'brokerage_confirm',
  'availability_confirm',
  'complete_monthly_cost',
  'visit_request',
  'exact_location_request',
];

export default function ConversationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [token, setToken] = useState('');
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const [conversation, setConversation] = useState<ConversationDto | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const text = translations[locale].interaction;
  const stateText = translations[locale].state;

  const refresh = useCallback(async () => {
    if (!id) return;
    const stored = await loadSession();
    if (!stored) throw new Error(text.signInRequired);
    setToken(stored.identityToken);
    setLocale(stored.user.language);
    const [conversationData, messageData] = await Promise.all([
      getConversation(stored.identityToken, id),
      listMessages(stored.identityToken, id),
    ]);
    setConversation(conversationData);
    const ordered = [...messageData.messages].reverse();
    setMessages(ordered);
    const last = ordered.at(-1);
    if (last) await markConversationRead(stored.identityToken, id, last.id);
  }, [id, text.signInRequired]);

  useEffect(() => {
    setLoading(true);
    refresh()
      .catch((caught) => setError(caught instanceof Error ? caught.message : stateText.error))
      .finally(() => setLoading(false));
  }, [refresh, stateText.error]);

  const send = async () => {
    if (!id || !draft.trim()) return;
    setBusy(true);
    try {
      await sendTextMessage(token, id, draft.trim());
      setDraft('');
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : stateText.error);
    } finally {
      setBusy(false);
    }
  };

  const ask = async (key: QuickQuestionKey) => {
    if (!id) return;
    setBusy(true);
    try {
      await sendQuickQuestion(token, id, key);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : stateText.error);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={theme.colors.primary} />
        <Text>{stateText.loading}</Text>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text accessibilityRole="header" style={styles.title}>
          {text.chat}
        </Text>
        {conversation?.safetyWarning ? (
          <Text style={styles.warning}>{conversation.safetyWarning}</Text>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.quickRow}>
          {quickQuestions.map((key) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => ask(key)}
              style={styles.quickButton}
            >
              <Text style={styles.quickText}>{text.quickQuestions[key]}</Text>
            </Pressable>
          ))}
        </View>
        {messages.length === 0 ? <Text style={styles.muted}>{text.noMessages}</Text> : null}
        {messages.map((message) => (
          <View key={message.id} style={styles.messageCard}>
            <Text style={styles.messageText}>
              {message.type === 'quick_question' && message.quickQuestionKey
                ? text.quickQuestions[message.quickQuestionKey]
                : message.text}
            </Text>
            {message.advancePaymentDemand ? (
              <Text style={styles.warningInline}>{text.advancePaymentFlag}</Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
      <View style={styles.composer}>
        <TextInput
          accessibilityLabel={text.message}
          onChangeText={setDraft}
          placeholder={text.message}
          style={styles.input}
          value={draft}
        />
        <Pressable accessibilityRole="button" disabled={busy} onPress={send} style={styles.send}>
          <Text style={styles.sendText}>{text.send}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: theme.colors.background, flex: 1 },
  centered: {
    alignItems: 'center',
    backgroundColor: theme.colors.background,
    flex: 1,
    gap: theme.spacing.sm,
    justifyContent: 'center',
  },
  container: { gap: theme.spacing.md, padding: theme.spacing.lg, paddingBottom: theme.spacing.xl },
  title: { color: theme.colors.text, fontSize: 26, fontWeight: '700', lineHeight: 32 },
  muted: { color: theme.colors.muted, fontSize: 14, lineHeight: 20 },
  warning: {
    backgroundColor: '#FFF7E6',
    borderRadius: theme.radius.sm,
    color: '#8A4B00',
    padding: theme.spacing.md,
  },
  error: {
    backgroundColor: '#FEF3F2',
    borderRadius: theme.radius.sm,
    color: theme.colors.danger,
    padding: theme.spacing.md,
  },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  quickButton: {
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 8,
  },
  quickText: { color: theme.colors.text, fontSize: 13, fontWeight: '600' },
  messageCard: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    gap: theme.spacing.xs,
    padding: theme.spacing.md,
  },
  messageText: { color: theme.colors.text, fontSize: 15, lineHeight: 22 },
  warningInline: { color: theme.colors.danger, fontSize: 13, fontWeight: '700' },
  composer: {
    borderTopColor: theme.colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
  },
  input: {
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    color: theme.colors.text,
    flex: 1,
    minHeight: 44,
    paddingHorizontal: theme.spacing.md,
  },
  send: {
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.sm,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: theme.spacing.md,
  },
  sendText: { color: theme.colors.onPrimary, fontWeight: '700' },
});
