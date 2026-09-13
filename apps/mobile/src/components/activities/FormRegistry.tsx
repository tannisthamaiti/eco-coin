import React from 'react';
import { Text } from '../Text';
import { TreePlantationV0_1_SubmissionForm } from './TreePlantationV0_1_SubmissionForm';
import { TreePlantationV0_1_RewardForm } from './TreePlantationV0_1_RewardForm';
import { GreenOlympiadV0_1_SubmissionForm } from './GreenOlympiadV0_1_SubmissionForm';
import { GreenOlympiadV0_1_RewardForm } from './GreenOlympiadV0_1_RewardForm';
import { WasteDisposalV0_1_SubmissionForm } from './WasteDisposalV0_1_SubmissionForm';
import { WasteDisposalV0_1_RewardForm } from './WasteDisposalV0_1_RewardForm';

/**
 * Registry for mapping an Activity Type + Version to its corresponding forms.
 * This ensures loose coupling between the routing/UI screens and the activity-specific form implementations.
 */

// User submission form renderer
export const renderActivitySubmissionForm = (typeIdentifier: string, version: string, data: any, onChange: (k: string, v: any) => void) => {
  const identifier = `${typeIdentifier}_${version}`;

  switch (identifier) {
    case 'TREE_PLANTATION_0.1':
      return <TreePlantationV0_1_SubmissionForm data={data} onChange={onChange} />;
    case 'GREEN_OLYMPIAD_0.1':
      return <GreenOlympiadV0_1_SubmissionForm data={data} onChange={onChange} />;
    case 'WASTE_DISPOSAL_0.1':
      return <WasteDisposalV0_1_SubmissionForm data={data} onChange={onChange} />;
    default:
      return <Text variant="paragraph" color="error">No submission form registered for {identifier}</Text>;
  }
};

// Admin reward form renderer
export const renderActivityRewardForm = (typeIdentifier: string, version: string, props: any) => {
  const identifier = `${typeIdentifier}_${version}`;

  switch (identifier) {
    case 'TREE_PLANTATION_0.1':
      return <TreePlantationV0_1_RewardForm {...props} />;
    case 'GREEN_OLYMPIAD_0.1':
      return <GreenOlympiadV0_1_RewardForm {...props} />;
    case 'WASTE_DISPOSAL_0.1':
      return <WasteDisposalV0_1_RewardForm {...props} />;
    default:
      return <Text variant="paragraph" color="error">No reward form registered for {identifier}</Text>;
  }
};
