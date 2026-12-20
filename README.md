<div align="center">

<img src="https://raw.githubusercontent.com/devabunayem/mediconnect-client/main/public/images/mediconnect-mark.svg" alt="MediConnect Logo" width="68" height="68" />

<br />

<a href="https://github.com/devabunayem/mediconnect-server">
  <img src="https://readme-typing-svg.demolab.com?font=Geist&weight=800&size=32&pause=1400&color=1256D8&center=true&vCenter=true&width=760&height=52&lines=MEDICONNECT+API+%26+BACKEND+ENGINE;EXPRESS+5+%2B+MONGODB+%2B+STRIPE+%2B+AI" alt="MediConnect API & Backend Engine" />
</a>

**REST API powering JWT & Google OAuth authentication, collision-free booking,<br />Asia/Dhaka past-slot enforcement, Stripe Checkout, and live Groq RAG AI chat.**

<br />

<p>
  <a href="https://mediconnect-client-five.vercel.app">
    <img src="https://img.shields.io/badge/LIVE_SITE-MEDICONNECT--CLIENT-1256D8?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Site" />
  </a>
  <a href="https://mediconnect-server-kappa.vercel.app/api/v1/health">
    <img src="https://img.shields.io/badge/LIVE_API-MEDICONNECT--SERVER-0D0D0D?style=for-the-badge&logo=express&logoColor=white" alt="Live API" />
  </a>
</p>
<p>
  <a href="https://github.com/devabunayem/mediconnect-server">
    <img src="https://img.shields.io/badge/SERVER_REPO-GITHUB-0D0D0D?style=for-the-badge&logo=github&logoColor=white" alt="Server Repo" />
  </a>
  <a href="https://github.com/devabunayem/mediconnect-client">
    <img src="https://img.shields.io/badge/CLIENT_REPO-GITHUB-0B2F7A?style=for-the-badge&logo=github&logoColor=white" alt="Client Repo" />
  </a>
</p>

<br />

<p>
  <img src="https://skillicons.dev/icons?i=nodejs,express,ts,mongodb,vercel&theme=dark" alt="Backend Stack Icons" />
</p>

<p>
  <img src="https://img.shields.io/badge/Auth-JWT_%26_Google_OAuth-4285F4?style=flat-square&logo=google&logoColor=white" alt="Auth" />
  <img src="https://img.shields.io/badge/Stripe-Checkout_SDK-635BFF?style=flat-square&logo=stripe&logoColor=white" alt="Stripe" />
  <img src="https://img.shields.io/badge/Groq-RAG_AI_Engine-F55036?style=flat-square" alt="Groq AI" />
  <img src="https://img.shields.io/badge/Validation-Zod_%2B_Helmet-0D0D0D?style=flat-square" alt="Zod & Helmet" />
</p>

</div>

---

## Key Backend Capabilities

- **Authentication & RBAC (`/api/v1/auth`):**
  - `POST /register` — Zod-validated signup (`min 6 chars, uppercase + lowercase`), bcrypt hashing, role selection (`patient` / `operator`).
  - `POST /login` — JWT issuance with suspended-account protection.
  - `POST /google` — Real Google OAuth 2.0 ID-token verification via `google-auth-library`, automatic patient provisioning & avatar sync.
  - `GET /me` & `PATCH /me` — Authenticated profile fetch & update.
- **Specialists & Schedules (`/api/v1/doctors`, `/api/v1/slots`):**
  - Multi-filter directory query (keyword, city, department, consultation mode, fee range, min rating, min experience, sort, pagination).
  - Automatic **Asia/Dhaka (UTC+6)** past-slot filtering (`src/utils/time.ts`) — elapsed slots are auto-marked unavailable and blocked from booking.
  - Operator slot CRUD (`POST`, `PATCH`, `DELETE`) with ownership checks, booked-slot edit guards, and overlap validation.
- **Appointments & Collision Guard (`/api/v1/appointments`):**
  - Double-booking prevention against existing confirmed appointments.
  - Status workflow (`Pending → Confirmed → In-Progress → Completed / Cancelled`), inline prescriptions, and verified star ratings & feedback aggregation.
- **Stripe Checkout Payments (`/api/v1/payments`):**
  - `POST /create-checkout-session` — Real Stripe test-mode session creation.
  - `GET /verify-session/:sessionId` — Immediate post-redirect verification & transaction ledger recording.
  - `POST /mark-failed` & `POST /sync-pending` — Resilience fallback when redirects lag.
- **Live MongoDB-Grounded AI Chat (`/api/v1/ai`):**
  - `POST /chat` — Injects live active departments, approved doctors, fees, ratings, and upcoming open slots into the Groq LLM system prompt. Returns structured JSON (`reply`, `suggestedDoctorIds`, `department`, `urgency`) and hydrates real doctor records with open slot counts.
  - `POST /triage` — Backward-compatible symptom triage endpoint.
  - `GET /sessions`, `GET /sessions/:id`, `DELETE /sessions/:id` — Persistent account-specific `ChatSession` endpoints.
- **Analytics & Admin Governance (`/api/v1/analytics`, `/api/v1/admin`):**
  - Operator monthly volume, revenue, and ratings summary.
  - Admin platform revenue, specialty breakdown, user counts, operator verification (`approved / rejected / suspended`), role assignment, and Stripe transaction audit.

---

## Core Architecture Challenges Solved

1. **Timezone-Accurate Past-Slot Blocking (`src/utils/time.ts`):**
   - Cloud hosts often run in UTC while clinics operate in **Asia/Dhaka (UTC+6)**. Using `Intl.DateTimeFormat` locked to `Asia/Dhaka`, elapsed morning slots are consistently excluded from AI recommendations, `openSlotsCount`, and booking requests.
2. **Preventing AI Hallucinations:**
   - The AI assistant receives compact, real-time MongoDB records with exact ObjectIds and validates every `suggestedDoctorId` against the live approved-doctor set before returning hydrated cards.
3. **Express 5 + Strict TypeScript Compatibility:**
   - Handled Express 5 `req.params` union typing (`string | string[]`), Mongoose document sanitization, and strict Zod request validation across every write route.
4. **Payment State Resilience:**
   - Paired instant checkout-session verification with an idempotent `/sync-pending` endpoint invoked on Patient Dashboard load, keeping MongoDB and Stripe aligned even in flaky sandbox redirect environments.

---

## Project Structure

```text
server/
├── src/
│   ├── config/          # env.ts & MongoDB Atlas connection
│   ├── middlewares/     # JWT authenticate, role authorize, error handlers
│   ├── models/          # User, Department, Slot, Appointment, Transaction, ChatSession
│   ├── routes/          # auth, doctors, slots, appointments, payments, ai, analytics, admin, contact, health
│   ├── types/           # Shared TypeScript interfaces
│   ├── utils/           # seed.ts (8 doctors + multi-day schedules) & time.ts (Asia/Dhaka helpers)
│   ├── app.ts           # Express 5 app with Helmet, CORS, and route mounts
│   └── server.ts        # Database bootstrap & HTTP listener
├── .env.example
├── package.json
└── tsconfig.json
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your values (never commit `.env`):

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<user>:<password>@cluster0.mongodb.net/mediconnect
JWT_SECRET=your-strong-random-secret
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:3000
ADMIN_EMAIL=admin@mediconnect.com
ADMIN_PASSWORD=your-admin-password
STRIPE_SECRET_KEY=sk_test_...
GROQ_API_KEY=gsk_...
GROQ_MODEL=openai/gpt-oss-20b
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
IMGBB_API_KEY=your-imgbb-api-key
```

---

## Demo Test Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@mediconnect.com` | `Admin@1234` |
| **Doctor / Operator** | `doctor@mediconnect.com` | `Doctor@1234` |
| **Patient** | `patient@mediconnect.com` | `Patient@1234` |

---

## Getting Started Locally

```bash
# 1. Install dependencies
npm install

# 2. Seed initial departments, admin, 8 verified doctors & schedules
npm run seed

# 3. Start development server
npm run dev

# 4. Build TypeScript for production
npm run build
npm start
```

---

<div align="center">
  <sub>Backend API for <a href="https://github.com/devabunayem/mediconnect-client">MediConnect</a> · Built by <a href="https://github.com/devabunayem">Abu Nayem</a></sub>
</div>
