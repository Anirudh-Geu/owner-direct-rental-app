import type {
  ContactRequestDto,
  ConversationDto,
  ConversationListResponse,
  MessageDto,
  MessageListResponse,
  QuickQuestionKey,
  VisitDto,
  VisitWindow,
} from '@rental/contracts';
import { apiFetch } from '../auth/api';

export const createContactRequest = (
  token: string,
  input: { propertyId: string; message?: string; requestPhoneReveal?: boolean },
) =>
  apiFetch<{ contactRequest: ContactRequestDto }>('/contact-requests', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.contactRequest);

export const createConversation = (
  token: string,
  input: { propertyId: string; initialMessage?: string },
) =>
  apiFetch<{ conversation: ConversationDto }>('/conversations', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.conversation);

export const listConversations = (token: string, cursor?: string) =>
  apiFetch<ConversationListResponse>(`/conversations${queryString({ cursor, limit: 20 })}`, {
    method: 'GET',
    token,
  });

export const getConversation = (token: string, conversationId: string) =>
  apiFetch<{ conversation: ConversationDto }>(
    `/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: 'GET',
      token,
    },
  ).then((data) => data.conversation);

export const listMessages = (token: string, conversationId: string, cursor?: string) =>
  apiFetch<MessageListResponse>(
    `/conversations/${encodeURIComponent(conversationId)}/messages${queryString({
      cursor,
      limit: 30,
    })}`,
    { method: 'GET', token },
  );

export const sendTextMessage = (token: string, conversationId: string, text: string) =>
  apiFetch<{ message: MessageDto }>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      token,
      body: JSON.stringify({ type: 'text', text }),
    },
  ).then((data) => data.message);

export const sendQuickQuestion = (
  token: string,
  conversationId: string,
  quickQuestionKey: QuickQuestionKey,
) =>
  apiFetch<{ message: MessageDto }>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      token,
      body: JSON.stringify({ type: 'quick_question', quickQuestionKey }),
    },
  ).then((data) => data.message);

export const markConversationRead = (
  token: string,
  conversationId: string,
  lastReadMessageId: string,
) =>
  apiFetch<{ conversation: ConversationDto }>(
    `/conversations/${encodeURIComponent(conversationId)}/read`,
    {
      method: 'PATCH',
      token,
      body: JSON.stringify({ lastReadMessageId }),
    },
  ).then((data) => data.conversation);

export const createVisitRequest = (
  token: string,
  input: { propertyId: string; dateWindows: VisitWindow[]; visitorCount: number; note?: string },
) =>
  apiFetch<{ visit: VisitDto }>('/visits', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.visit);

const queryString = (input: Record<string, unknown>) => {
  const params = new URLSearchParams();
  Object.entries(input).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    params.set(key, String(value));
  });
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
};
