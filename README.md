# MediConnect Server

Backend API for **MediConnect** — a next-gen telehealth and specialist care booking platform.

## Tech Stack

- **Runtime:** Node.js + TypeScript
- **Framework:** Express.js
- **Database:** MongoDB Atlas (Mongoose)
- **Authentication:** JWT (`jsonwebtoken`) with role-based access control (`patient`, `operator`, `admin`)
- **Payments:** Stripe

## User Roles

- `patient`: Books consultations, manages appointments, and completes payments.
- `operator`: Doctors and clinics managing availability, consultations, and patient care.
- `admin`: Platform-wide governance, verification, and system oversight.

## Project Structure

```text
server/
├── src/
│   ├── config/         # Environment & MongoDB Atlas connection
│   ├── middlewares/    # JWT auth, role guards, error handling
│   ├── models/         # Mongoose schemas
│   ├── routes/         # API route modules
│   ├── types/          # Shared TypeScript types
│   ├── app.ts          # Express app configuration
│   └── server.ts       # Server bootstrap
├── .env.example
├── package.json
└── tsconfig.json
```

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your MongoDB Atlas URI, JWT secret, and Stripe keys.
3. Start development server:
   ```bash
   npm run dev
   ```
4. Type-check and build:
   ```bash
   npm run typecheck
   npm run build
   ```
