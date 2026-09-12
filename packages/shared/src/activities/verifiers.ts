export interface VerificationResult {
  isValid: boolean;
  message?: string;
}

export type ParticipationVerifierFn = (eligibilityRules: Record<string, any>, participationData: Record<string, any>) => VerificationResult;

export type SubmissionVerifierFn = (
  participationData: Record<string, any>,
  existingHistory: any[],
  newSubmission: Record<string, any>
) => Promise<{ isValid: boolean; assignedStatus: 'APPROVED' | 'REJECTED' | 'PENDING'; message?: string; sanitizedData?: any }>;

/**
 * The eligibility rules, whichever shape they were stored in.
 *
 * Events in the wild hold these two ways, and nothing ever reconciled them:
 *
 *   nested   { eligibility: { minAge, maxAge, allowedDistricts } }
 *   flat     { minAge, maxAge, allowedDistricts }
 *
 * The verifiers only understood the nested form. For a flat event `rules
 * .eligibility` was undefined, so every check fell through to its default --
 * age 0-999 and an empty district list -- and the event's restrictions WERE
 * SILENTLY NOT ENFORCED. It failed open, and open is the direction that pays
 * people who should not have been paid.
 *
 * Reading both is the fix rather than migrating one into the other, because an
 * event saved in either shape by any older client must still be enforced.
 */
export function readEligibility(rules: Record<string, any> | null | undefined): Record<string, any> {
  if (!rules || typeof rules !== 'object') return {};
  const nested = (rules as any).eligibility;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) return nested;
  return rules;
}

const treePlantationV0_1Verifier: ParticipationVerifierFn = (rules, data) => {
  const eligibility = readEligibility(rules);

  if (!data.pledge) {
    return { isValid: false, message: 'You must pledge to plant and nurture the trees.' };
  }
  
  const minAge = eligibility.minAge ?? 0;
  const maxAge = eligibility.maxAge ?? 999;

  // An inverted range excludes every human being, so the fault is the event's,
  // not the applicant's. Saying "your age must be between 20 and 6" tells
  // someone they are the wrong age for a rule no age can satisfy, and sends
  // them off to re-check a birth date that was never the problem. Not silently
  // swapped: guessing which number the organiser meant would let a wrong rule
  // quietly govern who gets paid.
  if (minAge > maxAge) {
    return {
      isValid: false,
      message:
        `This event's age rule is set up wrongly (${minAge} to ${maxAge}), so nobody can join. ` +
        `Please ask the organiser to correct it.`,
    };
  }

  if (data.age < minAge || data.age > maxAge) {
    return { isValid: false, message: `Your age must be between ${minAge} and ${maxAge}.` };
  }
  
  const allowedDistricts: string[] = eligibility.allowedDistricts || [];
  if (allowedDistricts.length > 0 && data.district) {
    // Case insensitive match
    const districtMatch = allowedDistricts.some(
      (d) => d.toLowerCase().trim() === data.district.toLowerCase().trim()
    );
    if (!districtMatch) {
      return { isValid: false, message: `Participation is only allowed from: ${allowedDistricts.join(', ')}.` };
    }
  }

  return { isValid: true };
};

const greenOlympiadV0_1Verifier: ParticipationVerifierFn = (rules, data) => {
  const eligibility = readEligibility(rules);

  if (!data.schoolName || !String(data.schoolName).trim()) {
    return { isValid: false, message: 'Please enter your school name.' };
  }
  if (!data.teacherName || !String(data.teacherName).trim()) {
    return { isValid: false, message: 'Please enter the name of the teacher registering.' };
  }

  // No age check, deliberately. A teacher registers on behalf of the school,
  // so an age rule here would be applied to the wrong person -- and events
  // created before this was removed still carry minAge/maxAge in their stored
  // eligibility, which must now be ignored rather than enforced.

  const allowedDistricts: string[] = eligibility.allowedDistricts || [];
  if (allowedDistricts.length > 0 && data.district) {
    const districtMatch = allowedDistricts.some(
      (d) => d.toLowerCase().trim() === String(data.district).toLowerCase().trim(),
    );
    if (!districtMatch) {
      return {
        isValid: false,
        message: `Schools may take part from: ${allowedDistricts.join(', ')}.`,
      };
    }
  }

  // No pledge check: the tree drive asks for a promise about future upkeep,
  // and there is nothing here to keep up.
  return { isValid: true };
};

// Map of TypeIdentifier_Version -> VerifierFunction
const verifiersMap: Record<string, ParticipationVerifierFn> = {
  'TREE_PLANTATION_0.1': treePlantationV0_1Verifier,
  'GREEN_OLYMPIAD_0.1': greenOlympiadV0_1Verifier,
};

export const verifyParticipation = (
  typeIdentifier: string, 
  version: string, 
  eligibilityRules: Record<string, any>, 
  participationData: Record<string, any>
): VerificationResult => {
  const key = `${typeIdentifier}_${version}`;
  const verifier = verifiersMap[key];
  
  if (!verifier) {
    // If no specific verifier is defined, we might just default to true, or throw an error.
    // Assuming if it's missing, it implies no custom eligibility logic is strictly enforced yet.
    return { isValid: true };
  }
  
  return verifier(eligibilityRules, participationData);
};

// -------------------------------------------------------------
// Submission Verifiers
// -------------------------------------------------------------
const treePlantationV0_1SubmissionVerifier: SubmissionVerifierFn = async (participationData, existingHistory, newSubmission) => {
  // Validate basic submission schema requirements
  if (!newSubmission.photoUrl || !newSubmission.latitude || !newSubmission.longitude) {
    return { isValid: false, assignedStatus: 'REJECTED', message: 'Missing required fields: photoUrl, latitude, or longitude.' };
  }

  // Create sanitized payload
  const sanitizedData = {
    photoUrl: newSubmission.photoUrl,
    latitude: newSubmission.latitude,
    longitude: newSubmission.longitude,
    notes: newSubmission.notes || '',
    // The optional 30-second video. Only its URL is kept; nothing about its
    // length is trusted from the client, since the video check downloads and
    // measures it.
    ...(typeof newSubmission.videoUrl === 'string' && newSubmission.videoUrl
      ? { videoUrl: newSubmission.videoUrl }
      : {}),
  };

  // Basic logic: If there are previous rounds, ensure they aren't submitting too frequently.
  // For demo: assume valid, but flag as PENDING for admin review because it's a photo.
  // In a real scenario, this is where we'd call an ML Vision API to classify the photo.
  
  return { 
    isValid: true, 
    assignedStatus: 'PENDING', 
    message: 'Submission received and is pending admin verification.',
    sanitizedData
  };
};

const greenOlympiadV0_1SubmissionVerifier: SubmissionVerifierFn = async (
  _participationData,
  _existingHistory,
  newSubmission,
) => {
  if (!newSubmission.photoUrl) {
    return {
      isValid: false,
      assignedStatus: 'REJECTED',
      message: 'Please upload your registration confirmation.',
    };
  }

  // No coordinates required -- and none accepted, so a client that sends them
  // anyway does not get them stored.
  const sanitizedData = {
    photoUrl: newSubmission.photoUrl,
    registrationId: newSubmission.registrationId || '',
  };

  return {
    isValid: true,
    assignedStatus: 'PENDING',
    message: 'Registration proof received and is pending verification.',
    sanitizedData,
  };
};

const submissionVerifiersMap: Record<string, SubmissionVerifierFn> = {
  'TREE_PLANTATION_0.1': treePlantationV0_1SubmissionVerifier,
  'GREEN_OLYMPIAD_0.1': greenOlympiadV0_1SubmissionVerifier,
};

export const verifySubmission = async (
  typeIdentifier: string, 
  version: string, 
  participationData: Record<string, any>,
  existingHistory: any[],
  newSubmission: Record<string, any>
) => {
  const key = `${typeIdentifier}_${version}`;
  const verifier = submissionVerifiersMap[key];
  
  if (!verifier) {
    // Default fallback if no custom logic exists
    return { 
      isValid: true, 
      assignedStatus: 'PENDING' as const,
      sanitizedData: newSubmission
    };
  }
  
  return await verifier(participationData, existingHistory, newSubmission);
};
