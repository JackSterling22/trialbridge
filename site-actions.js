// Registers TrialBridge's operations with the agent runtime.
// Only names in agent-manifest.json actions.agentTools become model tools,
// called website_<name>. Each action wraps the same App.page method the
// manual UI uses, so agents and visitors share one set of rules.
import { App } from "./js/app.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getSiteStateAction());
    actions.register(SiteActions.searchTrialsAction());
    actions.register(SiteActions.screenTrialAction());
    actions.register(SiteActions.setPersonaAction());
    actions.register(SiteActions.addToShortlistAction());
    actions.register(SiteActions.removeFromShortlistAction());
    actions.register(SiteActions.draftOutreachAction());
  }

  static getSiteStateAction() {
    return {
      name: "get_site_state",
      description:
        "Read TrialBridge's current persona (patient/caregiver), pre-screen profile, last search, current results, shortlist, partner site link, and what the site can and cannot do. Call it before answering about current results or the shortlist, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static searchTrialsAction() {
    return {
      name: "search_trials",
      description:
        "Call it only when the visitor asks to find studies. Search live ClinicalTrials.gov data by condition and/or keyword, optionally near a city/state or within radiusMiles of a 5-digit US ZIP code. Returns total matches and summarized studies with deterministic age/sex pre-screen marks. Information screening only: never present results as eligibility decisions.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          condition: { type: "string", maxLength: 120, description: "Condition or disease, e.g. \"breast cancer\"." },
          term: { type: "string", maxLength: 120, description: "Optional keyword, e.g. \"immunotherapy\"." },
          location: { type: "string", maxLength: 80, description: "Optional city or state text." },
          zip: { type: "string", description: "Optional 5-digit US ZIP code for radius search." },
          radiusMiles: { type: "number", minimum: 1, maximum: 1000, description: "Radius around the ZIP code, in miles. Default 50." },
          status: {
            type: "string",
            enum: ["RECRUITING", "NOT_YET_RECRUITING", "ACTIVE_NOT_RECRUITING", "ANY"],
            description: "Recruitment status filter. Default RECRUITING.",
          },
          pageSize: { type: "integer", minimum: 1, maximum: 30, description: "How many studies to return. Default 12." },
        },
      },
      execute: (args) => App.page.search(args),
    };
  }

  static screenTrialAction() {
    return {
      name: "screen_trial",
      description:
        "Deterministically pre-screen one study's hard criteria (age range, sex) for a profile. Code decides; anything the registry cannot settle is marked needs-confirmation. This is information screening only, never an eligibility determination. Give the NCT id from search results, plus age and sex if the visitor shared them.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["nctId"],
        properties: {
          nctId: { type: "string", description: "NCT id, e.g. NCT06418204." },
          age: { type: "number", minimum: 0, maximum: 130, description: "Age in years, if known." },
          sex: { type: "string", enum: ["FEMALE", "MALE"], description: "Sex, if known." },
        },
      },
      execute: (args) => App.page.screen(args),
    };
  }

  static setPersonaAction() {
    return {
      name: "set_persona",
      description:
        "Call it only when the visitor asks. Switch the page between patient and caregiver perspective; wording and the shortlist title change. Reversible on the page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["persona"],
        properties: {
          persona: { type: "string", enum: ["patient", "caregiver"], description: "Whose perspective to use." },
        },
      },
      execute: (args) => App.page.setPersona(args.persona),
    };
  }

  static addToShortlistAction() {
    return {
      name: "add_to_shortlist",
      description:
        "Call it only when the visitor asks, with an NCT id from search results. Add the study to the visible shortlist, keeping existing items. Reversible. Does not contact the study or enroll anyone.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["nctId"],
        properties: {
          nctId: { type: "string", description: "NCT id from search results." },
        },
      },
      execute: (args) => App.page.addToShortlist(args.nctId),
    };
  }

  static removeFromShortlistAction() {
    return {
      name: "remove_from_shortlist",
      description:
        "Call it only when the visitor asks. Remove one study from the visible shortlist by NCT id. Reversible by adding it again.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["nctId"],
        properties: {
          nctId: { type: "string", description: "NCT id in the shortlist." },
        },
      },
      execute: (args) => App.page.removeFromShortlist(args.nctId),
    };
  }

  static draftOutreachAction() {
    return {
      name: "draft_outreach",
      description:
        "Draft (never send) an outreach email and a doctor-discussion checklist for one study by NCT id, worded for the current persona. The visitor reviews and sends it themselves.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["nctId"],
        properties: {
          nctId: { type: "string", description: "NCT id from search results or the shortlist." },
        },
      },
      execute: (args) => App.page.draft(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
