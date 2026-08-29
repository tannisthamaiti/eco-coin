/**
 * What the scheme's money is called, in one place.
 *
 * It has been called three things in the same app -- "BWFT" on the wallet card
 * (a leftover ticker from BarterWATER), "coins" in the officer's approval
 * screen, and "Eco-Coin" on the login page -- so a household saw one name, the
 * officer crediting them saw another, and neither matched the product name.
 * A currency with three names is one a person cannot ask about.
 *
 * Eco-Coin stays the name of the APP; this is the name of the money inside it.
 */

export const CURRENCY_NAME = 'Rainbow Currency';

/**
 * An amount with its unit. Goes through here rather than being interpolated at
 * each call site, so renaming the currency again is this file only -- and so a
 * short code can be introduced later for tight rows without hunting for every
 * place a number meets a name.
 */
export function formatCurrency(amount: number | string): string {
  return `${amount} ${CURRENCY_NAME}`;
}
