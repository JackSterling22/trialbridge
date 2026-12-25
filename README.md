# TrialBridge

An open agentic website that helps patients and caregivers turn live
ClinicalTrials.gov recruiting studies into a contactable shortlist.

- **Zero-key workbench:** search by condition/keyword/location/radius, deterministic
  age/sex pre-screening (code decides, marked `needs-confirmation` where the
  registry cannot settle it), sites and contacts, outreach email draft,
  doctor-discussion checklist, follow-up `.ics` reminder, patient/caregiver
  persona switch. No account, no AI key needed.
- **BYOK assistant:** 3 agents (front + search specialist + screening
  specialist) on the official Open Agentic Web browser runtime. Grounded
  actions call the same page functions as the manual UI.
- **Partner site:** with the visitor's consent, the assistant asks the sample
  Riverside Trial Site Desk (`../partner-site/`, second origin) about screening
  slots, contacts, and materials, and can record a sample interest request
  that the visitor confirms in the partner's own window.
- **Reusable component:** `js/clinicaltrials-adapter.js`, also published as
  `../components/clinicaltrials-adapter/` with its own README.

Medical safety: information screening only. TrialBridge does not determine
eligibility and is not medical advice; every study links to its official
ClinicalTrials.gov record.

## Run locally

```shell
# partner first (second origin), then the main site
node <spec-repo>/skills/agentify-website/scripts/serve_site.mjs ../partner-site --port 18081 --open-as localhost
node <spec-repo>/skills/agentify-website/scripts/serve_site.mjs . --port 18080 --open-as 127.0.0.1
```

Open http://127.0.0.1:18080/ . The workbench works with no key. For the
assistant, add your own provider key in **AI model settings** (BYOK; on
loopback hosts the runtime saves keys in a cookie any local site can read, so
use a low-limit key and delete the setup afterwards).

## Linked site

- Partner network: `https://jacksterling.go.altare.global/trial-site-desk/trial_site_desk` (local only).
  Before hosting, replace it in `trialbridge.hocon` (`tools` + `link_labels`)
  and its origin in `agent-manifest.json` `allowed_peers` with the partner's
  https URL, then rebuild. If the tool name changes, update the "How to work"
  line that names `trial_site_desk`.
- The consent card shows the partner label, host, and first 140 characters of
  the request. **Always allow** skips the card for that host until reload.
- Requests contain only a condition keyword, NCT id, and slot id — never
  names, emails, phone numbers, or health details. The runtime does not
  filter requests, so the visitor checks them on the card.
- The partner network runs in the visitor's browser on their key, with only
  the actions its bridge shares; a call costs more than the card's estimate.
- The partner's shared write opens in the partner's own window, where the
  visitor types their details; the chat gets only a reference.

## Build / check

```shell
node <spec-repo>/skills/agentify-website/scripts/build_network.mjs trialbridge.hocon --manifest agent-manifest.json
node <spec-repo>/conformance/check_site.mjs http://127.0.0.1:18080/ --local-site --chrome <chrome>
```

Never edit generated files (`trialbridge.network.json`, `agent-mcp.json`,
`.well-known/*`, `bridge/action-bridge.html`, `bridge/agent-manifest.json`)
by hand; change the `.hocon` or manifest and rebuild.

## Hosting notes

Static hosting with HTTPS. Public files (`agent-manifest.json`, `links.json`,
`trialbridge.network.json`) need `Access-Control-Allow-Origin: *` so other
agent sites can read them; GitHub Pages sends this by default. The site must
stay online through judging (until 2027-01-18) and ideally beyond.
