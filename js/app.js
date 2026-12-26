// TrialBridge page logic. The manual UI and the agent actions call the same
// methods on App.page, so both share one set of rules. Deterministic code
// (the adapter) makes every judgement; the assistant only explains results.
import {
  searchTrials,
  getTrial,
  screenTrial,
  outreachDraft,
  doctorChecklist,
  followUpIcs,
  DISCLAIMER,
} from "./clinicaltrials-adapter.js";

export const PARTNERS = [
  {
    label: "Riverside Trial Site Desk (sample partner site)",
    pageUrl: "https://jacksterling.go.altare.global/trial-site-desk/",
    networkUrl: "https://jacksterling.go.altare.global/trial-site-desk/trial_site_desk",
  },
  {
    label: "Northgate Trial Site Desk (sample partner site)",
    pageUrl: "https://jacksterling.go.altare.global/northgate-desk/",
    networkUrl: "https://jacksterling.go.altare.global/northgate-desk/northgate_desk",
  },
];
export const PARTNER = PARTNERS[0];

const PERSONA_COPY = {
  patient: {
    heading: "Find a clinical trial you can actually contact",
    intro:
      "Search live recruiting studies on ClinicalTrials.gov, pre-screen the hard criteria with code (not a model's guess), and build a shortlist with contacts, an outreach draft, and questions for your doctor.",
    shortlistTitle: "My shortlist",
  },
  caregiver: {
    heading: "Help someone you care for find a clinical trial",
    intro:
      "Search live recruiting studies on ClinicalTrials.gov on behalf of a family member, pre-screen the hard criteria with code (not a model's guess), and build a shortlist you can review together and take to their doctor.",
    shortlistTitle: "Shortlist to review together",
  },
};

class TrialBridgePage {
  constructor() {
    this.persona = "patient";
    this.profile = { age: null, sex: "" };
    this.lastSearch = null;
    this.results = [];
    this.verdictFilter = "";
    this.shortlist = new Map();
    this.version = 0;
  }

  getState() {
    return {
      site: "TrialBridge",
      disclaimer: DISCLAIMER,
      persona: this.persona,
      profile: { ...this.profile },
      version: this.version,
      lastSearch: this.lastSearch,
      results: this.results.map((t) => this.summarize(t)),
      shortlist: [...this.shortlist.values()].map((t) => this.summarize(t)),
      partnerSite: { ...PARTNER },
      partnerSites: PARTNERS.map((p) => ({ ...p })),
      canDo: [
        "Search live recruiting studies by condition, keyword, location, and radius",
        "Pre-screen age/sex hard criteria deterministically, marking the rest needs-confirmation",
        "Show sites, contacts, and the official eligibility criteria link",
        "Draft an outreach email and a doctor-discussion checklist (never sends anything)",
        "Ask the sample Riverside and Northgate partner desks about slots and materials, and compare them, after consent",
      ],
      cannotDo: [
        "Determine eligibility or give medical advice",
        "Enroll anyone in a study or contact a site on your behalf",
        "See non-public or unpublished studies",
      ],
    };
  }

  summarize(trial) {
    const screen = screenTrial(trial, this.profile);
    return {
      nctId: trial.nctId,
      title: trial.title,
      status: trial.status,
      phases: trial.phases,
      sponsor: trial.sponsor,
      conditions: trial.conditions.slice(0, 4),
      sex: trial.sex,
      minimumAge: trial.minimumAge,
      maximumAge: trial.maximumAge,
      locationCount: trial.locationCount,
      nearestLocation: trial.locations[0]
        ? {
            facility: trial.locations[0].facility,
            city: trial.locations[0].city,
            state: trial.locations[0].state,
            distanceMiles: trial.locations[0].distanceMiles,
          }
        : null,
      centralContact: trial.centralContacts[0] || null,
      preScreen: screen.verdict,
      officialRecord: trial.url,
      inShortlist: this.shortlist.has(trial.nctId),
    };
  }

  setPersona(persona) {
    if (!PERSONA_COPY[persona]) return { ok: false, reason: `Unknown persona "${persona}".` };
    this.persona = persona;
    this.version += 1;
    this.render();
    return { ok: true, persona, version: this.version };
  }

  setProfile(profile = {}) {
    const age = profile.age === "" || profile.age == null ? null : Number(profile.age);
    if (age !== null && (!Number.isFinite(age) || age < 0 || age > 130)) {
      return { ok: false, reason: "Age must be a number between 0 and 130." };
    }
    const sex = String(profile.sex || "").toUpperCase();
    if (!["", "FEMALE", "MALE"].includes(sex)) {
      return { ok: false, reason: "Sex must be FEMALE, MALE, or empty." };
    }
    this.profile = { age, sex };
    this.version += 1;
    this.render();
    return { ok: true, profile: { ...this.profile }, version: this.version };
  }

  async geocodeZip(zip) {
    const response = await fetch(`https://api.zippopotam.us/us/${encodeURIComponent(zip)}`);
    if (!response.ok) return null;
    const data = await response.json();
    const place = data.places?.[0];
    if (!place) return null;
    return { lat: Number(place.latitude), lon: Number(place.longitude), label: `${place["place name"]}, ${place["state abbreviation"]} ${zip}` };
  }

  async search(args = {}) {
    const condition = String(args.condition || "").trim();
    const term = String(args.term || "").trim();
    if (!condition && !term) {
      return { ok: false, reason: "Give a condition or keyword to search, for example \"breast cancer\"." };
    }
    let center = null;
    let centerLabel = "";
    let location = String(args.location || "").trim();
    let zip = String(args.zip || "").trim();
    // ClinicalTrials.gov query.locn matches place names only: a ZIP code in
    // the location text (e.g. "10001" or "New York, NY 10001") matches
    // nothing and zeroes the whole search, even with a valid geo filter.
    // Agents often put the ZIP in both fields, so normalize deterministically:
    // lift a ZIP out of location when zip is empty, and let the radius
    // search supersede location text whenever a ZIP is present.
    const zipInLocation = location.match(/\b(\d{5})(?:-\d{4})?\b/);
    if (!zip && zipInLocation) zip = zipInLocation[1];
    if (zip) location = "";
    if (zip) {
      if (!/^\d{5}$/.test(zip)) return { ok: false, reason: "ZIP code must be 5 digits." };
      try {
        center = await this.geocodeZip(zip);
      } catch {
        center = null;
      }
      if (!center) return { ok: false, reason: `Could not locate ZIP code ${zip}.` };
      centerLabel = center.label;
    }
    const requestedRadius = Number(args.radiusMiles) || 50;
    const baseQuery = {
      condition,
      term,
      status: args.status || "RECRUITING",
      location,
      pageSize: Math.min(Math.max(Number(args.pageSize) || 12, 1), 30),
    };
    let result;
    let effectiveRadius = center ? requestedRadius : null;
    let widened = "";
    try {
      result = await searchTrials({ ...baseQuery, center, radiusMiles: requestedRadius });
      // A radius search can legitimately match nothing (tiny radius, sparse
      // geo points). Widen deterministically instead of reporting a bare
      // zero, and say so in the result so nobody mistakes widened results
      // for matches inside the requested radius.
      if (center && !result.totalCount && requestedRadius < 200) {
        effectiveRadius = 200;
        result = await searchTrials({ ...baseQuery, center, radiusMiles: effectiveRadius });
        if (result.totalCount) {
          widened = `No matches within ${requestedRadius} miles of ${centerLabel}; widened to ${effectiveRadius} miles.`;
        }
      }
      if (center && !result.totalCount) {
        effectiveRadius = 1000;
        result = await searchTrials({ ...baseQuery, center, radiusMiles: effectiveRadius });
        if (result.totalCount) {
          widened = `No matches within 200 miles of ${centerLabel}; widened to ${effectiveRadius} miles.`;
        }
      }
    } catch (error) {
      return { ok: false, reason: `Live search failed: ${error.message}. Check your connection and try again.` };
    }
    this.results = result.trials;
    this.lastSearch = {
      condition,
      term,
      location,
      zip,
      centerLabel,
      radiusMiles: effectiveRadius,
      requestedRadiusMiles: center ? requestedRadius : null,
      widened,
      status: args.status || "RECRUITING",
      totalCount: result.totalCount,
      returned: result.trials.length,
      retrievedAt: result.retrievedAt,
      source: "ClinicalTrials.gov API v2 (live)",
    };
    this.version += 1;
    this.render();
    return {
      ok: true,
      ...this.lastSearch,
      results: this.results.map((t) => this.summarize(t)),
      disclaimer: DISCLAIMER,
      version: this.version,
    };
  }

  async findTrial(nctId) {
    const id = String(nctId || "").toUpperCase();
    const known = this.results.find((t) => t.nctId === id) || this.shortlist.get(id);
    if (known) return { ok: true, trial: known };
    try {
      return await getTrial(id);
    } catch (error) {
      return { ok: false, reason: `Could not fetch ${id}: ${error.message}` };
    }
  }

  async screen(args = {}) {
    const found = await this.findTrial(args.nctId);
    if (!found.ok) return found;
    const profile = {
      age: args.age != null && args.age !== "" ? Number(args.age) : this.profile.age,
      sex: args.sex || this.profile.sex,
    };
    return { ok: true, ...screenTrial(found.trial, profile), title: found.trial.title };
  }

  async addToShortlist(nctId) {
    const found = await this.findTrial(nctId);
    if (!found.ok) return found;
    this.shortlist.set(found.trial.nctId, found.trial);
    this.version += 1;
    this.render();
    return { ok: true, shortlist: [...this.shortlist.keys()], version: this.version };
  }

  removeFromShortlist(nctId) {
    const id = String(nctId || "").toUpperCase();
    if (!this.shortlist.delete(id)) return { ok: false, reason: `${id} is not in the shortlist.` };
    this.version += 1;
    this.render();
    return { ok: true, shortlist: [...this.shortlist.keys()], version: this.version };
  }

  async draft(args = {}) {
    const found = await this.findTrial(args.nctId);
    if (!found.ok) return found;
    return {
      ok: true,
      nctId: found.trial.nctId,
      emailDraft: outreachDraft(found.trial, this.persona),
      doctorChecklist: doctorChecklist(found.trial),
      disclaimer: DISCLAIMER,
    };
  }

  // ---- Rendering (manual UI; no-op when there is no page, e.g. in tests) ----
  render() {
    if (typeof document === "undefined") return;
    const copy = PERSONA_COPY[this.persona];
    const set = (id, text) => {
      const el = document.querySelector(id);
      if (el) el.textContent = text;
    };
    set("#hero-heading", copy.heading);
    set("#hero-intro", copy.intro);
    set("#shortlist-title", copy.shortlistTitle);
    document.querySelectorAll("[data-persona]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.persona === this.persona));
    });
    const meta = document.querySelector("#results-meta");
    if (meta) {
      meta.textContent = this.lastSearch
        ? `${this.lastSearch.totalCount ?? "?"} studies match on ClinicalTrials.gov; showing ${this.lastSearch.returned}. Retrieved ${new Date(this.lastSearch.retrievedAt).toLocaleString()}. Pre-screen marks are code checks, not eligibility decisions.`
        : "No search yet. Try a condition such as “breast cancer” or “type 2 diabetes”.";
    }
    const filterWrap = document.querySelector("#results-filter");
    if (filterWrap) filterWrap.hidden = this.results.length === 0;
    const list = document.querySelector("#results");
    if (list) {
      // Deterministic order: likely matches first, then needs-confirmation,
      // then hard-criteria mismatches; nearest site breaks ties. The marks
      // themselves never change — only the reading order.
      const rank = { "likely-match": 0, "needs-confirmation": 1, "likely-mismatch": 2 };
      const visible = this.results
        .filter((t) => !this.verdictFilter || screenTrial(t, this.profile).verdict === this.verdictFilter)
        .sort((a, b) => {
          const d = rank[screenTrial(a, this.profile).verdict] - rank[screenTrial(b, this.profile).verdict];
          if (d) return d;
          return (a.locations[0]?.distanceMiles ?? 1e9) - (b.locations[0]?.distanceMiles ?? 1e9);
        });
      list.replaceChildren(
        ...(visible.length
          ? visible.map((t) => this.trialCard(t))
          : [Object.assign(document.createElement("p"), { textContent: "No studies with this pre-screen mark in the current results. Try “All pre-screen marks”." })]),
      );
    }
    const short = document.querySelector("#shortlist");
    if (short) {
      const items = [...this.shortlist.values()];
      short.replaceChildren(
        ...(items.length
          ? items.map((t) => this.trialCard(t, true))
          : [Object.assign(document.createElement("p"), { textContent: "Nothing shortlisted yet. Add a study to build your contact list." })]),
      );
    }
  }

  trialCard(trial, inShortlist = false) {
    const screen = screenTrial(trial, this.profile);
    const card = document.createElement("article");
    card.className = "trial-card";
    const nearest = trial.locations[0];
    const contact = trial.centralContacts[0] || nearest?.contacts?.find((c) => c.email || c.phone) || {};
    card.innerHTML = `
      <h3></h3>
      <p class="trial-meta"></p>
      <p class="trial-screen"></p>
      <p class="trial-contact"></p>
      <div class="trial-actions">
        <a target="_blank" rel="noopener">Official record &amp; eligibility criteria</a>
        <button type="button" data-act="toggle"></button>
        <button type="button" data-act="draft">Outreach draft + doctor checklist</button>
        <button type="button" data-act="ics">Follow-up reminder (.ics)</button>
      </div>
      <div class="trial-draft" hidden></div>`;
    card.querySelector("h3").textContent = trial.title;
    card.querySelector(".trial-meta").textContent = [
      trial.nctId,
      trial.status,
      trial.phases.length ? `Phase ${trial.phases.join("/")}` : "",
      trial.sponsor,
      `${trial.locationCount} location(s)`,
      nearest
        ? `nearest: ${nearest.facility || nearest.city}, ${nearest.city} ${nearest.state}${nearest.distanceMiles != null ? ` (${nearest.distanceMiles} mi)` : ""}`
        : "",
      `ages ${trial.minimumAge || "any"}–${trial.maximumAge || "any"}, sex ${trial.sex}`,
    ]
      .filter(Boolean)
      .join(" · ");
    const screenEl = card.querySelector(".trial-screen");
    screenEl.textContent = `Pre-screen: ${screen.verdict.replace(/-/g, " ")} — ${screen.checks.map((c) => `${c.criterion}: ${c.result}`).join("; ")}. Needs confirmation by the study team.`;
    screenEl.dataset.verdict = screen.verdict;
    card.querySelector(".trial-contact").textContent =
      contact.email || contact.phone
        ? `Contact: ${[contact.name, contact.email, contact.phone].filter(Boolean).join(" · ")}`
        : "Contact: see the official record for site contacts.";
    const link = card.querySelector("a");
    link.href = trial.url;
    const toggle = card.querySelector('[data-act="toggle"]');
    toggle.textContent = inShortlist || this.shortlist.has(trial.nctId) ? "Remove from shortlist" : "Add to shortlist";
    toggle.addEventListener("click", async () => {
      if (this.shortlist.has(trial.nctId)) this.removeFromShortlist(trial.nctId);
      else await this.addToShortlist(trial.nctId);
    });
    card.querySelector('[data-act="draft"]').addEventListener("click", async () => {
      const box = card.querySelector(".trial-draft");
      const result = await this.draft({ nctId: trial.nctId });
      box.hidden = false;
      box.textContent = result.ok
        ? `Email draft (send it yourself; nothing is sent for you)\nTo: ${result.emailDraft.to || "(see official record)"}\nSubject: ${result.emailDraft.subject}\n\n${result.emailDraft.body}\n\n---\n${result.doctorChecklist.join("\n")}`
        : result.reason;
      if (result.ok && navigator.clipboard) {
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "copy-draft";
        copy.textContent = "Copy draft + checklist";
        copy.addEventListener("click", async () => {
          await navigator.clipboard.writeText(box.textContent.replace(/\nCopy draft \+ checklist$/, ""));
          copy.textContent = "Copied ✓";
          setTimeout(() => { copy.textContent = "Copy draft + checklist"; }, 2000);
        });
        box.append(document.createElement("br"), copy);
      }
    });
    card.querySelector('[data-act="ics"]').addEventListener("click", () => {
      const blob = new Blob([followUpIcs(trial)], { type: "text/calendar" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `trialbridge-${trial.nctId}-followup.ics`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
    return card;
  }
}

export class App {
  static page = new TrialBridgePage();
}

function wirePage() {
  const page = App.page;
  document.querySelectorAll("[data-persona]").forEach((button) => {
    button.addEventListener("click", () => page.setPersona(button.dataset.persona));
  });
  document.querySelector("#verdict-filter")?.addEventListener("change", (event) => {
    page.verdictFilter = event.target.value;
    page.render();
  });
  document.querySelectorAll("[data-example]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const ex = JSON.parse(chip.dataset.example);
      const form = document.querySelector("#search-form");
      if (!form) return;
      for (const [name, value] of Object.entries(ex)) {
        const field = form.elements.namedItem(name);
        if (field) field.value = value;
      }
      form.requestSubmit();
      document.querySelector("#results-meta")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  const form = document.querySelector("#search-form");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    page.setProfile({ age: data.get("age"), sex: data.get("sex") });
    const status = document.querySelector("#search-status");
    if (status) status.textContent = "Searching live ClinicalTrials.gov data…";
    const result = await page.search({
      condition: data.get("condition"),
      term: data.get("term"),
      location: data.get("location"),
      zip: data.get("zip"),
      radiusMiles: data.get("radiusMiles"),
      status: data.get("status"),
    });
    if (status) {
      status.textContent = result.ok
        ? `Found ${result.totalCount} matching studies; showing ${result.returned}.`
        : result.reason;
    }
  });
  page.render();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wirePage);
  else wirePage();
}
