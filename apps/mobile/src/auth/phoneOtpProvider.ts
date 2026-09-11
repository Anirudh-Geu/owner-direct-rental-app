import { Platform } from 'react-native';
import { startOtp, type DeviceInfo } from './api';

interface ConfirmationHandle {
  confirm(code: string): Promise<{ user: { getIdToken(forceRefresh?: boolean): Promise<string> } } | null>;
}

interface FirebaseAuthModule {
  default: () => {
    signInWithPhoneNumber(phoneNumber: string): Promise<ConfirmationHandle>;
    signOut(): Promise<void>;
    currentUser?: { getIdToken(forceRefresh?: boolean): Promise<string> } | null;
  };
}

export interface PhoneOtpProvider {
  start(phoneNumber: string, device: DeviceInfo): Promise<{ requestId: string; resendAvailableAt: string; fictionalTestNumber: boolean }>;
  confirm(code: string): Promise<string>;
  signOut(): Promise<void>;
}

export class FirebasePhoneOtpProvider implements PhoneOtpProvider {
  private confirmation: ConfirmationHandle | null = null;
  private devIdentityToken: string | null = null;
  private pendingPhoneNumber: string | null = null;

  async start(phoneNumber: string, device: DeviceInfo) {
    const gate = await startOtp(phoneNumber, device);
    this.pendingPhoneNumber = phoneNumber;
    this.devIdentityToken = null;
    if (!this.canUseDevelopmentFictionalNumber(phoneNumber)) {
      const auth = await this.loadNativeAuth();
      this.confirmation = await auth().signInWithPhoneNumber(phoneNumber);
    }
    return gate;
  }

  async confirm(code: string) {
    if (this.pendingPhoneNumber && this.canUseDevelopmentFictionalNumber(this.pendingPhoneNumber) && code === process.env.EXPO_PUBLIC_FIREBASE_AUTH_TEST_CODE) {
      const subject = this.pendingPhoneNumber.replace(/\D/g, '');
      this.devIdentityToken = `dev:${subject}:seeker:${this.pendingPhoneNumber}`;
      return this.devIdentityToken;
    }
    if (!this.confirmation) throw new Error('Start phone verification before entering the OTP');
    const credential = await this.confirmation.confirm(code);
    const token = await credential?.user.getIdToken(true);
    if (!token) throw new Error('Firebase did not return an identity token');
    return token;
  }

  async signOut() {
    this.confirmation = null;
    this.devIdentityToken = null;
    if (Platform.OS !== 'web') {
      const auth = await this.loadNativeAuth();
      await auth().signOut();
    }
  }

  private canUseDevelopmentFictionalNumber(phoneNumber: string) {
    return (
      process.env.EXPO_PUBLIC_APP_ENV !== 'production' &&
      process.env.EXPO_PUBLIC_DEV_AUTH_ENABLED === 'true' &&
      process.env.EXPO_PUBLIC_FIREBASE_AUTH_TEST_PHONE === phoneNumber
    );
  }

  private async loadNativeAuth() {
    if (Platform.OS === 'web') throw new Error('Firebase phone OTP requires an Android or iOS development build');
    const module = (await import('@react-native-firebase/auth')) as FirebaseAuthModule;
    return module.default;
  }
}
