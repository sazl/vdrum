# Website: landing page and downloads

The landing page in `site/` is served by a Cloudflare Worker, `vdrum-site`, at
<https://vdrum.sazl.ca> (and `vdrum-site.<account subdomain>.workers.dev`). It lists the files of one
GitHub release, which are copied into the Worker's static assets, so the downloads come from
Cloudflare and not from GitHub.

## Where the builds run

The release files are built by GitHub Actions (`.github/workflows/release.yml`), not by Cloudflare.

* Cloudflare's build systems run Linux x86_64 only: Workers Builds on Ubuntu 24.04
  (<https://developers.cloudflare.com/workers/ci-cd/builds/build-image/>), Pages builds on Ubuntu
  22.04 in a gVisor container (<https://developers.cloudflare.com/pages/configuration/build-image/>).
  It has no macOS or Windows machine. The AU, the macOS app and the universal macOS binaries need
  Xcode and `codesign` on macOS, and the Windows binaries are built with MSVC on Windows.
* GitHub Actions has macOS, Windows and Linux runners; release.yml already uses all three.

Cloudflare's part is hosting:

| Step | Where | What |
|---|---|---|
| 1. Tag `vX.Y.Z` pushed | GitHub | starts `release.yml` |
| 2. build, package | GitHub Actions (Linux, Windows, macOS) | CLAP, VST3, AU, standalone; zips and `SHA256SUMS.txt` |
| 3. publish | GitHub Actions | GitHub release with the zips |
| 4. site (stable tags only) | GitHub Actions, `site.yml` | `site/build.sh <tag>` copies the zips into `site/public/downloads/<tag>/` and writes `release.json`; `wrangler deploy` uploads `site/public` to the Worker |
| 5. serve | Cloudflare | page and zips as static assets |

Pre-release tags (with a `-`, for example `v0.2.0-rc.1`) get a GitHub release but do not change the
page. To show one on the page, run the Site workflow by hand with that tag.

## Files

| Path | Purpose |
|---|---|
| `site/public/index.html`, `style.css`, `app.js` | the page (dark only); `app.js` lists the downloads from `/downloads/release.json` (visitor's OS first), plays the groove with a lit step grid, and plays each voice (buttons or keys 1 to 7) |
| `site/public/audio/*.wav`, `samples.json` | one note of each voice and a 10 s groove, rendered by the engine from the init kit with no edits or processing (16 bit, 44.1 kHz, main output); `samples.json` holds waveform outlines and the groove's step pattern. Regenerate with `cargo run --release -p vdrum-engine --example render_samples -- site/public/audio` |
| `site/public/img/*.png` | crops of `docs/screenshot.png`, scaled 2x with nearest-neighbour; regenerate if the screenshot changes |
| `site/public/404.html`, `_headers`, `favicon.svg` | not-found page, response headers (`release.json` is not cached), icon |
| `site/build.sh [tag]` | copies `docs/screenshot.png`, downloads the release's zips through the GitHub REST API, checks them against `SHA256SUMS.txt` and the 25 MiB limit, writes `release.json`. Without a tag: the latest stable release; if there is none, the page says no release is published yet |
| `site/wrangler.jsonc` | Worker `vdrum-site`: assets only (no script), custom domain `vdrum.sazl.ca` |
| `.github/workflows/site.yml` | build (always) and deploy (see below) |

`site/public/downloads/` and `site/public/screenshot.png` are generated and ignored by git.

## When the Site workflow deploys

| Trigger | Release on the page | Deploys |
|---|---|---|
| `release.yml` after a stable tag | that tag | yes |
| Actions, Site, Run workflow | the tag entered, or the latest stable release | if "deploy" is ticked |
| push to `main` changing `site/`, `docs/screenshot.png` or `site.yml` | latest stable release | yes |
| push to another branch changing those files | latest stable release | no (build and `wrangler deploy --dry-run` only) |

## Limits and cost (Cloudflare docs, checked 2026-12-06)

* Static asset requests are free and unlimited on the Free and Paid plans; storing assets costs
  nothing (<https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/>).
* A single static asset may be at most 25 MiB; a Worker version may hold 20,000 files on the Free
  plan (<https://developers.cloudflare.com/workers/platform/limits/#static-assets>). The largest
  file of v0.0.0-test.1 is the all-platforms VST3 zip at 11.2 MiB. `build.sh` fails if a file is
  larger than 25 MiB. The fallback then is an R2 bucket with public access for the zips (R2 bills
  storage above its free tier), with the page linking to it.
* Only the files of one release are deployed. Older versions stay on the GitHub releases page.

## One-time setup (account owner)

1. **API token.** Cloudflare dashboard, My Profile, API Tokens, Create Token, template
   *Edit Cloudflare Workers*. Account resources: the account that holds `sazl.ca`. Zone resources:
   Specific zone, `sazl.ca` (needed for the custom domain). Create, and copy the token.
2. **Account ID.** Workers & Pages overview, right-hand column, *Account ID*.
3. **Repository secrets.** github.com/sazl/vdrum, Settings, Secrets and variables, Actions,
   New repository secret: `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID`.
4. **First deploy.** Actions, Site, Run workflow on `main`. The first `wrangler deploy` creates the
   Worker `vdrum-site` and the custom domain; Cloudflare adds the DNS record and certificate for
   `vdrum.sazl.ca`. A custom domain cannot be created on a hostname that already has a CNAME record
   (`vdrum.sazl.ca` had no DNS record on 2026-12-06).

Without the secrets the deploy job fails with a message naming them; the build job still runs.

## Alternative not used: Cloudflare Workers Builds

Workers Builds (Cloudflare's Git integration) could deploy the page on each push by running
`site/build.sh` in its Linux container, which would fetch the zips from the GitHub release. It
cannot build the plugin, it triggers on Git pushes rather than on GitHub releases, and it needs a
GitHub token in Cloudflare for the API calls. Deploying from GitHub Actions keeps the trigger on the
release and the credentials in one place.
