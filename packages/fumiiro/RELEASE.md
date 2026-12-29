# Releasing the standalone CLI

1. Update the version in `src/shared/release.ts`. Build from a clean, reviewed revision with Node 24 and the repository pnpm version. Run `pnpm install --frozen-lockfile`, `pnpm --filter fumiiro test`, `pnpm --filter fumiiro typecheck` and `pnpm --filter fumiiro package:cli`. The packaging check uses a temporary home, an offline npm install, a simulated Cloudflare control plane, local D1 and `cf deploy --prebuilt --dry-run` on macOS or Linux.
2. Inspect the four files in the npm tarball and the allowlisted Worker files. Use the same build for both. The CLI embeds the SHA-256 of the compressed asset. Do not include any user configuration, storage snapshots or production credentials.
3. When publication is approved, attach dist/fumiiro-worker-VERSION.json.gz and its .sha256 to GitHub release vVERSION in ts-76/fumiiro. Never replace an asset used by a published CLI.
4. Verify the downloaded asset using the packaged CLI with `deploy --dry-run --bundle FILE`. Publish only the verified dist/fumiiro-VERSION.tgz with npm. Do not publish this private workspace package.

## Checking an npm publication

After publishing, the read-only `verify-published` job waits up to ten minutes for
`latest`, the archive and provenance metadata. It compares the downloaded bytes
with the approved SHA-512 and checks the source commit and workflow run.
If only this check fails, inspect the registry and **re-run failed jobs**.
Do not re-run the publish job or change the existing tag.
