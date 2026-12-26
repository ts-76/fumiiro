# Fumiiro development

Use Node 24 and the pnpm version pinned in package.json. See CONTRIBUTING.md or CONTRIBUTING.ja.md for the repository map.

- Keep the CLI, Worker, Studio and build helpers in strict TypeScript under packages/fumiiro. Use type-only imports for erased types. Keep CLI-only Node dependencies out of the Worker.
- Maintain the official skills in skills/. Edit their Markdown sources and the allowlist in scripts/skill-source.ts inside the package. Never edit generated bundles.
- Keep credentials, Access sessions, local storage, drafts and training data out of source control. Test with synthetic documents. Keep Cloudflare Access checks on all routes and scope data by project.
- Use pnpm check for type checking, tests and build. Run pnpm --filter fumiiro test:studio for UI and MCP changes and pnpm --filter fumiiro package:cli to verify packaging.
- Keep the Japanese and English documentation in sync. Preserve existing migration files and add new migrations in order.
- Only publish or deploy on explicit request. Follow packages/fumiiro/RELEASE.md.
