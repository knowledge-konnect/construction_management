---
name: development-efficiency
description: Keep Builder Docs coding tasks lean. Reuse CLAUDE.md and the existing docs, read only the files a change touches, run targeted tests while working and the full check at milestones, and never trade away security, authorization, database or business-rule checks to save effort. Use for implementing features, fixing bugs or refactoring in this repo.
---

# Development efficiency

Goal: finish the task correctly with the least context and usage. Accuracy and the project's safety rules always win over brevity.

## 1. Start from what is already known
- `CLAUDE.md` is already in context. Don't re-summarize it or re-explore what it covers (stack, structure, auth model, commands).
- Open a root doc only when the task needs it, and read only the relevant section:
  - Database or RPC change: `DATABASE_SCHEMA.md`
  - Finance, project, quotation or inventory behavior: `BUSINESS_RULES.md`
  - Cross-layer, auth or env change: `ARCHITECTURE.md`
  - Conventions: `DEVELOPMENT_GUIDELINES.md`
- Known mismatches are in `docs/technical-debt.md`. Check it before reporting a doc/code difference as new.
- Once you've read or understood a file in this session, don't re-read it. Re-read only after it changed or you need an exact line.

## 2. Scope the exploration
- Trace one path: route → domain module → DB function or migration → service → page or component. Stop when the change is understood.
- Use Grep or Glob for the symbol first. Then read the matching range with offset and limit instead of whole large files (`invoices.ts`, `reports.ts`, `ProjectsPage.tsx`, `routes/projects.ts`).
- Read one representative sibling to learn the pattern. Don't survey every sibling.
- Don't scan unrelated modules. Check what depends on the code you're changing: callers, shared types, and tests that cover it. Include the other layer when an API shape or payload alias changes.
- Run independent reads and searches in parallel in one step.

## 3. Plan briefly
- For a small change, state the plan in a few lines: files to touch, the rule or check involved, how it will be tested. Skip long plans.
- For a larger or ambiguous change, list steps and decisions only. Ask the user only when the choice is theirs and can't be resolved from the code.
- Prefer the smallest change that fits the existing pattern. Don't refactor adjacent code or add dependencies.

## 4. Tools and agents
- Do the work directly with Read, Grep, Glob and Edit. Don't spawn subagents for lookups you can do yourself, or for a piece of this task. Use one only if the user asks or the search is truly broad and open-ended.
- Don't call MCP, browser or connector tools unless the task needs them (for example, verifying UI behavior the user asked about). Never use the Supabase MCP against live data for routine work.
- Don't start sessions or tasks for work that fits in this turn.

## 5. Verify in proportion
- While iterating, run only the targeted check for what you touched:
  - one test file: `npx tsx --import ./tests/setup-env.ts --test tests/<file>.test.ts`
  - one `server/tests/*.check.ts`: `npx tsx server/tests/<file>.check.ts`
  - the matching typecheck: `npm run typecheck`, `typecheck:server` or `typecheck:tests`
- At milestones (a logical unit done, before reporting complete, before any commit) run `npm run check`, plus `npm run build` if frontend code changed. Lint is known-noisy: look only for new errors in files you touched.
- SQL tests and `.check.ts` scripts are not in `npm test` or CI. Run the relevant ones yourself when you change the code they cover.
- If a check fails, read the actual error, fix the cause and rerun that check. Don't repeat the same run hoping for a different result.
- Never run `0000_DESTRUCTIVE_*` or any `*rollback*` SQL, and never run migrations against live data without explicit user approval.
- State what you ran and what you did not run.

## 6. Never compromise (cost is not a reason to skip these)
- The constraints in `CLAUDE.md` (authorization, tenant scoping, business rules, migrations, secrets, validation) apply in full to every change, however small.
- For schema changes use `add-migration`; for routes use `add-api-endpoint`; for money, receipts, expenses, reports or the dashboard use `financial-change-review`.
- Add or update tests, and update the matching doc, as `CLAUDE.md` requires.

## 7. Report concisely
- Lead with the outcome: what changed and where, with `file:line` links.
- Then list what was verified, what was not, and any risk or open decision. Skip narration of exploration steps and don't paste code the user can read in the diff.
- Flag only real findings. Don't pad with generic advice.
