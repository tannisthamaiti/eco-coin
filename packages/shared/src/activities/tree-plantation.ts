export const TreePlantationActivityType = {
  typeIdentifier: 'TREE_PLANTATION',
  name: 'Tree Plantation',
  description: 'Initiative to plant and nurture trees to combat climate change.',
};

export const TreePlantationVersion0_1 = {
  typeIdentifier: TreePlantationActivityType.typeIdentifier,
  version: "0.1",
  name: 'Tree Plantation v0.1',
  description: 'Tree plantation event supporting 5 specific tree types with age and district eligibility.',
  
  // What the Admin fills out when creating this specific event.
  creationSchema: {
    type: "object",
    required: ["eligibility"],
    properties: {
      // How many TOKENS a single household may earn from this drive. Set by
      // the organiser per event rather than fixed in code: a one-tree pilot and
      // a plant-your-whole-plot campaign are the same activity with different
      // ceilings. Enforced when the token is granted, not merely displayed.
      maxTokensPerProfile: {
        type: "number",
        title: "Maximum trees per household",
        description: "One tree earns one token. This is the most a household can hold from this drive.",
        default: 1,
        minimum: 1
      },
      // NO CURRENCY AMOUNTS. A tree earns a token, not money -- see
      // reward-model.ts. The per-species figures that used to live here (neem
      // 10, oak 20) credited Rainbow Currency on approval, so two trees showed
      // as "2 Active" under My trees AND "2 Rainbow Currency" in the balance:
      // the same two facts counted twice, in units that mean different things.
      //
      // Species is still recorded on the submission; it just does not set a
      // price, because there is no price. A neem and an oak are one token each.
      eligibility: {
        type: "object",
        title: "Eligibility Rules",
        required: ["allowedDistricts", "minAge", "maxAge"],
        properties: {
          allowedDistricts: {
            type: "array",
            title: "Allowed Districts",
            description: "Districts where households may take part.",
            items: { type: "string" },
            minItems: 1,
            // Renders as a state -> district picker rather than a comma
            // separated text box. See SchemaForm.
            meta: { requiresDistricts: true }
          },
          minAge: { type: "number", title: "Minimum Age", default: 18, minimum: 1 },
          maxAge: { type: "number", title: "Maximum Age", default: 100, minimum: 1 }
        }
      }
    }
  },

  // What the User fills out to participate in the event.
  participationSchema: {
    type: "object",
    required: ["district", "age", "pledge"],
    properties: {
      district: {
        type: "string",
        title: "Your District",
        description: "Which district are you participating from?"
      },
      age: {
        type: "number",
        title: "Your Age",
        minimum: 1
      },
      pledge: {
        type: "boolean",
        title: "I pledge to plant and nurture the trees",
        default: false
      }
    }
  },

  // What the User fills out for each verification round/submission.
  submissionSchema: {
    type: "object",
    // A video, not a photo: a slow walk round the tree shows more of it than
    // one still, and the verification checks take their frames from it.
    required: ["videoUrl", "latitude", "longitude"],
    properties: {
      videoUrl: {
        type: "string",
        title: "30-second video",
        description: "Walk slowly around the tree while the camera records.",
        meta: { requiresVideo: true, seconds: 30 }
      },
      videoSource: {
        type: "string",
        title: "How the video was made",
        description: "Recorded in the app, or chosen from the phone. Only the first 30 seconds of a chosen video are kept.",
        enum: ["recorded", "uploaded"]
      },
      latitude: {
        type: "number",
        title: "Latitude",
        meta: { requiresLocation: true }
      },
      longitude: {
        type: "number",
        title: "Longitude",
        meta: { requiresLocation: true }
      },
      notes: {
        type: "string",
        title: "Additional Notes",
        description: "Any extra information about the tree's health."
      }
    }
  }
};
