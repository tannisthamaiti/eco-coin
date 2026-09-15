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

const wasteDisposalV0_1Verifier: ParticipationVerifierFn = (rules, data) => {
  const eligibility = readEligibility(rules);

  // District is required, not optional as it is for the other activities.
  // This activity pays without an officer, so the event's district rule is the
  // only place anyone decides who may take part, and it cannot be skipped by
  // leaving the field empty.
  if (!data.district || !String(data.district).trim()) {
    return { isValid: false, message: 'Please choose your district.' };
  }

  const allowedDistricts: string[] = eligibility.allowedDistricts || [];
  if (allowedDistricts.length > 0) {
    const districtMatch = allowedDistricts.some(
      (d) => d.toLowerCase().trim() === String(data.district).toLowerCase().trim(),
    );
    if (!districtMatch) {
      return { isValid: false, message: `Households may take part from: ${allowedDistricts.join(', ')}.` };
    }
  }

  return { isValid: true };
};

// Map of TypeIdentifier_Version -> VerifierFunction
const verifiersMap: Record<string, ParticipationVerifierFn> = {
  'TREE_PLANTATION_0.1': treePlantationV0_1Verifier,
  'GREEN_OLYMPIAD_0.1': greenOlympiadV0_1Verifier,
  'WASTE_DISPOSAL_0.1': wasteDisposalV0_1Verifier,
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
  // A 30-second video and the location. The photo was dropped: a slow walk
  // round the tree shows more of it than one still, and the verification checks
  // take their frames from the video.
  if (
    typeof newSubmission.videoUrl !== 'string' || !newSubmission.videoUrl ||
    !newSubmission.latitude || !newSubmission.longitude
  ) {
    return {
      isValid: false,
      assignedStatus: 'REJECTED',
      // An older app still offers a photo instead, so the message says what to
      // do rather than naming a missing field.
      message: 'Please record the 30-second video of your tree and fetch your location. If the app only offers a photo, please update it.',
    };
  }

  // Only the video's URL is kept. Its length is measured by the video check,
  // never trusted from the client. A photo sent by an older app is not stored.
  const sanitizedData = {
    videoUrl: newSubmission.videoUrl,
    // How the app says the video was made: recorded in the app, or chosen from
    // the phone's gallery. Shown to the officer, because a gallery video is
    // weaker evidence of the tree as it is today. It decides nothing: the server
    // measures the file itself and cuts anything over 30 seconds.
    videoSource: newSubmission.videoSource === 'uploaded' ? 'uploaded' : 'recorded',
    latitude: newSubmission.latitude,
    longitude: newSubmission.longitude,
    notes: newSubmission.notes || '',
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

const wasteDisposalV0_1SubmissionVerifier: SubmissionVerifierFn = async (
  _participationData,
  _existingHistory,
  newSubmission,
) => {
  const latitude = Number(newSubmission.latitude);
  const longitude = Number(newSubmission.longitude);

  // Numbers, not merely present. The tree verifier's truthiness test would let
  // a string like "abc" through; here a location is part of what gets paid for.
  if (
    !newSubmission.photoUrl ||
    newSubmission.latitude === undefined || newSubmission.longitude === undefined ||
    !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 || Math.abs(longitude) > 180
  ) {
    return {
      isValid: false,
      assignedStatus: 'REJECTED',
      message: 'Please take or choose the photo and wait for your location before sending.',
    };
  }

  const sanitizedData = {
    photoUrl: newSubmission.photoUrl,
    // Taken in the app, or chosen from the phone's gallery. Kept so payments
    // made on a gallery photo can be found and reviewed; it decides nothing.
    photoSource: newSubmission.photoSource === 'uploaded' ? 'uploaded' : 'camera',
    // When the phone says a gallery photo was taken, read before the app
    // compressed it. Only a well-formed date is kept; the photo date check
    // prefers the date in the stored file and uses this when there is none.
    photoTakenAt:
      newSubmission.photoSource === 'uploaded' &&
      typeof newSubmission.photoTakenAt === 'string' &&
      !Number.isNaN(Date.parse(newSubmission.photoTakenAt))
        ? new Date(newSubmission.photoTakenAt).toISOString()
        : null,
    latitude,
    longitude,
    notes: typeof newSubmission.notes === 'string' ? newSubmission.notes.slice(0, 500) : '',
  };

  // PENDING, like every other activity. The approval comes from the published
  // automatic rule after the checks pass, not from this function, so a round
  // is never stored as approved before anything has looked at it.
  return {
    isValid: true,
    assignedStatus: 'PENDING',
    message: 'Received. Checking your photo now.',
    sanitizedData,
  };
};

const submissionVerifiersMap: Record<string, SubmissionVerifierFn> = {
  'TREE_PLANTATION_0.1': treePlantationV0_1SubmissionVerifier,
  'GREEN_OLYMPIAD_0.1': greenOlympiadV0_1SubmissionVerifier,
  'WASTE_DISPOSAL_0.1': wasteDisposalV0_1SubmissionVerifier,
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
