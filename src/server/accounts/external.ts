import type { AccountRole } from "./service.js";

/** Provider adapters must validate issuer, audience, signature, nonce and verified email. */
export interface ExternalIdentity {
  readonly provider: string;
  readonly subject: string;
  readonly email: string;
  readonly emailVerified: boolean;
}

export interface ExternalIdentityProvider {
  readonly name: string;
  verifyAssertion(assertion: string, expectedAudience: string): Promise<ExternalIdentity | null>;
}

export interface ExternalAccountLink {
  readonly accountId: string;
  readonly provider: string;
  readonly subject: string;
  readonly defaultRole: AccountRole;
}
