# Builder Docs — Architecture

Read [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) first. This document explains implementation structure and runtime behavior.

## 1. System overview

Builder Docs is a browser SPA and a separate Fastify REST API backed by Supabase/PostgreSQL.

```mermaid
flowchart TD
  U[Browser user] --> SPA[React 18 SPA]
  SPA --> RC[AuthContext]
  SPA --> CC[CompanyContext]
  SPA --> Services[Frontend API services]
  Services -->|Bearer JWT| API[Fastify API]
  API --> Authz[Auth and company authorization]
  API --> Domain[Domain modules and route handlers]
  Domain --> Supabase[Supabase service-role client]
  Supabase --> PG[(PostgreSQL public schema)]
  API --> RL[Razorpay]
  RL -->|signed webhook| API
```

## 2. Frontend architecture

### Routing

`src/App.tsx` defines browser routes and wraps private routes with:

- `ProtectedRoute`: authentication and forced-password-change checks.
- `RequireCompany`: company existence and external-role redirection.
- `Layout`: navigation, breadcrumbs, account controls, and mobile/desktop sidebar.

Most pages are lazy-loaded. Public routes include landing, login, reset password, and company setup/change password. Internal pages require a company except profile and password change. Client and investor roles are redirected to external dashboards.

### State and contexts

- `src/context/AuthContext.tsx`: current user, login/register/logout, password operations, refresh state.
- `src/context/CompanyContext.tsx`: active company and company settings.
- `src/context/ToastContext.tsx`: UI notifications.
- Page-local state is used extensively; large pages and project detail panels manage their own loading and CRUD state.

### Components

- Shared layout: `src/components/Layout.tsx`, `Sidebar.tsx`, `ProtectedRoute.tsx`, `RequireCompany.tsx`.
- Reusable UI: `src/components/ui/`.
- Project detail: `src/components/projects/` and project tab/panel modules.
- Quotation UI: `src/components/quotation/`.
- Pages: `src/pages/`.

No Redux or global data-cache library is used. API calls are made through service functions.

### API communication

- `src/services/apiClient.ts` provides `apiGet`, `apiPost`, `apiPut`, `apiDelete`, bearer-token injection, one retry after refresh, and sanitized API errors.
- `src/services/auth.service.ts` is intentionally self-contained to avoid circular refresh dependencies.
- `src/services/serviceResult.ts` and parallel `*Result` methods preserve null/boolean legacy wrappers while exposing status/error/data.
- POST requests receive an `Idempotency-Key`. Identical in-flight POSTs are de-duplicated in the browser.

## 3. Backend architecture

### Entry and middleware

`server/src/index.ts`:

- Uses Fastify with a 10 MB body limit.
- Enables CORS, Helmet, and a global 300 requests/minute rate limit.
- Registers route modules.
- Captures raw JSON buffers for Razorpay webhook signature verification.
- Adds a pre-serialization hook that sanitizes technical error text.
- Starts HTTP on `PORT` or 4000.

### Route organization

- Domain routes: `server/src/routes/`.
- Project sub-resources: `server/src/routes/projectResources/`.
- Domain helper modules: `server/src/projects.ts`, `receipts.ts`, `invoices.ts`, `flatBilling.ts`, `subscription.ts`, and others.
- Route modules convert HTTP payloads into domain calls and map outcomes to HTTP status codes.

### Backend layers

1. Route/transport validation.
2. Authentication and company/project authorization.
3. Domain validation and Supabase queries.
4. PostgreSQL constraints/RPC functions.
5. Response/error mapping.

For project and document resources, route modules commonly use `authorizeOwnedResource()` to load the owning company by resource ID before applying role checks.

## 4. Authentication

- Passwords are hashed with bcrypt in `server/src/auth.ts`; default salt rounds are 12.
- Access tokens are short-lived JWTs signed with `JWT_SECRET`; default expiry is 15 minutes.
- Refresh tokens are random values stored only as hashes in `refresh_tokens`.
- Password-reset tokens are random values stored as hashes in `password_resets`.
- The browser stores access and refresh tokens in localStorage.
- `/api/me` and `/api/change-password` operate on the authenticated JWT user.
- Refresh-token rotation is implemented. Reuse is detected and the route can revoke all sessions for the user.

Authentication is application-specific: the backend does not rely on Supabase Auth sessions for normal API calls.

## 5. Authorization

`server/src/authz.ts` defines:

- System/auth roles: `user`, `owner`, `admin`, `staff`, `client`, `investor`.
- Company roles: `owner`, `admin`, `staff`.
- Role groups: read, management, and quotation-capable roles.

Company authorization:

1. Verify JWT bearer token.
2. Resolve active company membership.
3. Confirm a requested company matches the primary membership.
4. Optionally enforce a role allow-list.

Owned-resource authorization loads the resource's company ID and performs the same membership/role validation.

External portal access is resolved through `project_investors` and `project_client_access` by user ID or email. It is project-scoped. Investor flags control financial and client-receipt visibility; clients require accepted invitation status.

## 6. Error handling

- Route handlers generally return 400/401/403/404/409/422/429/500/503 JSON responses as appropriate.
- `server/src/routeHelpers.ts` identifies technical database patterns and replaces them with safe status-based fallback messages.
- `server/src/index.ts` performs final pre-serialization sanitization.
- Frontend `src/services/errorMessages.ts` maps status and backend codes to user-facing text.
- Domain payload validation exists in `server/src/validation.ts` and domain modules.
- Fastify's logger emits server logs. Route handlers add operation/performance logs and warning/error context.

## 7. Database access

The backend uses `supabaseAdmin`, created with `SUPABASE_SERVICE_ROLE_KEY`, and therefore bypasses normal Supabase RLS expectations for application queries.

This means:

- Backend route authorization is mandatory.
- Every tenant query must use `company_id`, and project/resource ownership must be verified.
- Never expose the service-role key to frontend code.
- Direct database access from the browser is not the intended architecture.

PostgreSQL constraints and triggers provide defense in depth for scope, sequence, unit locking, and data integrity.

## 8. External integrations

### Razorpay

- Checkout and verification routes are in `server/src/routes/subscription.ts`.
- Checkout is disabled unless `SUBSCRIPTIONS_ENABLED=true`.
- Requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` as applicable.
- Webhook signature verification uses the exact raw JSON body.
- Payment data is stored in `subscription_payments` and `company_subscriptions`.

### PDF generation

Quotation and booking receipt pages use browser-side `jspdf`/`jspdf-autotable`. PDF data is based on saved or unsaved editor state depending on page implementation.

No other external SaaS integration is verified in the repository.

## 9. Environment configuration

### Frontend

- `VITE_API_URL`: backend base URL. Blank/omitted uses same-origin API paths.

### Backend

- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: required.
- `JWT_SECRET`: required.
- `JWT_EXPIRY`: access-token lifetime; default `15m`.
- `BCRYPT_SALT_ROUNDS`: default 12.
- `ALLOWED_ORIGINS`: comma-separated CORS origins; development localhost defaults exist.
- `PORT`: default 4000.
- `ALLOW_DEV_PASSWORD_RESET_TOKEN`: only for explicit dev reset-token testing.
- `SUBSCRIPTIONS_ENABLED`: enables paid checkout; default behavior is disabled.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- `NODE_ENV` affects dotenv loading and production error behavior.

Examples: `.env.example` and `server/.env.example`.

## 10. Deployment

- Frontend build: `npm run build` → Vite output.
- Frontend dev: `npm run dev` (default Vite port depends on local Vite settings).
- Backend dev: `npm run backend:dev`.
- Backend build: `npm run backend` scripts call TypeScript/build in `server`.
- Backend start: compiled `server/dist/index.js`.
- Vercel SPA fallback: `vercel.json` rewrites all routes except filesystem assets to `index.html`.
- SQL migrations are applied outside the package scripts. There is no migration runner in `package.json`.

The frontend and backend need matching CORS/API URL configuration. In hosted deployments, `VITE_API_URL` should point to the Fastify host or be omitted if served same-origin behind routing.

## 11. Important architectural decisions

- One company as the primary tenant boundary.
- Backend service-role database access with explicit application authorization.
- JWT + refresh-token auth implemented in application tables rather than Supabase Auth sessions.
- Parallel project modules and route-level role checks instead of a monolithic controller.
- Database RPCs for concurrency-sensitive operations (quotation save, booking unit confirmation/cancellation, receipt allocation).
- Quotation quota is counted by a database trigger in the `save_quotation` transaction on the first non-draft save; draft autosaves remain free and concurrent issue attempts cannot exceed the monthly cap.
- Optimistic quotation versioning plus a keyed transaction lock/advisory lock for first-save races.
- Idempotency support for duplicate payment/money-moving requests.
- Preserve existing `null`/`false` service wrappers for backward compatibility while introducing `*Result` methods.
- Avoid ERP-scale abstractions; keep workflows project-oriented and practical.
