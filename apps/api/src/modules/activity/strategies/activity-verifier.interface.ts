export interface VerificationResult {
  isEligible: boolean;
  rewardAmount?: number;
  rejectionReason?: string;
}

export interface IActivityVerifier {
  /**
   * The identifier that maps to activity_types.typeIdentifier
   */
  readonly typeIdentifier: string;

  /**
   * The version of the verification algorithm this class supports (e.g. "1.0")
   */
  readonly version: string;

  /**
   * Core verification logic
   * @param eventEligibilityRules The admin-defined JSONB rules from `events.eligibilityRules`
   * @param userVerificationData The user's JSONB answers from `event_submissions.verificationData`
   */
  verify(
    eventEligibilityRules: Record<string, any>,
    userVerificationData: Record<string, any>
  ): Promise<VerificationResult>;
}
