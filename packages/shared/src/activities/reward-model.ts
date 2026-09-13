/**
 * What an activity actually gives you. Two different things, never one.
 *
 * TOKEN            a per-tree entitlement. One tree, one token. It has a life:
 *                  active while photographed, lapsed when not, dead for good if
 *                  the tree dies. It is a credential that gates a benefit, and
 *                  it is not spendable.
 *
 * RAINBOW CURRENCY money. It is earned once, it does not lapse, and it does not
 *                  depend on a tree still standing.
 *
 * These were conflated: approving a tree credited Rainbow Currency AND created
 * a token, so two trees showed as "2 Active" under My trees and "2 Rainbow
 * Currency" in the balance -- the same two facts counted twice, in units that
 * mean different things. A household reading that cannot tell whether they hold
 * two things or four.
 *
 * Declared per activity, here, rather than inferred from whether an event
 * happens to carry reward amounts. An activity that pays nothing and an
 * activity whose organiser left the amounts blank are not the same situation,
 * and only one of them is a mistake.
 */

export type RewardModel = {
  /** Does approving a round credit Rainbow Currency? */
  currency: boolean;
  /** Does a round represent a token -- something with a life to keep up? */
  tokens: boolean;
};

const REWARD_MODELS: Record<string, RewardModel> = {
  // One tree, one token. No currency: a tree is an ongoing obligation, and
  // paying money for it once would reward planting rather than keeping alive.
  TREE_PLANTATION: { currency: false, tokens: true },

  // A registration is done and stays done. There is nothing to photograph
  // again, so a token -- which exists to be kept up -- would be meaningless,
  // and it must not appear under "My trees" because it is not a tree.
  GREEN_OLYMPIAD: { currency: true, tokens: false },

  // A disposal is done the moment it happens. Nothing to keep alive, so no
  // token, and paid in currency straight away when its checks pass.
  WASTE_DISPOSAL: { currency: true, tokens: false },
};

/**
 * The reward model for an activity.
 *
 * An unknown activity gets neither. Failing closed matters here: guessing
 * `currency: true` for something unrecognised would mint money on approval, and
 * money minted by mistake is not something an officer can take back.
 */
export function getRewardModel(typeIdentifier?: string): RewardModel {
  return (typeIdentifier && REWARD_MODELS[typeIdentifier]) || { currency: false, tokens: false };
}

/** Activities whose rounds are tokens -- what "My trees" is allowed to count. */
export const TOKEN_ACTIVITIES = Object.entries(REWARD_MODELS)
  .filter(([, m]) => m.tokens)
  .map(([k]) => k);
