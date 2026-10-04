# Audit exceptions

This project keeps `pnpm audit --audit-level high` enabled in CI. Any audit exception must be scoped to a specific GHSA identifier and removed as soon as a supported patched dependency path is available.

## GHSA-vfj7-8cjw-p6xm

- Advisory: `braces` vulnerable to uncontrolled resource consumption.
- Severity: high.
- Current path: `apps__mobile > expo > @expo/metro > metro-file-map > micromatch > braces`.
- Why this is temporarily ignored: `braces` is not used directly by application runtime code. It is pulled transitively by the Expo SDK 55 Metro tooling graph for file matching during bundling/development tooling. `pnpm audit` reports patched versions as `<0.0.0`, and the current published `braces` and `micromatch` releases do not provide a compatible patched dependency path.
- Remove this exception when npm/GitHub publishes a patched `braces` release, or when Expo/Metro/micromatch ships a supported upgrade path that removes the vulnerable range.

## GHSA-86w9-cpqp-85rv

- Existing exception retained.
- Remove this exception when its dependency path has a supported patched release available and the lockfile can be updated without replacing the audit threshold.
