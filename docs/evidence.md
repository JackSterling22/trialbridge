# TrialBridge — verification evidence

Checked 2026-12-26/27. Reproduce any line yourself; nothing here needs a key.

## Official listing
- TrialBridge is merged into the official Open Agentic Web site list:
  https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md
  (PR https://github.com/cognizant-ai-labs/agentic-web/pull/414, merged 2026-12-27).

## Stage 1 file checks (official checker)
Run from the official repo:
`node conformance/check_site.mjs <url> --files-only`
- https://jacksterling22.github.io/trialbridge/ — files meet the Stage 1 criteria
- https://jacksterling.go.altare.global/trial-site-desk/ — files meet the Stage 1 criteria
- https://jacksterling.go.altare.global/northgate-desk/ — files meet the Stage 1 criteria
(--files-only skips the page check by design; the live page check is the
zero-key search + BYOK consent flow on the site itself.)

## Adapter tests
13 deterministic tests, no network:
https://github.com/JackSterling22/clinicaltrials-adapter (`node --test`, 13 pass)

## Accessibility
axe-core, WCAG 2 A/AA rules, main page including search-results state:
0 violations (2026-12-26).

## Live end-to-end (free-tier BYOK key)
Search returned 68 recruiting breast-cancer matches near New York with real
NCT IDs; consent cards authorized cross-site calls to both sample desks;
comparison table returned; submit_interest completed through the partner
site's own confirmation window with a reference number.
