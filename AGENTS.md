# EasyPost for Wix

These instructions apply throughout this repository. Preserve the owner's existing work, including unstaged edits, deletions and lockfile changes.

## Before editing

1. Understand the request. If the task is analysis only, make no edits. Ask about unresolved business decisions before implementing them.
2. Run `git --no-optional-locks status --short --branch`. Inventory the project and inspect relevant source, configuration, callers, tests and existing edits. Exclude environment files, secret material, logs, certificates and generated directories from content searches.
3. Identify affected files and explain major changes and potential breaking behavior before editing. Keep changes focused. Avoid unnecessary dependencies, rewrites, formatting churn and unrelated fixes.

## Safety boundaries

- Never open, source, create, edit, move or delete .env or .env.* files, including templates. Never display secret values. Refer only to variable names found in source. Leave production configuration and credentials untouched. Avoid commands that implicitly load environment files under these rules.
- Never commit, push, change remotes or rewrite history. Obtain permission before creating or switching branches. Never discard, reset, stash or overwrite user work.
- Never drop, truncate or reset tables, delete production data or run destructive database commands. Ask for explicit permission before changing database structures, applying migrations or running storage imports. Review schema and SQL statically first.
- Avoid live label purchases, billing changes, fulfillment updates and webhook delivery during verification. Use mocks and synthetic merchant data.

## Code map and conventions

- Next.js App Router and strict TypeScript. Follow .nvmrc, package.json and the existing npm lockfile. Check compatibility before changing dependencies. Installation generates Prisma Client and patches Next.js through scripts/patch-nextjs.js.
- Trace dashboard/parts under src/app through client-hooks (React Query), actions, repositories and utils. Use Wix Design System components and existing types. Keep Prisma, credentials and EasyPost operations server-side.
- Check src/middleware.ts, src/app/api and next.config.js rewrites for external contracts. Preserve Wix payloads, merchant isolation, quota accounting and retry behavior. Use the easypost-review skill for cross-service changes.
- PostgreSQL models live in prisma/schema.prisma. Read relationships and constraints alongside migration SQL. Treat docs/plan as design history and verify behavior in current code.
- Follow .prettierrc and existing imports. Use two spaces, single quotes, semicolons, LF and 120 columns. Use PascalCase components and existing file naming patterns.

## Verification and handoff

- Prefer targeted checks. From PowerShell run `node .\node_modules\typescript\bin\tsc --noEmit --incremental false` when dependencies exist. For selected files use the local ESLint CLI without --fix or --cache. Do not install missing tools automatically.
- npm run lint auto-fixes files. npm run all invokes it. npm test loads .env and some tests perform Prisma cleanup. Do not run these as routine checks. Inspect individual tests and imports before running isolated, environment-independent tests. Playwright can start a server and write reports. Never update snapshots incidentally.
- Check scoped diffs and Git status again. Report changed and created files, tests run, failures, skipped checks, remaining risks and practical verification steps. Distinguish static findings from verified runtime behavior.
