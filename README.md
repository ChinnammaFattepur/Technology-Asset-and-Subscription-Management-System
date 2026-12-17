# PrimePro — Asset & Subscription Management System

PrimePro is a MERN application with a React/Vite frontend and an Express/Mongoose API. It includes authentication, RBAC, asset and subscription workflows, audit activity, and private document storage.

## Requirements

- Node.js 24.x
- MongoDB for local development (the application database is `primepro`)

## Local setup

1. Copy `server/.env.example` to `server/.env`; configure a local `MONGO_URI` and a random `JWT_SECRET` of at least 32 bytes.
2. From `server/`, install dependencies and run `npm run dev`.
3. Copy `client/.env.example` to `client/.env`; from `client/`, install dependencies and run `npm run dev`.
4. Open the Vite URL shown in the terminal.

Public registration creates Employee accounts only. Create privileged accounts through the approved administrator workflow; no default administrator credential is shipped or seeded.

## Vercel deployment

The frontend and backend are deployed as separate Vercel projects from this repository. Review [the production deployment guide](docs/VERCEL_PRODUCTION_DEPLOYMENT_GUIDE.md) and [the document migration runbook](docs/VERCEL_PRODUCTION_MIGRATION_RUNBOOK.md) before preparing production data or environments. Existing local documents require an approved migration before production relies on Blob storage.

## API

- `POST /api/auth/login`
- `POST /api/auth/register` (Employee only; disabled by default in production)
- `GET /api/auth/me`
- `GET /api/health` (liveness)
- `GET /api/ready` (database readiness)

All protected endpoints expect `Authorization: Bearer <token>`.
