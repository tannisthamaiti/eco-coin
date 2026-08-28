import { IActivityVerifier, VerificationResult } from "./activity-verifier.interface.js";

export class TreePlantationVerifierV0_1 implements IActivityVerifier {
  readonly typeIdentifier = 'TREE_PLANTATION';
  readonly version = '0.1';

  async verify(
    eventEligibilityRules: Record<string, any>,
    userVerificationData: Record<string, any>
  ): Promise<VerificationResult> {
    
    // 1. Core Logic in Backend: Check if they uploaded an image
    const photoUrl = userVerificationData.photoUrl;
    if (!photoUrl) {
      return { isEligible: false, rejectionReason: "No photo provided for the planted tree." };
    }

    // 2. Core Logic in Backend: Check against DB Rules
    // Example: If the admin specified a required district for this event in the DB
    const requiredDistrict = eventEligibilityRules.requiredDistrict;
    const userDistrict = userVerificationData.district;

    if (requiredDistrict && userDistrict !== requiredDistrict) {
      return { isEligible: false, rejectionReason: `This event is strictly for the ${requiredDistrict} district.` };
    }

    // 3. More complex algorithmic checks (e.g. sending the photo to an AI model)
    // const isTree = await aiModel.detectTree(photoUrl);
    // if (!isTree) return { isEligible: false, rejectionReason: "No tree detected in photo." };

    // 4. Success! Calculate reward based on Admin's DB config
    return { 
      isEligible: true, 
      rewardAmount: eventEligibilityRules.rewardPerTree || 1 // fallback to 1 if admin didn't specify
    };
  }
}
