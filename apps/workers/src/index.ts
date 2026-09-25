export const workerRuntime = { status: 'ready', phase: 'phase_5_owner_operations' } as const;

export const runStaleListingSuppression = async (
  listings: {
    suppressStaleListings(input: { now: Date; dueBefore: Date; limit: number }): Promise<unknown>;
  },
  input: { now?: Date; dueBefore?: Date; limit?: number } = {},
) => {
  const now = input.now ?? new Date();
  return listings.suppressStaleListings({
    now,
    dueBefore: input.dueBefore ?? now,
    limit: input.limit ?? 100,
  });
};
