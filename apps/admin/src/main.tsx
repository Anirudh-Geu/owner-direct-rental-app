import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  ApiErrorSchema,
  ApiSuccessSchema,
  AdminListingReviewDecisionResponseSchema,
  AdminListingReviewDetailSchema,
  AdminListingReviewQueueResponseSchema,
  type AdminListingReviewDecision,
  type AdminListingReviewDetail,
  type AdminListingReviewQueueItem,
  type AdminListingReviewReasonCode,
  type Locale,
  type UserDto,
  listingCategories,
} from '@rental/contracts';
import { lightTheme } from '@rental/ui';
import { z } from 'zod';
import './styles.css';
import {
  type AdminApiError,
  type AdminSession,
  createSingleFlightGuard,
  getOrCreateInstallationId,
  hasModerationDecision,
  hasModerationRead,
  isAuthExpiryError,
  isConflictError,
  loadAdminSession,
  saveAdminSession,
} from './adminSession.js';

const apiBase = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

const reasonCodes = [
  'meets_policy',
  'missing_or_unclear_information',
  'photo_quality_issue',
  'contact_info_in_text',
  'brokerage_language_detected',
  'prohibited_text_detected',
  'duplicate_listing_signal',
  'inconsistent_category_details',
  'unsafe_or_fraud_risk',
  'other_policy_issue',
] as const satisfies readonly AdminListingReviewReasonCode[];

const decisionOptions = ['approve', 'request_changes', 'reject'] as const;

const copy = {
  en: {
    appName: 'Rental Marketplace Administration',
    signInTitle: 'Staff sign in',
    tokenLabel: 'Bearer token',
    tokenPlaceholder: 'Paste a configured staff bearer token',
    signIn: 'Sign in',
    signOut: 'Sign out',
    permissionDenied: 'Permission denied',
    permissionDeniedCopy: 'Your account does not have moderation access.',
    queueTitle: 'Listing review queue',
    queueSubtitle: 'Listings waiting for manual review after automated checks.',
    category: 'Category',
    allCategories: 'All categories',
    reason: 'Risk reason',
    allReasons: 'All reasons',
    order: 'Order',
    oldest: 'Oldest',
    newest: 'Newest',
    apply: 'Apply',
    next: 'Next page',
    previous: 'Previous page',
    open: 'Open',
    empty: 'No listings are waiting for review.',
    loading: 'Loading',
    retry: 'Retry',
    error: 'Something went wrong',
    detailTitle: 'Review detail',
    back: 'Back to queue',
    publisher: 'Publisher',
    declaration: 'Declaration',
    automatedChecks: 'Automated checks',
    photos: 'Photos',
    listingFields: 'Listing fields',
    history: 'Review history',
    noHistory: 'No prior moderation decisions.',
    decision: 'Decision',
    note: 'Moderator note',
    notePlaceholder: 'Optional concise note for audit and owner follow-up',
    submitDecision: 'Submit decision',
    confirmDecision: 'Submit this moderation decision?',
    success: 'Decision saved.',
    conflict: 'This listing changed while you were reviewing it. Reload the detail and decide again.',
    staleReload: 'Reload detail',
    live: 'Live',
    changesRequired: 'Changes required',
    rejected: 'Rejected',
    manualReview: 'Manual review',
    version: 'Version',
    submitted: 'Submitted',
    updated: 'Updated',
    phoneVerified: 'Phone verified',
    no: 'No',
    yes: 'Yes',
  },
  hi: {
    appName: 'Rental Marketplace Administration',
    signInTitle: 'Staff sign in',
    tokenLabel: 'Bearer token',
    tokenPlaceholder: 'Configured staff bearer token paste karein',
    signIn: 'Sign in',
    signOut: 'Sign out',
    permissionDenied: 'Permission denied',
    permissionDeniedCopy: 'Is account ko moderation access nahi hai.',
    queueTitle: 'Listing review queue',
    queueSubtitle: 'Automated checks ke baad manual review ka intezar kar rahi listings.',
    category: 'Category',
    allCategories: 'All categories',
    reason: 'Risk reason',
    allReasons: 'All reasons',
    order: 'Order',
    oldest: 'Oldest',
    newest: 'Newest',
    apply: 'Apply',
    next: 'Next page',
    previous: 'Previous page',
    open: 'Open',
    empty: 'Review ke liye koi listing nahi hai.',
    loading: 'Loading',
    retry: 'Retry',
    error: 'Something went wrong',
    detailTitle: 'Review detail',
    back: 'Back to queue',
    publisher: 'Publisher',
    declaration: 'Declaration',
    automatedChecks: 'Automated checks',
    photos: 'Photos',
    listingFields: 'Listing fields',
    history: 'Review history',
    noHistory: 'No prior moderation decisions.',
    decision: 'Decision',
    note: 'Moderator note',
    notePlaceholder: 'Audit aur owner follow-up ke liye optional note',
    submitDecision: 'Submit decision',
    confirmDecision: 'Submit this moderation decision?',
    success: 'Decision saved.',
    conflict: 'Review ke dauran listing badal gayi. Detail reload karke dobara decide karein.',
    staleReload: 'Reload detail',
    live: 'Live',
    changesRequired: 'Changes required',
    rejected: 'Rejected',
    manualReview: 'Manual review',
    version: 'Version',
    submitted: 'Submitted',
    updated: 'Updated',
    phoneVerified: 'Phone verified',
    no: 'No',
    yes: 'Yes',
  },
} as const;
type AdminCopy = { [Key in keyof (typeof copy)['en']]: string };

const labelize = (value: string) => value.replaceAll('_', ' ');

function useStoredSession() {
  const [session, setSessionState] = useState<AdminSession | null>(() =>
    loadAdminSession(window.sessionStorage),
  );
  const setSession = (next: AdminSession | null) => {
    saveAdminSession(window.sessionStorage, next);
    setSessionState(next);
  };
  return [session, setSession] as const;
}

function App() {
  const [session, setSession] = useStoredSession();
  const language = session?.user.language ?? 'en';
  const t = (copy[language] ?? copy.en) as AdminCopy;
  return (
    <SessionContext.Provider value={{ session, setSession, t, language }}>
      <Routes>
        <Route path="/sign-in" element={<SignIn />} />
        <Route
          path="/"
          element={
            <Protected>
              <Queue />
            </Protected>
          }
        />
        <Route
          path="/reviews/:id"
          element={
            <Protected>
              <ReviewDetail />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </SessionContext.Provider>
  );
}

const SessionContext = React.createContext<{
  session: AdminSession | null;
  setSession: (session: AdminSession | null) => void;
  t: AdminCopy;
  language: Locale;
} | null>(null);

const useAdmin = () => {
  const context = React.useContext(SessionContext);
  if (!context) throw new Error('Session context missing');
  return context;
};

function Protected({ children }: { children: React.ReactNode }) {
  const { session, t } = useAdmin();
  if (!session) return <Navigate to="/sign-in" replace />;
  if (!hasModerationRead(session)) {
    return (
      <Shell>
        <section className="state-panel">
          <h1>{t.permissionDenied}</h1>
          <p>{t.permissionDeniedCopy}</p>
        </section>
      </Shell>
    );
  }
  return <Shell>{children}</Shell>;
}

function Shell({ children }: { children: React.ReactNode }) {
  const { session, setSession, t } = useAdmin();
  return (
    <div className="shell">
      <header>
        <Link to="/" className="brand">
          {import.meta.env.VITE_APP_NAME ?? t.appName}
        </Link>
        {session ? (
          <button className="secondary" type="button" onClick={() => setSession(null)}>
            {t.signOut}
          </button>
        ) : null}
      </header>
      <main>{children}</main>
    </div>
  );
}

function SignIn() {
  const { setSession, t } = useAdmin();
  const navigate = useNavigate();
  const [token, setToken] = useState('');
  const [error, setError] = useState<AdminApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await apiFetch<{
        user: UserDto;
        permissions: string[];
      }>('/session', token.trim(), {
        method: 'POST',
        body: JSON.stringify({
          device: {
            deviceId: getOrCreateInstallationId(window.localStorage),
            platform: 'web',
          },
        }),
        schema: z.object({ user: z.any(), permissions: z.array(z.string()) }),
      });
      const next = { token: token.trim(), user: response.user, permissions: response.permissions };
      setSession(next);
      navigate('/');
    } catch (caught) {
      setError(toApiError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Shell>
      <form className="sign-in" onSubmit={submit}>
        <h1>{t.signInTitle}</h1>
        <label>
          <span>{t.tokenLabel}</span>
          <input
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t.tokenPlaceholder}
            autoComplete="off"
            required
          />
        </label>
        {error ? <p className="error-text">{error.message}</p> : null}
        <button type="submit" disabled={submitting}>
          {submitting ? t.loading : t.signIn}
        </button>
      </form>
    </Shell>
  );
}

function Queue() {
  const { session, setSession, t } = useAdmin();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<AdminListingReviewQueueItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminApiError | null>(null);

  const filters = useMemo(
    () => ({
      category: searchParams.get('category') ?? '',
      reasonCode: searchParams.get('reasonCode') ?? '',
      order: searchParams.get('order') ?? 'oldest',
      cursor: searchParams.get('cursor') ?? '',
    }),
    [searchParams],
  );

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ status: 'pending', limit: '20', order: filters.order });
      if (filters.category) query.set('category', filters.category);
      if (filters.reasonCode) query.set('reasonCode', filters.reasonCode);
      if (filters.cursor) query.set('cursor', filters.cursor);
      const data = await apiFetch(`/admin/listing-reviews?${query}`, session.token, {
        schema: AdminListingReviewQueueResponseSchema,
      });
      setItems(data.results);
      setNextCursor(data.nextCursor);
    } catch (caught) {
      const apiError = toApiError(caught);
      if (isAuthExpiryError(apiError)) {
        setSession(null);
        navigate('/sign-in', { replace: true });
        return;
      }
      setError(apiError);
    } finally {
      setLoading(false);
    }
  }, [filters, navigate, session, setSession]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    const category = form.get('category')?.toString();
    const reasonCode = form.get('reasonCode')?.toString();
    const order = form.get('order')?.toString();
    if (category) next.set('category', category);
    if (reasonCode) next.set('reasonCode', reasonCode);
    if (order) next.set('order', order);
    setCursorStack([]);
    setSearchParams(next);
  };

  const goNext = () => {
    if (!nextCursor) return;
    const next = new URLSearchParams(searchParams);
    if (filters.cursor) setCursorStack((current) => [...current, filters.cursor]);
    else setCursorStack((current) => [...current, '']);
    next.set('cursor', nextCursor);
    setSearchParams(next);
  };

  const goPrevious = () => {
    const previous = cursorStack.at(-1);
    if (previous === undefined) return;
    const next = new URLSearchParams(searchParams);
    if (previous) next.set('cursor', previous);
    else next.delete('cursor');
    setCursorStack((current) => current.slice(0, -1));
    setSearchParams(next);
  };

  return (
    <section className="queue">
      <div className="page-heading">
        <div>
          <h1>{t.queueTitle}</h1>
          <p>{t.queueSubtitle}</p>
        </div>
      </div>

      <form className="filters" onSubmit={applyFilters}>
        <label>
          <span>{t.category}</span>
          <select name="category" defaultValue={filters.category}>
            <option value="">{t.allCategories}</option>
            {listingCategories.map((category) => (
              <option key={category} value={category}>
                {labelize(category)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t.reason}</span>
          <select name="reasonCode" defaultValue={filters.reasonCode}>
            <option value="">{t.allReasons}</option>
            {reasonCodes
              .filter((reason) => reason !== 'meets_policy')
              .map((reason) => (
                <option key={reason} value={reason}>
                  {labelize(reason)}
                </option>
              ))}
          </select>
        </label>
        <label>
          <span>{t.order}</span>
          <select name="order" defaultValue={filters.order}>
            <option value="oldest">{t.oldest}</option>
            <option value="newest">{t.newest}</option>
          </select>
        </label>
        <button type="submit">{t.apply}</button>
      </form>

      <AsyncState loading={loading} error={error} onRetry={load}>
        {items.length === 0 ? (
          <section className="state-panel">{t.empty}</section>
        ) : (
          <div className="queue-list">
            {items.map((item) => (
              <article className="queue-row" key={item.listingId}>
                {item.media.coverUrl ? (
                  <img src={item.media.coverUrl} alt="" />
                ) : (
                  <div className="image-placeholder" />
                )}
                <div>
                  <h2>{item.title ?? labelize(item.category)}</h2>
                  <p>
                    {labelize(item.category)} · {item.location.publicLocationLabel ?? item.location.locality ?? item.location.city}
                  </p>
                  <div className="chips">
                    <span>{item.status}</span>
                    {item.risk?.reasonCodes.map((reason) => <span key={reason}>{labelize(reason)}</span>)}
                  </div>
                </div>
                <dl>
                  <div>
                    <dt>{t.version}</dt>
                    <dd>{item.version}</dd>
                  </div>
                  <div>
                    <dt>{t.updated}</dt>
                    <dd>{formatDate(item.updatedAt)}</dd>
                  </div>
                </dl>
                <Link className="button-link" to={`/reviews/${item.listingId}`}>
                  {t.open}
                </Link>
              </article>
            ))}
          </div>
        )}
      </AsyncState>

      <div className="pagination">
        <button type="button" onClick={goPrevious} disabled={cursorStack.length === 0}>
          {t.previous}
        </button>
        <button type="button" onClick={goNext} disabled={!nextCursor}>
          {t.next}
        </button>
      </div>
    </section>
  );
}

function ReviewDetail() {
  const { id = '' } = useParams();
  const { session, setSession, t } = useAdmin();
  const navigate = useNavigate();
  const [review, setReview] = useState<AdminListingReviewDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminApiError | null>(null);
  const [decision, setDecision] = useState<AdminListingReviewDecision>('approve');
  const [reasonCode, setReasonCode] = useState<AdminListingReviewReasonCode>('meets_policy');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [conflict, setConflict] = useState(false);
  const submitGuard = useRef(createSingleFlightGuard());

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    setConflict(false);
    try {
      const data = await apiFetch(`/admin/listing-reviews/${id}`, session.token, {
        schema: z.object({ review: AdminListingReviewDetailSchema }),
      });
      setReview(data.review);
    } catch (caught) {
      const apiError = toApiError(caught);
      if (isAuthExpiryError(apiError)) {
        setSession(null);
        navigate('/sign-in', { replace: true });
        return;
      }
      setError(apiError);
    } finally {
      setLoading(false);
    }
  }, [id, navigate, session, setSession]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setReasonCode(decision === 'approve' ? 'meets_policy' : 'missing_or_unclear_information');
  }, [decision]);

  const submitDecision = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session || !review || saving) return;
    if (!submitGuard.current.tryStart()) return;
    if (!window.confirm(t.confirmDecision)) {
      submitGuard.current.finish();
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess('');
    setConflict(false);
    try {
      await apiFetch(`/admin/listing-reviews/${id}/decisions`, session.token, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          decision,
          reasonCode,
          note: note.trim() || undefined,
          expectedVersion: review.listing.version,
        }),
        schema: AdminListingReviewDecisionResponseSchema,
      });
      setSuccess(t.success);
      navigate('/');
    } catch (caught) {
      const apiError = toApiError(caught);
      if (isAuthExpiryError(apiError)) {
        setSession(null);
        navigate('/sign-in', { replace: true });
        return;
      }
      if (isConflictError(apiError)) {
        setConflict(true);
      }
      setError(apiError);
    } finally {
      submitGuard.current.finish();
      setSaving(false);
    }
  };

  const availableReasons = reasonCodes.filter((reason) =>
    decision === 'approve' ? reason === 'meets_policy' : reason !== 'meets_policy',
  );

  return (
    <section className="detail">
      <Link to="/" className="back-link">
        {t.back}
      </Link>
      <AsyncState loading={loading} error={error && !review ? error : null} onRetry={load}>
        {review ? (
          <>
            <div className="page-heading">
              <div>
                <h1>{review.listing.draft.title ?? t.detailTitle}</h1>
                <p>
                  {labelize(review.listing.category)} · {t.version} {review.listing.version} · {t.manualReview}
                </p>
              </div>
            </div>

            {success ? <p className="success-text">{success}</p> : null}
            {conflict ? (
              <div className="conflict">
                <p>{t.conflict}</p>
                <button type="button" onClick={() => void load()}>
                  {t.staleReload}
                </button>
              </div>
            ) : null}

            <div className="detail-grid">
              <section>
                <h2>{t.listingFields}</h2>
                <JsonBlock value={review.listing.draft} />
              </section>
              <section>
                <h2>{t.publisher}</h2>
                <dl className="fact-list">
                  <div>
                    <dt>{t.phoneVerified}</dt>
                    <dd>{review.publisher.phoneVerified ? t.yes : t.no}</dd>
                  </div>
                  <div>
                    <dt>{t.declaration}</dt>
                    <dd>{review.publisher.declarationTextVersion}</dd>
                  </div>
                  <div>
                    <dt>{t.submitted}</dt>
                    <dd>{formatDate(review.publisher.acceptedAt)}</dd>
                  </div>
                </dl>
              </section>
              <section>
                <h2>{t.automatedChecks}</h2>
                <div className="chips">
                  {review.risk?.reasonCodes.map((reason) => <span key={reason}>{labelize(reason)}</span>)}
                </div>
                <ul className="messages">
                  {review.risk?.messages.map((message) => <li key={message}>{message}</li>)}
                </ul>
              </section>
              <section>
                <h2>{t.history}</h2>
                {review.decisions.length === 0 ? (
                  <p>{t.noHistory}</p>
                ) : (
                  <ul className="history">
                    {review.decisions.map((item) => (
                      <li key={item.id}>
                        {labelize(item.decision)} · {labelize(item.reasonCode)} · {formatDate(item.createdAt)}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <section>
              <h2>{t.photos}</h2>
              <div className="photo-grid">
                {review.media.map((asset) => (
                  <figure key={asset.id}>
                    <img src={asset.urls.display} alt={asset.guidedLabel ? labelize(asset.guidedLabel) : ''} />
                    <figcaption>
                      {asset.guidedLabel ? labelize(asset.guidedLabel) : labelize(asset.status)} · {asset.width}x
                      {asset.height}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>

            <form className="decision-panel" onSubmit={submitDecision}>
              <h2>{t.decision}</h2>
              <div className="segmented">
                {decisionOptions.map((option) => (
                  <label key={option}>
                    <input
                      type="radio"
                      name="decision"
                      value={option}
                      checked={decision === option}
                      onChange={() => setDecision(option)}
                    />
                    <span>{labelize(option)}</span>
                  </label>
                ))}
              </div>
              <label>
                <span>{t.reason}</span>
                <select
                  value={reasonCode}
                  onChange={(event) => setReasonCode(event.target.value as AdminListingReviewReasonCode)}
                >
                  {availableReasons.map((reason) => (
                    <option key={reason} value={reason}>
                      {labelize(reason)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t.note}</span>
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value.slice(0, 1000))}
                  maxLength={1000}
                  placeholder={t.notePlaceholder}
                />
              </label>
              {error ? <p className="error-text">{error.message}</p> : null}
              <button type="submit" disabled={saving || !hasModerationDecision(session)}>
                {saving ? t.loading : t.submitDecision}
              </button>
            </form>
          </>
        ) : null}
      </AsyncState>
    </section>
  );
}

function AsyncState({
  loading,
  error,
  onRetry,
  children,
}: {
  loading: boolean;
  error: AdminApiError | null;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  const { t } = useAdmin();
  if (loading) return <section className="state-panel">{t.loading}</section>;
  if (error) {
    return (
      <section className="state-panel">
        <h2>{t.error}</h2>
        <p>{error.message}</p>
        <button type="button" onClick={onRetry}>
          {t.retry}
        </button>
      </section>
    );
  }
  return <>{children}</>;
}

function JsonBlock({ value }: { value: unknown }) {
  return <pre className="json-block">{JSON.stringify(value, null, 2)}</pre>;
}

async function apiFetch<T>(
  path: string,
  token: string,
  options: RequestInit & {
    schema?: z.ZodType<T>;
    unwrap?: boolean;
  } = {},
): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}`,
      ...options.headers,
    },
  });
  const body = (await response.json()) as unknown;
  const parsedError = ApiErrorSchema.safeParse(body);
  if (!response.ok || parsedError.success) {
    if (parsedError.success) throw parsedError.data.error;
    throw { code: 'INTERNAL_ERROR', message: 'Request failed' };
  }
  const parsed = ApiSuccessSchema((options.schema ?? z.unknown()) as z.ZodType<T>).parse(body);
  return parsed.data as T;
}

const toApiError = (caught: unknown): AdminApiError => {
  if (caught && typeof caught === 'object' && 'message' in caught && 'code' in caught) {
    const error = caught as AdminApiError;
    return { code: error.code, message: error.message, details: error.details };
  }
  return { code: 'INTERNAL_ERROR', message: 'Unexpected error' };
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));

document.documentElement.style.setProperty('--primary', lightTheme.colors.primary);
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
