export interface GetGoLiveStatusRequestDto {
  shopId: string;
}

export interface GoLiveCriterion {
  key: string;
  met: boolean;
  description: string;
  /**
   * True when this criterion currently blocks switching the shop online. `met` stays strict (fully
   * satisfied); an item inside its 30-day legal grace (spec §15) is `met: false, blocking: false`.
   * The switch-on button follows `blocking`, not `met`.
   */
  blocking: boolean;
  needsAcceptance: boolean;
  appliesFrom: string | null; // 'YYYY-MM-DD' Europe/Berlin, only for legal items inside grace
}

export interface GetGoLiveStatusResultDto {
  allMet: boolean;
  criteria: GoLiveCriterion[];
  hasAnyProducts: boolean; // true if the shop has at least one non-deleted product (dish or combo), regardless of availability/allergen declaration
}
