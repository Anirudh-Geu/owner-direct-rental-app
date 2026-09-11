import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ErrorState } from '../src/components/States';

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <ErrorState onRetry={retry} />;
}

export default function Layout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTitle: process.env.EXPO_PUBLIC_APP_NAME ?? '' }} />
    </>
  );
}
