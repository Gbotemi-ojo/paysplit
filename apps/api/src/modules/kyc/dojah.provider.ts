import { v4 as uuidv4 } from "uuid";
import { env } from "../../config/env.js";
import { BadRequestError, UpstreamError } from "../../lib/errors.js";
import type {
  BvnLookupResult,
  BvnVerificationResult,
  KycProvider,
  KycWidgetConfig,
  LivenessResult,
  NinLookupResult,
  NinVerificationResult,
} from "./kyc.provider.js";

export interface DojahConfig {
  baseUrl: string;
  appId: string;
  publicKey: string;
  secretKey: string;
  fetchImpl?: typeof fetch;
}

export function stripBase64DataUriPrefix(input: string): string {
  const trimmed = input.trim();
  const idx = trimmed.indexOf("base64,");
  if (trimmed.startsWith("data:") && idx !== -1) {
    return trimmed.slice(idx + "base64,".length);
  }
  return trimmed;
}

interface DojahEntityResponse<T> {
  entity?: T;
  error?: string;
  message?: string;
}

export class DojahKycProvider implements KycProvider {
  private readonly baseUrl: string;
  private readonly appId: string;
  private readonly publicKey: string;
  private readonly secretKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: Partial<DojahConfig>) {
    this.baseUrl = (config?.baseUrl ?? env.DOJAH_BASE_URL).replace(/\/+$/, "");
    this.appId = config?.appId ?? env.DOJAH_APP_ID;
    this.publicKey = config?.publicKey ?? env.DOJAH_PUBLIC_KEY;
    this.secretKey = config?.secretKey ?? env.DOJAH_SECRET_KEY;
    this.fetchImpl = config?.fetchImpl ?? fetch;
  }

  getWidgetConfig(): KycWidgetConfig {
    return {
      provider: "dojah",
      appId: this.appId,
      publicKey: this.publicKey,
      sandbox: this.baseUrl.includes("sandbox"),
    };
  }

  private getHeaders(includeJsonContentType = false): Record<string, string> {
    if (!this.appId || !this.secretKey) {
      throw new UpstreamError(
        "Dojah KYC credentials (DOJAH_APP_ID / DOJAH_SECRET_KEY) are not configured",
        "DOJAH_NOT_CONFIGURED",
      );
    }
    return {
      AppId: this.appId,
      // Dojah requires raw Secret Key in Authorization header (NO Bearer prefix)
      Authorization: this.secretKey,
      ...(includeJsonContentType ? { "Content-Type": "application/json" } : {}),
    };
  }

  private async requestJson<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: Record<string, unknown> },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const response = await this.fetchImpl(url, {
      method: init.method,
      headers: this.getHeaders(init.method === "POST"),
      body: init.body ? JSON.stringify(init.body) : undefined,
    });

    const text = await response.text();
    let parsed: DojahEntityResponse<T> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as DojahEntityResponse<T>;
      } catch {
        throw new UpstreamError("Dojah returned a non-JSON response", "DOJAH_INVALID_RESPONSE");
      }
    }

    if (!response.ok) {
      const reason = parsed.error ?? parsed.message ?? `HTTP ${response.status}`;
      if (response.status === 400 || response.status === 404) {
        throw new BadRequestError(`Dojah verification rejected: ${reason}`, "DOJAH_RECORD_INVALID");
      }
      if (response.status === 401) {
        throw new UpstreamError("Dojah authentication failed (check AppId / Secret Key)", "DOJAH_AUTH_FAILED");
      }
      throw new UpstreamError(`Dojah upstream error (${response.status}): ${reason}`, "DOJAH_UPSTREAM_ERROR");
    }

    if (!parsed.entity) {
      throw new UpstreamError("Dojah response missing entity payload", "DOJAH_EMPTY_ENTITY");
    }

    return parsed.entity;
  }

  async lookupNin(nin: string): Promise<NinLookupResult> {
    const entity = await this.requestJson<{
      first_name?: string;
      middle_name?: string;
      last_name?: string;
      date_of_birth?: string;
      gender?: string;
      phone_number?: string;
      phone_number1?: string;
    }>(`/api/v1/kyc/nin?nin=${encodeURIComponent(nin)}`, { method: "GET" });

    return {
      firstName: entity.first_name ?? "UNKNOWN",
      middleName: entity.middle_name ?? null,
      lastName: entity.last_name ?? "UNKNOWN",
      dateOfBirth: entity.date_of_birth ?? null,
      gender: entity.gender ?? null,
      phoneNumber: entity.phone_number ?? entity.phone_number1 ?? null,
      providerReference: `dojah-nin-${uuidv4()}`,
    };
  }

  async verifyNinWithSelfie(input: {
    nin: string;
    selfieImage: string;
    threshold?: number;
  }): Promise<NinVerificationResult> {
    const entity = await this.requestJson<{
      first_name?: string;
      middle_name?: string;
      last_name?: string;
      date_of_birth?: string;
      gender?: string;
      phone_number?: string;
      phone_number1?: string;
      selfie_verification?: {
        confidence_value?: number;
        match?: boolean;
      };
    }>("/api/v1/kyc/nin/verify", {
      method: "POST",
      body: {
        nin: input.nin,
        selfie_image: stripBase64DataUriPrefix(input.selfieImage),
        threshold: input.threshold ?? 90,
      },
    });

    return {
      firstName: entity.first_name ?? "UNKNOWN",
      middleName: entity.middle_name ?? null,
      lastName: entity.last_name ?? "UNKNOWN",
      dateOfBirth: entity.date_of_birth ?? null,
      gender: entity.gender ?? null,
      phoneNumber: entity.phone_number ?? entity.phone_number1 ?? null,
      selfieMatch: Boolean(entity.selfie_verification?.match),
      confidenceValue: Math.round(entity.selfie_verification?.confidence_value ?? 0),
      providerReference: `dojah-nin-verify-${uuidv4()}`,
    };
  }

  async lookupBvn(bvn: string): Promise<BvnLookupResult> {
    const entity = await this.requestJson<{
      first_name?: string;
      middle_name?: string;
      last_name?: string;
      date_of_birth?: string;
      gender?: string;
      phone_number1?: string;
      phone_number?: string;
    }>(`/api/v1/kyc/bvn/full?bvn=${encodeURIComponent(bvn)}`, { method: "GET" });

    return {
      firstName: entity.first_name ?? "UNKNOWN",
      middleName: entity.middle_name ?? null,
      lastName: entity.last_name ?? "UNKNOWN",
      dateOfBirth: entity.date_of_birth ?? null,
      gender: entity.gender ?? null,
      phoneNumber: entity.phone_number1 ?? entity.phone_number ?? null,
      providerReference: `dojah-bvn-${uuidv4()}`,
    };
  }

  async verifyBvnWithSelfie(input: {
    bvn: string;
    selfieImage: string;
    threshold?: number;
  }): Promise<BvnVerificationResult> {
    const entity = await this.requestJson<{
      first_name?: string;
      middle_name?: string;
      last_name?: string;
      date_of_birth?: string;
      gender?: string;
      phone_number1?: string;
      phone_number?: string;
      selfie_verification?: {
        confidence_value?: number;
        match?: boolean;
      };
    }>("/api/v1/kyc/bvn/verify", {
      method: "POST",
      body: {
        bvn: input.bvn,
        selfie_image: stripBase64DataUriPrefix(input.selfieImage),
        threshold: input.threshold ?? 90,
      },
    });

    return {
      firstName: entity.first_name ?? "UNKNOWN",
      middleName: entity.middle_name ?? null,
      lastName: entity.last_name ?? "UNKNOWN",
      dateOfBirth: entity.date_of_birth ?? null,
      gender: entity.gender ?? null,
      phoneNumber: entity.phone_number1 ?? entity.phone_number ?? null,
      selfieMatch: Boolean(entity.selfie_verification?.match),
      confidenceValue: Math.round(entity.selfie_verification?.confidence_value ?? 0),
      providerReference: `dojah-bvn-verify-${uuidv4()}`,
    };
  }

  async checkLiveness(image: string): Promise<LivenessResult> {
    const entity = await this.requestJson<{
      liveness?: {
        liveness_check?: boolean;
        liveness_probability?: number;
      };
      face?: {
        face_detected?: boolean;
        multiface_detected?: boolean;
      };
    }>("/api/v1/ml/liveness", {
      method: "POST",
      body: {
        image: stripBase64DataUriPrefix(image),
      },
    });

    return {
      livenessCheck: Boolean(entity.liveness?.liveness_check),
      livenessProbability: Math.round(entity.liveness?.liveness_probability ?? 0),
      faceDetected: Boolean(entity.face?.face_detected ?? entity.liveness?.liveness_check),
      multifaceDetected: Boolean(entity.face?.multiface_detected ?? false),
      providerReference: `dojah-liveness-${uuidv4()}`,
    };
  }
}
