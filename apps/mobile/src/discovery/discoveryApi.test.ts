import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jsonResponse = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

describe('mobile discovery API client', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.test/api/v1';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('omits blank optional Explore Homes query values and the All category sentinel', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return jsonResponse({
        ok: true,
        data: {
          results: [],
          appliedFilters: { zeroBrokerageOnly: true },
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { discoverListings } = await import('./discoveryApi');

    await discoverListings({
      q: '',
      city: '',
      category: 'all' as never,
      maxRent: '' as never,
      amenities: ['', 'wifi'],
      zeroBrokerageOnly: true,
      limit: 20,
    });

    const firstCall = fetchMock.mock.calls[0];
    expect(firstCall).toBeDefined();
    const [url] = firstCall!;
    const parsed = new URL(url as string);
    expect(parsed.pathname).toBe('/api/v1/listings/discover');
    expect(parsed.searchParams.get('q')).toBeNull();
    expect(parsed.searchParams.get('city')).toBeNull();
    expect(parsed.searchParams.get('category')).toBeNull();
    expect(parsed.searchParams.get('maxRent')).toBeNull();
    expect(parsed.searchParams.getAll('amenities')).toEqual(['wifi']);
    expect(parsed.searchParams.get('zeroBrokerageOnly')).toBe('true');
    expect(parsed.searchParams.get('limit')).toBe('20');
  });

  it('does not send text search to the map endpoint', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return jsonResponse({
        ok: true,
        data: {
          results: [],
          appliedFilters: { city: 'Dehradun' },
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { getMapListings } = await import('./discoveryApi');

    await getMapListings({ q: 'wifi', city: 'Dehradun', limit: 100 });

    const firstCall = fetchMock.mock.calls[0];
    expect(firstCall).toBeDefined();
    const [url] = firstCall!;
    const parsed = new URL(url as string);
    expect(parsed.pathname).toBe('/api/v1/listings/map');
    expect(parsed.searchParams.get('q')).toBeNull();
    expect(parsed.searchParams.get('city')).toBe('Dehradun');
    expect(parsed.searchParams.get('limit')).toBe('100');
  });
});
