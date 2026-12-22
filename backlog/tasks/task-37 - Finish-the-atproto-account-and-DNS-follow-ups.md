---
id: TASK-37
title: Finish the atproto account and DNS follow-ups
status: To Do
assignee: []
created_date: '2026-12-22T13:50:51Z'
labels:
  - atproto
dependencies: []
references:
  - .github/workflows/deploy.yml
  - lexicons/me/benswift/researchOutput.json
  - https://github.com/bluesky-social/goat
priority: medium
type: chore
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The December 2026 atproto overhaul (commits `168403f9` to `a567e1d0`) is live, but these leftovers sit outside the repo or need a new post to exercise.

- Lexicon DNS: the `me.benswift.*` lexicons are published on the PDS, but nobody can resolve them without a TXT record named `_lexicon` on `benswift.me` with the content `did=did:plc:tevykrhi4kibtsipzci76d76`.
- Cloudflare SSL: a URL without its trailing slash redirects via plain `http://`, which suggests the zone connects to GitHub Pages in Flexible mode; Full should fix it. Atproto records no longer depend on that redirect.
- Cloudflare access: the `CLOUDFLARE_API_TOKEN` in the mise env belongs to the @llmsunplugged account and cannot see this zone. An agent needs a token scoped to `benswift.me` (DNS: Edit, Zone Settings: Edit) in `~/.config/mise/config.local.toml` as `CLOUDFLARE_API_TOKEN_BENSWIFT_ME`; both jobs can also be done in the dashboard.
- Recovery key: the only rotation keys on the DID are the ones Bluesky holds, so the identity cannot move without them. The AT-URIs are offered as citations, so they should outlive any one host. Ben has to do this himself: it needs the main account password and an emailed code, and the private key must never pass through an agent session. The `goat` CLI can do it.
- Second deploy: after announcing a post, the `atproto` job in `deploy.yml` triggers another deploy to add the "Reply on Bluesky" link. That path has not run for real yet.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 `dig +short TXT _lexicon.benswift.me` returns `did=did:plc:tevykrhi4kibtsipzci76d76`
- [ ] #2 A post URL without its trailing slash redirects straight to the https URL, and the site still loads
- [ ] #3 The rotationKeys at https://plc.directory/did:plc:tevykrhi4kibtsipzci76d76/data include a key Ben controls, with its private half stored safely offline
- [ ] #4 The first post announced after 23 December 2026 gets exactly one announcement, and its "Reply on Bluesky" link appears after the automatic second deploy
<!-- AC:END -->
