# GitHub Actions and Cloudflare deployment

Pull requests validate both Cloudflare build formats. On a push to `main`, setting `CLOUDFLARE_PAGES_PROJECT` selects Pages. Setting `DEPLOY_TO_WORKER=true` with no Pages project selects the existing Worker **anacode**. To deploy manually, run **CI and Deploy** on `main`, enable **deploy**, and select **pages** or **worker**. GitHub Pages publishes the static project showcase through its own workflow.

## Cloudflare Pages

1. Create a [Direct Upload Pages project](https://developers.cloudflare.com/pages/get-started/direct-upload/) with production branch `main`, in the Cloudflare account that owns the D1 database. Set the GitHub Actions variable `CLOUDFLARE_PAGES_PROJECT` to that project name.
2. Configure the account, token and D1 settings below. The token needs permission to deploy Cloudflare Pages projects in that account.
3. In the Pages project's Production settings, add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `RATE_LIMIT_HMAC_SECRET` as encrypted secrets. The workflow checks those names before uploading. Values configured on a Worker are scoped to that Worker.
4. Configure the Pages address in Supabase's [email redirect settings](supabase.md#email-configuration), then deploy. The build serves the circuit editor and HDL runtime with same-origin assets alongside the server routes. Check `/lab`, `/hdl`, `/login`, and the account and saved-progress flows.

For a custom hostname, add it in Pages before setting the corresponding DNS record. Add the final hostname in Supabase too so signup and reset links return visitors to the right origin. [Cloudflare custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

To prepare a local Pages bundle, run `npm run build` followed by `node scripts/prepare-pages.mjs`. The Pages files and Wrangler configuration are generated in `out/pages`.

Build from the intended release commit in a clean checkout. For a manual PowerShell deployment, run the following from the repository root after preparing the bundle. Wrangler reads the release commit from that checkout.

```powershell
if (git status --porcelain) { throw 'Commit or set aside local edits, then rebuild the Pages bundle.' }
$release = git rev-parse --verify HEAD
if ($LASTEXITCODE) { throw 'The release commit is unavailable in this checkout.' }
$pages = Get-Content -Raw -LiteralPath out/pages/wrangler.json | ConvertFrom-Json
Push-Location -LiteralPath out/pages
try {
    node ../../node_modules/wrangler/bin/wrangler.js pages deploy --project-name $pages.name --branch main --no-bundle --commit-hash $release
    if ($LASTEXITCODE) { throw 'Cloudflare Pages deployment failed.' }
} finally {
    Pop-Location
}
```

## Required production configuration

In the **application repository**, open Settings → Secrets and variables → Actions. Configure:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `CLOUDFLARE_API_TOKEN` | Cloudflare token allowed to deploy the selected Pages project or Worker. |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | The 32-character Cloudflare account ID. |
| Variable | `D1_DATABASE_ID` | The real existing D1 database UUID. Local placeholder IDs are rejected. |
| Variable | `D1_DATABASE_NAME` | That database's name. |

Secrets belonging to a different GitHub repository or to an unselected GitHub environment are not automatically available to this workflow. The `github-pages` environment belongs to the showcase workflow. Do not move application credentials into it to work around an application deployment failure. The application deploy job currently uses repository secrets and variables; an intentionally selected application environment can be added when its exact name and access policy are known.

If another developer configured the application, first identify the Cloudflare account that owns the existing `anacode` Worker and D1 database. Have the account owner grant suitable access or provide a scoped deployment token through GitHub's secret settings. Confirm that `CLOUDFLARE_ACCOUNT_ID` and the D1 variables belong to that same account. Secrets already stored on that Worker can stay there: neither the workflow nor the account owner needs to recover and print their values. Access to a different developer's Cloudflare account does not transfer automatically with GitHub repository access.

Both targets require these three runtime secrets:

| Name | Required value |
| --- | --- |
| `SUPABASE_URL` | The production Supabase project's HTTPS origin. |
| `SUPABASE_PUBLISHABLE_KEY` | A Supabase publishable key, or a legacy public `anon` JWT. Never a secret/service-role key. |
| `RATE_LIMIT_HMAC_SECRET` | At least 32 bytes of strong random data for the grading rate limiter. |

For Worker deployments, existing secrets in the Worker dashboard are preserved. Alternatively, store values as same-named GitHub repository secrets. Actions supplies those values to Wrangler's `--secrets-file` for atomic deployment. The temporary file is created outside the checkout and removed after the attempt.

The generated Worker configuration declares `secrets.required`. Wrangler refuses a deployment when a required secret is absent from both the existing Worker and the supplied file. The workflow also checks Cloudflare credentials, D1 bindings, Worker name, and simulator asset routing before upload.

If an existing Worker uses only `SUPABASE_ANON_KEY`, copy the same public `anon` value into a Worker secret named `SUPABASE_PUBLISHABLE_KEY`, or replace it with a publishable key. The application still accepts the legacy alias locally, but the production deployment contract requires the canonical name so the guard can verify it. No Supabase database password or service-role credential is needed.

## Initialize and update D1

Create/select the database in the same Cloudflare account and set its ID and name as the repository variables above. Before the first public launch, apply the checked-in SQL migrations in `drizzle/` in order. They create the account and progress tables, grading results, shared rate limits, the contribution queue, and per-problem personal bests. On an existing database, compare its schema against its migration history before applying pending migrations.

To apply pending migrations with the generated Pages configuration, use the database name configured for production.

```sh
npx wrangler d1 migrations list YOUR_D1_DATABASE --remote --config out/pages/wrangler.json
npx wrangler d1 migrations apply YOUR_D1_DATABASE --remote --config out/pages/wrangler.json
```

The deployment workflow does **not** run remote database migrations or reset databases. Its generated binding points to the selected existing database. Apply the rankings migration before publishing the release that writes accepted results and rank measurements in the same batch. Complete Supabase email, redirect URL and SMTP setup using [the account guide](supabase.md), then verify signup, email confirmation, sign-in, recovery, sign-out and persisted grading on the real site.

Public solution rankings use the best server-verified result per signed-in designer, problem, and metric. Each board compares values from the same grader and ranking version. It displays pseudonyms, placements, and distributions. The submitted circuit and account identity stay in the private profile data.

Signed-in analog submissions are recorded in private history, including numerical answers and results from browser simulation. The history identifies browser simulation attempts and excludes them from verified solves and rankings. Sharing to the contribution queue is a separate action.

### Review submitted questions and solutions

AnaCode stores contributions in D1 as pending review. Use the Cloudflare account that owns the database. From the repository root, substitute the production database name and a receipt ID in the commands below.

```sh
node scripts/review-contributions.mjs YOUR_D1_DATABASE --remote --config out/pages/wrangler.json
node scripts/review-contributions.mjs YOUR_D1_DATABASE RECEIPT_ID --remote --config out/pages/wrangler.json
```

The first command lists the 25 newest pending submissions. Use `--offset 25` for the next page or `--limit` to change the page size. The second command reads the full submission, including any source text. Use the challenge authoring guide for content selected for publication. [Cloudflare D1 command reference](https://developers.cloudflare.com/workers/wrangler/commands/d1/#d1-execute) · [Challenge authoring](challenge-audit.md)

## Reproduce CI locally

Install the locked dependencies and Chromium, then run `npm run test:e2e`. Playwright starts `scripts/start-e2e-server.mjs`, which creates a unique local D1 database under `.wrangler/e2e/`, applies the real migrations with `--local --persist-to`, and creates a throwaway HMAC key beside the isolated test configuration. Cloudflare Vite uses that same persistence directory with remote bindings disabled. Developer credential files and production databases are untouched. The ordinary production rate limiter stays enabled during grading tests.

Set `ANACODE_E2E_PORT` to use another local port. A managed test run refuses to reuse an unrelated server. Set `ANACODE_E2E_EXTERNAL_SERVER=1` only when deliberately testing an already configured preview; that preview must provide its own local D1 schema and rate-limit key.

Validation includes the complete dependency graph, a blocking `npm audit --audit-level=high`, lint, types, real simulator/provenance tests, rendered output, browser flows, and the production bundle. Simulator provenance is intentionally pinned; upgrading the engine also requires reviewing and updating its artifact evidence.

Deployment additionally runs `node scripts/audit-simulator-provenance.mjs --release`. This gate fails for an artifact whose redistribution requirements have not been cleared, even if its runtime hash and numerical tests pass. A releasable build must include the reviewed corresponding sources, models, notices and matching runtime evidence. The gate addresses the recorded simulator licensing/source gaps and must not be disabled to obtain a green deployment.

Official references: [Cloudflare secrets and atomic secret files](https://developers.cloudflare.com/workers/configuration/secrets/), [Wrangler configuration and required secrets](https://developers.cloudflare.com/workers/wrangler/configuration/), [shared local persistence](https://developers.cloudflare.com/workers/local-development/local-data/), and [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).
