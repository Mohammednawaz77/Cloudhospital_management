# CloudHospital Architecture

## 1. Modular Monolithic Architecture

CloudHospital is structured as a single-repository modular monolith:

- `frontend/`: React + TypeScript + Vite + Tailwind CSS SPA.
- `backend/`: NestJS REST API (`/api/v1`) with domain modules (`auth`, `users`, `dashboard`, `settings`, `audit`, and upcoming clinical/ERP modules).
- `database/`: Single source of truth for PostgreSQL schema (`schema.prisma`), Prisma migrations, and idempotent seed script (`seed.ts`).
- `deployment/`: Docker Compose stack (`postgres`, `backend`, `frontend`, `nginx`) and backup scripts.

## 2. Communication Flow

1. **Browser -> Nginx / Vite Dev Proxy**:
   - In development, Vite serves the React SPA on `http://localhost:5173` and proxies `/api/*` to NestJS on `http://localhost:3000`.
   - In Docker/production, Nginx listens on port `80` (mapped to `8080` locally), serves the built React static bundle at `/`, and proxies `/api/*` to `http://backend:3000/api/*`.
2. **Session Authentication**:
   - `POST /api/v1/auth/login` verifies credentials with Argon2id, creates a random 48-byte session token, stores its SHA-256 hash in PostgreSQL `sessions`, and sets an `HttpOnly`, `SameSite=Lax` cookie (`ch_sid`).
   - Subsequent requests include `credentials: 'include'`. `SessionAuthGuard` validates the cookie against `sessions`, and `PermissionsGuard` enforces `@RequirePermissions(...)` on the backend.
3. **Backend -> PostgreSQL**:
   - NestJS communicates with PostgreSQL exclusively through `PrismaService` using parameterized queries and `$transaction(...)` for atomic operations.
