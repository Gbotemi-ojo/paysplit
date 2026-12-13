import { desc, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import type { KycStatus } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { kycVerifications, users } from "../../db/schema.js";
import {
  encryptSensitiveValue,
  hashSensitiveIdentifier,
  maskIdNumber,
} from "../../lib/crypto.js";
import type { KycProvider } from "./kyc.provider.js";

export interface KycStatusChangeEvent {
  userId: string;
  status: KycStatus;
  verifiedName?: string | null;
  rejectionReason?: string | null;
}

export type OnKycStatusChanged = (event: KycStatusChangeEvent) => Promise<void> | void;

export class KycService {
  constructor(
    private readonly db: Database,
    private readonly provider: KycProvider,
    private readonly onKycStatusChanged?: OnKycStatusChanged,
  ) {}

  getWidgetConfig() {
    return this.provider.getWidgetConfig();
  }

  async getStatus(userId: string) {
    const [user] = await this.db
      .select({ id: users.id, kycStatus: users.kycStatus })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const history = await this.db
      .select({
        id: kycVerifications.id,
        provider: kycVerifications.provider,
        verificationType: kycVerifications.verificationType,
        ninMasked: kycVerifications.ninMasked,
        bvnMasked: kycVerifications.bvnMasked,
        livenessPassed: kycVerifications.livenessPassed,
        livenessScore: kycVerifications.livenessScore,
        selfieMatchPassed: kycVerifications.selfieMatchPassed,
        selfieMatchConfidence: kycVerifications.selfieMatchConfidence,
        status: kycVerifications.status,
        verifiedName: kycVerifications.verifiedName,
        rejectionReason: kycVerifications.rejectionReason,
        createdAt: kycVerifications.createdAt,
      })
      .from(kycVerifications)
      .where(eq(kycVerifications.userId, userId))
      .orderBy(desc(kycVerifications.createdAt))
      .limit(10);

    return {
      kycStatus: user?.kycStatus ?? "UNVERIFIED",
      verifications: history.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async verifyNin(
    userId: string,
    input: { nin: string; selfieImage?: string; threshold?: number },
  ) {
    let verifiedName: string;
    let selfieMatchPassed: boolean | null = null;
    let selfieMatchConfidence: number | null = null;
    let providerReference: string;
    let passed: boolean;
    let rejectionReason: string | null = null;

    if (input.selfieImage) {
      const res = await this.provider.verifyNinWithSelfie({
        nin: input.nin,
        selfieImage: input.selfieImage,
        threshold: input.threshold,
      });
      verifiedName = [res.firstName, res.middleName, res.lastName].filter(Boolean).join(" ");
      selfieMatchPassed = res.selfieMatch;
      selfieMatchConfidence = res.confidenceValue;
      providerReference = res.providerReference;
      passed = res.selfieMatch;
      if (!passed) {
        rejectionReason = `NIN selfie match below threshold (confidence ${res.confidenceValue}%)`;
      }
    } else {
      const res = await this.provider.lookupNin(input.nin);
      verifiedName = [res.firstName, res.middleName, res.lastName].filter(Boolean).join(" ");
      providerReference = res.providerReference;
      passed = true;
    }

    const status: KycStatus = passed ? "VERIFIED" : "REJECTED";
    const verificationId = uuidv4();

    await this.db.transaction(async (tx) => {
      await tx.insert(kycVerifications).values({
        id: verificationId,
        userId,
        provider: "dojah",
        verificationType: "NIN",
        ninEncrypted: encryptSensitiveValue(input.nin),
        ninMasked: maskIdNumber(input.nin),
        ninHash: hashSensitiveIdentifier(input.nin),
        selfieMatchPassed,
        selfieMatchConfidence,
        status,
        providerReference,
        verifiedName,
        rejectionReason,
        rawMetadataSanitized: {
          mode: input.selfieImage ? "nin_selfie_verify" : "nin_lookup",
          maskedNin: maskIdNumber(input.nin),
        },
      });

      await tx.update(users).set({ kycStatus: status }).where(eq(users.id, userId));
    });

    await this.onKycStatusChanged?.({ userId, status, verifiedName, rejectionReason });

    return {
      id: verificationId,
      status,
      ninMasked: maskIdNumber(input.nin),
      verifiedName,
      selfieMatchPassed,
      selfieMatchConfidence,
      rejectionReason,
    };
  }

  async verifyBvn(
    userId: string,
    input: { bvn: string; selfieImage?: string; threshold?: number },
  ) {
    let verifiedName: string;
    let selfieMatchPassed: boolean | null = null;
    let selfieMatchConfidence: number | null = null;
    let providerReference: string;
    let passed: boolean;
    let rejectionReason: string | null = null;

    if (input.selfieImage) {
      const res = await this.provider.verifyBvnWithSelfie({
        bvn: input.bvn,
        selfieImage: input.selfieImage,
        threshold: input.threshold,
      });
      verifiedName = [res.firstName, res.middleName, res.lastName].filter(Boolean).join(" ");
      selfieMatchPassed = res.selfieMatch;
      selfieMatchConfidence = res.confidenceValue;
      providerReference = res.providerReference;
      passed = res.selfieMatch;
      if (!passed) {
        rejectionReason = `BVN selfie match below threshold (confidence ${res.confidenceValue}%)`;
      }
    } else {
      const res = await this.provider.lookupBvn(input.bvn);
      verifiedName = [res.firstName, res.middleName, res.lastName].filter(Boolean).join(" ");
      providerReference = res.providerReference;
      passed = true;
    }

    const status: KycStatus = passed ? "VERIFIED" : "REJECTED";
    const verificationId = uuidv4();

    await this.db.transaction(async (tx) => {
      await tx.insert(kycVerifications).values({
        id: verificationId,
        userId,
        provider: "dojah",
        verificationType: "BVN",
        bvnEncrypted: encryptSensitiveValue(input.bvn),
        bvnMasked: maskIdNumber(input.bvn),
        bvnHash: hashSensitiveIdentifier(input.bvn),
        selfieMatchPassed,
        selfieMatchConfidence,
        status,
        providerReference,
        verifiedName,
        rejectionReason,
        rawMetadataSanitized: {
          mode: input.selfieImage ? "bvn_selfie_verify" : "bvn_full_lookup",
          maskedBvn: maskIdNumber(input.bvn),
        },
      });

      await tx.update(users).set({ kycStatus: status }).where(eq(users.id, userId));
    });

    await this.onKycStatusChanged?.({ userId, status, verifiedName, rejectionReason });

    return {
      id: verificationId,
      status,
      bvnMasked: maskIdNumber(input.bvn),
      verifiedName,
      selfieMatchPassed,
      selfieMatchConfidence,
      rejectionReason,
    };
  }

  async checkLiveness(userId: string, image: string) {
    const res = await this.provider.checkLiveness(image);
    const passed = res.livenessCheck && res.faceDetected && !res.multifaceDetected;
    const verificationId = uuidv4();

    await this.db.insert(kycVerifications).values({
      id: verificationId,
      userId,
      provider: "dojah",
      verificationType: "LIVENESS",
      livenessPassed: passed,
      livenessScore: res.livenessProbability,
      status: passed ? "PENDING" : "REJECTED",
      providerReference: res.providerReference,
      rejectionReason: passed ? null : "Liveness check failed or multiple faces detected",
      rawMetadataSanitized: {
        faceDetected: res.faceDetected,
        multifaceDetected: res.multifaceDetected,
      },
    });

    return {
      id: verificationId,
      livenessPassed: passed,
      livenessScore: res.livenessProbability,
      faceDetected: res.faceDetected,
      multifaceDetected: res.multifaceDetected,
    };
  }

  /**
   * Combined Nigerian KYC onboarding flow:
   * 1. Runs Dojah Liveness check on selfie
   * 2. Verifies NIN and/or BVN with selfie against Dojah
   * 3. Encrypts & masks raw NIN/BVN at rest, updates user.kycStatus atomically
   */
  async submitFullKyc(
    userId: string,
    input: { nin?: string; bvn?: string; selfieImage: string; threshold?: number },
  ) {
    const liveness = await this.provider.checkLiveness(input.selfieImage);
    const livenessPassed =
      liveness.livenessCheck && liveness.faceDetected && !liveness.multifaceDetected;

    let verifiedName: string | null = null;
    let selfieMatchPassed = false;
    let selfieMatchConfidence = 0;
    const reasons: string[] = [];

    if (!livenessPassed) {
      reasons.push(
        `Liveness check failed (score ${liveness.livenessProbability}%, multiface=${String(liveness.multifaceDetected)})`,
      );
    }

    let ninResult: Awaited<ReturnType<KycProvider["verifyNinWithSelfie"]>> | null = null;
    if (input.nin) {
      ninResult = await this.provider.verifyNinWithSelfie({
        nin: input.nin,
        selfieImage: input.selfieImage,
        threshold: input.threshold ?? 85,
      });
      verifiedName = [ninResult.firstName, ninResult.middleName, ninResult.lastName]
        .filter(Boolean)
        .join(" ");
      selfieMatchPassed = ninResult.selfieMatch;
      selfieMatchConfidence = ninResult.confidenceValue;
      if (!ninResult.selfieMatch) {
        reasons.push(`NIN biometric match failed (${ninResult.confidenceValue}%)`);
      }
    }

    let bvnResult: Awaited<ReturnType<KycProvider["verifyBvnWithSelfie"]>> | null = null;
    if (input.bvn) {
      bvnResult = await this.provider.verifyBvnWithSelfie({
        bvn: input.bvn,
        selfieImage: input.selfieImage,
        threshold: input.threshold ?? 85,
      });
      if (!verifiedName) {
        verifiedName = [bvnResult.firstName, bvnResult.middleName, bvnResult.lastName]
          .filter(Boolean)
          .join(" ");
      }
      selfieMatchPassed = input.nin ? selfieMatchPassed && bvnResult.selfieMatch : bvnResult.selfieMatch;
      selfieMatchConfidence = input.nin
        ? Math.min(selfieMatchConfidence, bvnResult.confidenceValue)
        : bvnResult.confidenceValue;
      if (!bvnResult.selfieMatch) {
        reasons.push(`BVN biometric match failed (${bvnResult.confidenceValue}%)`);
      }
    }

    const passed = livenessPassed && selfieMatchPassed && reasons.length === 0;
    const status: KycStatus = passed ? "VERIFIED" : "REJECTED";
    const rejectionReason = reasons.length > 0 ? reasons.join("; ") : null;
    const verificationId = uuidv4();

    await this.db.transaction(async (tx) => {
      await tx.insert(kycVerifications).values({
        id: verificationId,
        userId,
        provider: "dojah",
        verificationType: "FULL",
        ninEncrypted: input.nin ? encryptSensitiveValue(input.nin) : null,
        ninMasked: input.nin ? maskIdNumber(input.nin) : null,
        ninHash: input.nin ? hashSensitiveIdentifier(input.nin) : null,
        bvnEncrypted: input.bvn ? encryptSensitiveValue(input.bvn) : null,
        bvnMasked: input.bvn ? maskIdNumber(input.bvn) : null,
        bvnHash: input.bvn ? hashSensitiveIdentifier(input.bvn) : null,
        livenessPassed,
        livenessScore: liveness.livenessProbability,
        selfieMatchPassed,
        selfieMatchConfidence,
        status,
        providerReference: ninResult?.providerReference ?? bvnResult?.providerReference ?? liveness.providerReference,
        verifiedName,
        rejectionReason,
        rawMetadataSanitized: {
          livenessRef: liveness.providerReference,
          ninVerified: Boolean(ninResult?.selfieMatch),
          bvnVerified: Boolean(bvnResult?.selfieMatch),
        },
      });

      await tx.update(users).set({ kycStatus: status }).where(eq(users.id, userId));
    });

    await this.onKycStatusChanged?.({ userId, status, verifiedName, rejectionReason });

    return {
      id: verificationId,
      kycStatus: status,
      verifiedName,
      ninMasked: input.nin ? maskIdNumber(input.nin) : null,
      bvnMasked: input.bvn ? maskIdNumber(input.bvn) : null,
      livenessPassed,
      livenessScore: liveness.livenessProbability,
      selfieMatchPassed,
      selfieMatchConfidence,
      rejectionReason,
    };
  }
}
