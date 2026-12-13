# Hosting, Local Fallback, and Visual Guardrails

## Hosting Target

The Bike Challenge site runs on Cloudflare Workers via Alchemy
(`alchemy.run.ts` and `.github/workflows/deploy-cloudflare.yml`). Production
serves `thebikechallenge.cc` and `www.thebikechallenge.cc`, and pull requests
receive per-PR Cloudflare Worker previews. Production and preview deployments
never target Netlify.

## Local JSON Content Fallback

`app/composables/useSiteContent.ts` falls back to `app/data/site-content.json`
whenever `WP_API_BASE` is unset or a WordPress ACF request fails while
`WP_USE_LOCAL_FALLBACK` is enabled. Preserve `app/data/site-content.json`
until live WordPress ACF production endpoints are verified and the maintainer
approves removing the fallback.

## Mandatory Visual Verification

Any change to user-facing UI, templates, or styles requires automated
Playwright verification across both desktop (`1280x800`) and mobile (`390x844`)
viewports before handoff. Capture PNG screenshots and H.264 `.mp4` walkthroughs
under `.github/assets/` and cite them in the pull request description.
