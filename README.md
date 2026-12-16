# PrimePro – Asset & Subscription Management System

MERN starter application with a premium Obsidian Black + Champagne Gold interface.

## Included
- React + Vite frontend with responsive dark dashboard, sidebar, navigation, charts and renewal table.
- Express API with MongoDB/Mongoose connection.
- JWT login/register foundation, bcrypt password hashing and role middleware.
- User, Service, Department, Provider and Notification models.
- Dashboard summary and service CRUD API foundations.
- Seed administrator script and environment examples.

> This is a runnable foundation, not a fully audited production deployment. Modules such as payment gateway integrations, advanced approval workflows, document virus scanning, automated email delivery and all report exports require organization-specific configuration and further implementation.

## Requirements
- Node.js 20+
- MongoDB Atlas or local MongoDB

## Setup
1. Copy `server/.env.example` to `server/.env` and configure `MONGO_URI`, `JWT_SECRET`, and `CLIENT_URL`.
2. In one terminal: `cd server && npm install && npm run seed:admin && npm run dev`.
3. In another terminal: `cd client && npm install && npm run dev`.
4. Open http://localhost:5173.

Default seeded administrator: `admin@primepro.local` / `ChangeMe123!` (change immediately).

## API
- `POST /api/auth/login`
- `POST /api/auth/register` (creates Employee accounts; restrict in production)
- `GET /api/auth/me`
- `GET /api/dashboard/summary`
- `GET /api/services`
- `POST /api/services` (Admin/Manager)
- `PATCH /api/services/:id` (Admin/Manager)
- `DELETE /api/services/:id` (Admin only)
- `GET /api/health`

All protected endpoints expect `Authorization: Bearer <token>`.
