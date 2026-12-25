// Reads TrialBridge shares with other agent sites through its action bridge.
// Only public facts: what the site does, its disclaimer, and its partner link.
// Nothing about a visitor (persona, profile, shortlist) ever leaves this origin.
import { DISCLAIMER } from "../js/clinicaltrials-adapter.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.getSiteStateAction());
  }

  static getSiteStateAction() {
    return {
      name: "get_site_state",
      description:
        "Read what TrialBridge offers: live ClinicalTrials.gov search, deterministic age/sex pre-screening, shortlists, outreach drafts, and a sample partner trial-site desk. Information screening only, not eligibility determination or medical advice. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => ({
        site: "TrialBridge",
        disclaimer: DISCLAIMER,
        canDo: [
          "Search live recruiting studies by condition, keyword, location, and radius",
          "Pre-screen age/sex hard criteria deterministically, marking the rest needs-confirmation",
          "Draft an outreach email and a doctor-discussion checklist (never sends anything)",
        ],
        cannotDo: [
          "Determine eligibility or give medical advice",
          "Enroll anyone in a study or contact a site on your behalf",
        ],
        partnerSite: {
          label: "Riverside Trial Site Desk (sample partner site)",
          pageUrl: "https://jacksterling.go.altare.global/trial-site-desk/",
          networkUrl: "https://jacksterling.go.altare.global/trial-site-desk/trial_site_desk",
        },
        dataSource: "ClinicalTrials.gov API v2 (live, public)",
      }),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
