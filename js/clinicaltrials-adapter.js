// clinicaltrials-adapter: a tiny, dependency-free adapter for the public
// ClinicalTrials.gov API v2, built for agentic websites.
//
// - No API key. The API sends `Access-Control-Allow-Origin: *`, so it works
//   straight from a static page in the visitor's browser.
// - Deterministic code makes every judgement here (search filters, age/sex
//   pre-screening, distance). An LLM using this adapter only explains results;
//   it never decides eligibility.
// - This is information screening only. It does not determine whether anyone
//   qualifies for a study and it is not medical advice. Always link back to
//   the official record on ClinicalTrials.gov.
//
// Usage:
//   import { searchTrials, screenTrial, trialUrl } from "./clinicaltrials-adapter.js";
//   const { totalCount, trials } = await searchTrials({ condition: "breast cancer" });
//   const verdict = screenTrial(trials[0], { age: 54, sex: "FEMALE" });

export const API_BASE = "https://clinicaltrials.gov/api/v2/studies";
export const DISCLAIMER =
  "TrialBridge does information screening only. It does not determine eligibility and is not medical advice. " +
  "Confirm every detail with the study team and your own doctor, and check the official record on ClinicalTrials.gov.";

/** Official record URL for a study. */
export function trialUrl(nctId) {
  return `https://clinicaltrials.gov/study/${encodeURIComponent(nctId)}`;
}

/** Parse an API age string such as "18 Years", "6 Months", "2 Weeks" into years. */
export function parseAgeYears(value) {
  if (!value || typeof value !== "string") return null;
  const match = value.trim().match(/^([\d.]+)\s*(Year|Month|Week|Day|Hour)s?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const perYear = { year: 1, month: 12, week: 52.1775, day: 365.25, hour: 8766 };
  return amount / perYear[unit];
}

/** Great-circle distance in miles between two lat/lon points, or null. */
export function distanceMiles(a, b) {
  if (!a || !b || ![a.lat, a.lon, b.lat, b.lon].every(Number.isFinite)) return null;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Build the API query URL for a search. Pure and testable.
 * options: { condition, term, status, location, center:{lat,lon}, radiusMiles,
 *            pageSize, pageToken }
 */
export function buildSearchUrl(options = {}) {
  const params = new URLSearchParams();
  params.set("format", "json");
  params.set("countTotal", "true");
  params.set("pageSize", String(Math.min(Math.max(options.pageSize || 20, 1), 100)));
  if (options.condition) params.set("query.cond", options.condition);
  if (options.term) params.set("query.term", options.term);
  // query.locn matches place names only; ZIP digits in it match nothing and
  // zero the search. With a geo center the radius supersedes location text.
  const hasCenter =
    options.center && Number.isFinite(options.center.lat) && Number.isFinite(options.center.lon);
  if (options.location && !hasCenter && !/\b\d{5}(?:-\d{4})?\b/.test(options.location)) {
    params.set("query.locn", options.location);
  }
  const status = options.status || "RECRUITING";
  if (status !== "ANY") params.set("filter.overallStatus", status);
  if (options.center && Number.isFinite(options.center.lat) && Number.isFinite(options.center.lon)) {
    const radius = Math.min(Math.max(options.radiusMiles || 50, 1), 1000);
    params.set(
      "filter.geo",
      `distance(${options.center.lat},${options.center.lon},${radius}mi)`,
    );
  }
  if (options.pageToken) params.set("pageToken", options.pageToken);
  return `${API_BASE}?${params.toString()}`;
}

/** Normalize one raw API study into the flat shape the UI and agents use. */
export function normalizeStudy(study, center = null) {
  const p = study?.protocolSection || {};
  const id = p.identificationModule || {};
  const status = p.statusModule || {};
  const elig = p.eligibilityModule || {};
  const contacts = p.contactsLocationsModule || {};
  const locations = (contacts.locations || []).map((loc) => ({
    facility: loc.facility || "",
    city: loc.city || "",
    state: loc.state || "",
    zip: loc.zip || "",
    country: loc.country || "",
    status: loc.status || "",
    geoPoint: loc.geoPoint || null,
    distanceMiles:
      center && loc.geoPoint ? Math.round(distanceMiles(center, loc.geoPoint) * 10) / 10 : null,
    contacts: (loc.contacts || []).map((c) => ({
      name: c.name || "",
      role: c.role || "",
      phone: c.phone || "",
      email: c.email || "",
    })),
  }));
  locations.sort((x, y) => (x.distanceMiles ?? 1e9) - (y.distanceMiles ?? 1e9));
  return {
    nctId: id.nctId || "",
    title: id.briefTitle || id.officialTitle || "(untitled study)",
    status: status.overallStatus || "",
    phases: p.designModule?.phases || [],
    studyType: p.designModule?.studyType || "",
    sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name || "",
    conditions: p.conditionsModule?.conditions || [],
    interventions: (p.armsInterventionsModule?.interventions || []).map((i) => i.name).filter(Boolean),
    summary: p.descriptionModule?.briefSummary || "",
    sex: elig.sex || "ALL",
    minimumAge: elig.minimumAge || null,
    maximumAge: elig.maximumAge || null,
    healthyVolunteers: elig.healthyVolunteers ?? null,
    eligibilityCriteria: elig.eligibilityCriteria || "",
    centralContacts: (contacts.centralContacts || []).map((c) => ({
      name: c.name || "",
      role: c.role || "",
      phone: c.phone || "",
      email: c.email || "",
    })),
    locations,
    locationCount: locations.length,
    startDate: status.startDateStruct?.date || "",
    primaryCompletionDate: status.primaryCompletionDateStruct?.date || "",
    lastUpdatePostDate: status.lastUpdatePostDateStruct?.date || "",
    url: id.nctId ? trialUrl(id.nctId) : "https://clinicaltrials.gov/",
  };
}

/**
 * Search recruiting studies. Returns { totalCount, trials, nextPageToken, sourceUrl }.
 * Throws on network/HTTP failure; callers turn that into an honest refusal.
 */
export async function searchTrials(options = {}, fetchImpl = fetch) {
  const url = buildSearchUrl(options);
  const response = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`ClinicalTrials.gov answered ${response.status}`);
  const data = await response.json();
  return {
    totalCount: data.totalCount ?? null,
    trials: (data.studies || []).map((s) => normalizeStudy(s, options.center || null)),
    nextPageToken: data.nextPageToken || null,
    sourceUrl: url,
    retrievedAt: new Date().toISOString(),
  };
}

/** Fetch and normalize one study by NCT id. */
export async function getTrial(nctId, fetchImpl = fetch) {
  if (!/^NCT\d{8}$/i.test(String(nctId || ""))) {
    return { ok: false, reason: `"${nctId}" is not an NCT id (expected NCT followed by 8 digits).` };
  }
  const response = await fetchImpl(`${API_BASE}/${nctId.toUpperCase()}?format=json`, {
    headers: { Accept: "application/json" },
  });
  if (response.status === 404) return { ok: false, reason: `No study ${nctId} on ClinicalTrials.gov.` };
  if (!response.ok) throw new Error(`ClinicalTrials.gov answered ${response.status}`);
  return { ok: true, trial: normalizeStudy(await response.json()) };
}

/**
 * Deterministic hard-criteria pre-screen. Code decides; the result is always
 * "needs confirmation" for anything the registry text alone cannot settle.
 * profile: { age (years, number), sex ("FEMALE"|"MALE"|""), healthyVolunteer (bool|null) }
 * Returns { verdict: "likely-match"|"needs-confirmation"|"likely-mismatch",
 *           checks: [{criterion, result, detail}], disclaimer }
 */
export function screenTrial(trial, profile = {}) {
  const checks = [];
  const minAge = parseAgeYears(trial.minimumAge);
  const maxAge = parseAgeYears(trial.maximumAge);
  if (Number.isFinite(profile.age)) {
    if (minAge !== null && profile.age < minAge) {
      checks.push({ criterion: "Minimum age", result: "mismatch", detail: `Study minimum is ${trial.minimumAge}; profile age is ${profile.age}.` });
    } else if (maxAge !== null && profile.age > maxAge) {
      checks.push({ criterion: "Maximum age", result: "mismatch", detail: `Study maximum is ${trial.maximumAge}; profile age is ${profile.age}.` });
    } else {
      checks.push({ criterion: "Age range", result: "match", detail: `Age ${profile.age} is inside ${trial.minimumAge || "no minimum"} to ${trial.maximumAge || "no maximum"}.` });
    }
  } else if (minAge !== null || maxAge !== null) {
    checks.push({ criterion: "Age range", result: "unknown", detail: `Study range is ${trial.minimumAge || "no minimum"} to ${trial.maximumAge || "no maximum"}; no age given.` });
  }
  const sex = String(profile.sex || "").toUpperCase();
  if (trial.sex && trial.sex !== "ALL") {
    if (sex && sex !== trial.sex) {
      checks.push({ criterion: "Sex", result: "mismatch", detail: `Study enrolls ${trial.sex}; profile sex is ${sex}.` });
    } else if (sex) {
      checks.push({ criterion: "Sex", result: "match", detail: `Study enrolls ${trial.sex}.` });
    } else {
      checks.push({ criterion: "Sex", result: "unknown", detail: `Study enrolls ${trial.sex} only; no sex given.` });
    }
  } else {
    checks.push({ criterion: "Sex", result: "match", detail: "Study enrolls all sexes." });
  }
  if (trial.healthyVolunteers === false && profile.healthyVolunteer === true) {
    checks.push({ criterion: "Healthy volunteers", result: "mismatch", detail: "Study does not accept healthy volunteers." });
  }
  checks.push({
    criterion: "Full eligibility criteria",
    result: "unknown",
    detail: "The registry lists detailed inclusion/exclusion criteria that only the study team can confirm. Read them at the official record before contacting the site.",
  });
  const verdict = checks.some((c) => c.result === "mismatch")
    ? "likely-mismatch"
    : checks.some((c) => c.result === "unknown")
      ? "needs-confirmation"
      : "likely-match";
  return { nctId: trial.nctId, verdict, checks, officialRecord: trial.url, disclaimer: DISCLAIMER };
}

/** Plain-text outreach email draft. The visitor sends it themselves; nothing is sent here. */
export function outreachDraft(trial, persona = "patient") {
  const contact = trial.centralContacts[0] || trial.locations[0]?.contacts?.[0] || {};
  const who =
    persona === "caregiver"
      ? "I am writing on behalf of a family member who may be interested in this study."
      : "I am writing because I may be interested in this study.";
  return {
    to: contact.email || "",
    subject: `Question about study ${trial.nctId}: ${trial.title}`,
    body: [
      `Hello${contact.name ? " " + contact.name : ""},`,
      "",
      `${who} I found it on ClinicalTrials.gov (${trial.url}).`,
      "",
      "Could you please tell me:",
      "1. Is the study still recruiting, and at which locations?",
      "2. What are the key eligibility criteria I should check first?",
      "3. What happens at a first screening visit, and what should I bring?",
      "4. Are travel or other costs reimbursed?",
      "",
      "Thank you for your time.",
      "",
      "[Your name]",
      "[Your phone number]",
    ].join("\n"),
    note: "Draft only. TrialBridge never sends email. Review it, add your details, and send it yourself.",
  };
}

/** Doctor-discussion checklist for one trial, as plain text lines. */
export function doctorChecklist(trial) {
  return [
    `Study: ${trial.title} (${trial.nctId})`,
    `Official record: ${trial.url}`,
    `Status: ${trial.status}; phase: ${trial.phases.join(", ") || "not listed"}; sponsor: ${trial.sponsor || "not listed"}`,
    "Questions for my doctor:",
    "- Does this study fit my diagnosis and treatment history?",
    "- What are the possible benefits and risks compared with standard care?",
    "- Would joining affect my current treatment or other options?",
    "- What extra visits, tests, or travel would it mean?",
    "- Who do I contact if I want to be screened?",
    DISCLAIMER,
  ];
}

/** Build an .ics calendar file body for a follow-up reminder. */
export function followUpIcs(trial, daysFromNow = 7, now = new Date()) {
  const start = new Date(now.getTime() + daysFromNow * 86400000);
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const end = new Date(start.getTime() + 30 * 60000);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TrialBridge//Follow-up//EN",
    "BEGIN:VEVENT",
    `UID:${trial.nctId}-${stamp(now)}@trialbridge`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:Follow up on clinical trial ${trial.nctId}`,
    `DESCRIPTION:${trial.title}\\nOfficial record: ${trial.url}\\n${DISCLAIMER}`,
    `URL:${trial.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}
