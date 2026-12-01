# CloudHospital — Hospital Management & Operations ERP

CloudHospital is a modular monolithic Hospital Management System (HMS) and Hospital ERP designed for small-to-medium hospitals (10–30 beds).

## Technology Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, shadcn/ui, React Router, Lucide Icons
- **Backend:** Node.js, NestJS, REST API, Prisma ORM, Zod, PDFKit
- **Database:** PostgreSQL
- **Infrastructure:** Docker Compose, Nginx

## Repository Structure

```text
cloudhospital/
├── frontend/          # React + Vite + TypeScript + Tailwind + shadcn/ui
├── backend/           # NestJS modular monolith + REST API + Prisma Client
├── database/          # Prisma schema, migrations, and seed scripts
├── deployment/        # Docker Compose, Nginx reverse proxy, backup scripts
└── docs/              # Architecture, database, API, and testing documentation
```

## Quick Start (Local Development)

1. **Copy environment variables:**
   ```bash
   cp .env.example .env
   ```

2. **Start PostgreSQL via Docker Compose:**
   ```bash
   docker compose -f deployment/docker-compose.yml up -d postgres
   ```

3. **Install dependencies & run migrations:**
   ```bash
   cd backend
   npm install
   npx prisma generate --schema=../database/schema.prisma
   npx prisma migrate dev --schema=../database/schema.prisma
   npx ts-node ../database/seed.ts
   ```

4. **Start Backend & Frontend:**
   ```bash
   # Terminal 1 (Backend)
   cd backend && npm run start:dev

   # Terminal 2 (Frontend)
   cd frontend && npm install && npm run dev
   ```

## Development Test Accounts

All 10 development accounts are seeded by `database/seed.ts` using `SEED_DEV_PASSWORD` from `.env` (never use in production):
- `admin01` (Super Admin)
- `reception01`, `reception02` (Receptionist)
- `doctor01`, `doctor02` (Doctor)
- `lab01` (Lab Technician)
- `labadmin01` (Lab Admin)
- `pharmacy01` (Pharmacist)
- `inventory01` (Inventory Manager)
- `accountant01` (Accountant)
