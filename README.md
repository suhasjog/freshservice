# FreshOps Analytics

Operational analytics dashboard for Freshservice ticketing data—built for the Contra Costa County Fire Protection District (CCCFPD) Service Desk.

It combines live Freshservice API syncing (with server-side caching and CSV/JSON import fallback), multi-department access control and saved preferences, weekly/monthly/quarterly reporting views, agent workload analysis, resolution forecasting, ticket hygiene checks, and an interactive ticket explorer.

## Key Features

- **Workspace Views**
  - **Simple & Executive Dashboards**: High-level KPI summaries, period-over-period trends, pinned metrics, and shareable chart snapshots.
  - **My Queue**: Personal tickets and unassigned queue scoped to your authorized department selection.
  - **Overview**: Time-sliced trends across weekly, monthly, and quarterly cadences with configurable anomaly and critical-volume alerts.
  - **Agent Workload**: Distribution of open and resolved tickets across technicians.
  - **Resolution Forecast**: Historical cycle-time patterns and capacity forecasting.
  - **Ticket Hygiene**: Missing field, aging, and resolution-note quality audits.
  - **Ticket Explorer & Custom Chart Builder**: Multi-column filtering, drill-downs from any chart, ticket inspection drawer, and custom charts.
- **Live Freshservice Sync & Caching**
  - Connects to Freshservice strictly from the server (`server.ts`) using a dedicated integration user API key.
  - Caches metadata and ticket slices per department on the server to minimize API calls.
  - Supports uploading Freshservice CSV/JSON exports when live credentials are not configured.
- **Role-Based Access & Multi-Department Preferences**
  - Secured with Firebase Authentication and Firestore security rules (`firestore.rules`).
  - Supports individual user allowlists and Google Group department mappings managed by admins in Settings.
  - Users with access to multiple departments can select and save one or more departments; the selection persists across sessions and applies across every page in the app.
- **Light/Dark Theme & Seasonal Headers**
  - Full light and dark mode support.
  - Both top panels rotate automatically each day based on local calendar date with office-appropriate seasonal, holiday, New Year, and firefighter-themed vector scenes (refreshing at midnight and respecting `prefers-reduced-motion`).
- **Quick Break**
  - In-app **Remix** button opens a random xkcd comic fetched through a validated server proxy (`/api/xkcd/random`).

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, Motion
- **Backend**: Node.js, Express (`server.ts` serving both API routes and built/dev Vite app)
- **Auth & Persistence**: Firebase Authentication, Cloud Firestore (rules verified with `@firebase/eslint-plugin-security-rules`)
- **AI Insights (Optional)**: Server-side `@google/genai` integration when `GEMINI_API_KEY` is configured

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in the values (never commit `.env`—it is ignored by `.gitignore`):

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `FRESHSERVICE_DOMAIN` | For live sync | Freshservice subdomain or host (for example, `yourcompany.freshservice.com`). |
| `FRESHSERVICE_INTEGRATION_USER_API_KEY` | For live sync | API key for the dedicated Freshservice integration user account (server-only). |
| `GEMINI_API_KEY` | Optional | Server-side key enabling AI insights panels. |
| `APP_URL` | Recommended | Public URL where the app is hosted. |

> All sensitive keys and the Freshservice domain are read strictly on the server via `process.env` and are never embedded in client code.

### 3. Run locally

```bash
npm run dev
```

The dev server starts Express with Vite middleware on port `3000`.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local full-stack development server (`tsx server.ts`). |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`). |
| `npm run build` | Build the production frontend bundle into `dist/`. |
| `npm run start` | Start the production server (`node server.ts`). |
| `npm run preview` | Preview the built static frontend bundle via Vite. |
| `npm run clean` | Remove build artifacts (`dist` and `server.js`). |

## GitHub Actions & Secrets

The repository includes `.github/workflows/ci.yml`, which type-checks and builds the app on pushes and pull requests to `main` using read-only repository permissions.

Add the following secrets in **GitHub → Settings → Secrets and variables → Actions**:

- `FRESHSERVICE_DOMAIN`
- `FRESHSERVICE_INTEGRATION_USER_API_KEY`
- `GEMINI_API_KEY`
- `APP_URL`

## Project Structure

```text
├── .github/workflows/ci.yml   # CI type-check & build workflow using GitHub Secrets
├── server.ts                  # Express backend, Freshservice sync/caching, xkcd & AI proxies
├── firestore.rules            # Firestore security rules for users, groups & preferences
├── firestore.rules.test.ts    # Security rule unit tests
├── firebase-blueprint.json    # Firestore schema blueprint
├── .env.example               # Environment variable template (no real secrets)
└── src/
    ├── App.tsx                # Main layout, navigation drawer, state & modal orchestration
    ├── index.css              # Design tokens, light/dark themes & seasonal animation styles
    ├── components/
    │   ├── ui/                # Shared controls, multi-select, daily seasonal banner scenes
    │   └── views/             # Dashboard views, Explorer, Settings, Queue & modals
    ├── services/              # Firebase client & user preference persistence helpers
    └── utils/                 # Access control, Freshservice URL helpers, seasonal theme picker
```

## Security Notes

- Keep all API keys and integration credentials exclusively in environment variables or GitHub/hosting secrets—never commit them to the repository or prefix them with `VITE_`.
- Rotate any API key immediately if it is ever shared outside your secrets manager.
- Firestore rules enforce verified-email authentication, primary-owner protection, strict schema validation, and department-scoped access control.
- Outbound server requests validate hostnames (for example, `*.freshservice.com` for ticket syncing and `imgs.xkcd.com` for comic images).
