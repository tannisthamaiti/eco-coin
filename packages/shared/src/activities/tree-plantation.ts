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
    required: ["rewards", "eligibility"],
    properties: {
      // How much a single household may earn from this drive in total. Set by
      // the organiser per event rather than fixed in code: a one-tree pilot and
      // a plant-your-whole-plot campaign are the same activity with different
      // ceilings. Enforced when the reward is granted, not merely displayed.
      maxTokensPerProfile: {
        type: "number",
        title: "Maximum tokens per household",
        description: "Total Power Utility tokens one household can earn from this drive.",
        default: 1,
        minimum: 1
      },
      rewards: {
        type: "object",
        title: "Token Rewards per Tree Type",
        required: ["neem", "banyan", "peepal", "mango", "oak"],
        properties: {
          neem: { type: "number", title: "Reward for Neem Tree (Rainbow Currency)", default: 10, minimum: 0 },
          banyan: { type: "number", title: "Reward for Banyan Tree (Rainbow Currency)", default: 15, minimum: 0 },
          peepal: { type: "number", title: "Reward for Peepal Tree (Rainbow Currency)", default: 15, minimum: 0 },
          mango: { type: "number", title: "Reward for Mango Tree (Rainbow Currency)", default: 12, minimum: 0 },
          oak: { type: "number", title: "Reward for Oak Tree (Rainbow Currency)", default: 20, minimum: 0 }
        }
      },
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
    required: ["photoUrl", "latitude", "longitude"],
    properties: {
      photoUrl: {
        type: "string",
        title: "Tree Photo",
        description: "Upload a clear photo of the planted tree.",
        meta: { requiresCamera: true }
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
