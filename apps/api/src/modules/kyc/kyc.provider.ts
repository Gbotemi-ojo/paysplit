export const DOJAH_SANDBOX_TEST_NIN = "70123456789";
export const DOJAH_SANDBOX_TEST_BVN = "22222222222";

export interface NinLookupResult {
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  phoneNumber: string | null;
  providerReference: string;
}

export interface NinVerificationResult extends NinLookupResult {
  selfieMatch: boolean;
  confidenceValue: number;
}

export interface BvnLookupResult {
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  phoneNumber: string | null;
  providerReference: string;
}

export interface BvnVerificationResult extends BvnLookupResult {
  selfieMatch: boolean;
  confidenceValue: number;
}

export interface LivenessResult {
  livenessCheck: boolean;
  livenessProbability: number;
  faceDetected: boolean;
  multifaceDetected: boolean;
  providerReference: string;
}

export interface KycWidgetConfig {
  provider: "dojah";
  appId: string;
  publicKey: string;
  sandbox: boolean;
}

export interface KycProvider {
  lookupNin(nin: string): Promise<NinLookupResult>;
  verifyNinWithSelfie(input: {
    nin: string;
    selfieImage: string;
    threshold?: number;
  }): Promise<NinVerificationResult>;
  lookupBvn(bvn: string): Promise<BvnLookupResult>;
  verifyBvnWithSelfie(input: {
    bvn: string;
    selfieImage: string;
    threshold?: number;
  }): Promise<BvnVerificationResult>;
  checkLiveness(image: string): Promise<LivenessResult>;
  getWidgetConfig(): KycWidgetConfig;
}
