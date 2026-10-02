import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ConversationDto } from '@rental/contracts';
import { loadSession } from '../src/auth/sessionStore';
import { listConversations } from '../src/interactions/interactionsApi';
import { translations } from '../src/i18n';
import { theme } from '../src/theme';

export default function ConversationsScreen() {
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const text = translations[locale].interaction;
  const stateText = translations[locale].state;

  const refresh = useCallback(async () => {
    const stored = await loadSession();
    if (!stored) throw new Error(text.signInRequired);
    setLocale(stored.user.language);
    const data = await listConversations(stored.identityToken);
    setConversations(data.results);
  }, [text.signInRequired]);

  useEffect(() => {
    setLoading(true);
    refresh()
      .catch((caught) => setError(caught instanceof Error ? caught.message : stateText.error))
      .finally(() => setLoading(false));
  }, [refresh, stateText.error]);

  if (loading) {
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
        {text.conversations}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!error && conversations.length === 0 ? (
        <Text style={styles.muted}>{text.noConversations}</Text>
      ) : null}
      {conversations.map((conversation) => (
        <Pressable
          key={conversation.id}
          accessibilityRole="button"
          onPress={() => router.push(`/conversations/${conversation.id}` as never)}
          style={styles.card}
        >
          <Text style={styles.cardTitle}>{text.listingConversation}</Text>
          <Text style={styles.muted}>
            {conversation.state} · {conversation.unreadCount} {text.unread}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: {
    alignItems: 'center',
    backgroundColor: theme.colors.background,
    flex: 1,
    gap: theme.spacing.sm,
    justifyContent: 'center',
  },
  container: {
    backgroundColor: theme.colors.background,
    flexGrow: 1,
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  title: { color: theme.colors.text, fontSize: 28, fontWeight: '700', lineHeight: 34 },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    gap: theme.spacing.xs,
    padding: theme.spacing.md,
  },
  cardTitle: { color: theme.colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: theme.colors.muted, fontSize: 14, lineHeight: 20 },
  error: {
    backgroundColor: '#FEF3F2',
    borderRadius: theme.radius.sm,
    color: theme.colors.danger,
    padding: theme.spacing.md,
  },
});
