# Turf Booking Server

Express.js backend for the Turf Booking platform. Handles authentication (email/password + Google OAuth), turf management, bookings, payments (Stripe), and admin operations.

## Tech Stack

- **Runtime**: Node.js (Express 5)
- **Language**: TypeScript
- **Database**: PostgreSQL (Neon) via Prisma ORM
- **Auth**: JWT (httpOnly cookie + Bearer fallback), Google OAuth via `tokeninfo`
- **Payments**: Stripe
- **Validation**: Zod

## Project Structure

```
src/
  index.ts          # App entry point, middleware, route mounting
  lib/prisma.ts     # Prisma client
  middleware/auth.ts# verifyToken, requireRole guards
  routes/
    auth.routes.ts      # register, login, google, logout, /me
    turf.routes.ts      # turf CRUD
    admin.routes.ts     # admin user/turf/payment management
    booking.routes.ts   # booking CRUD
    payment.routes.ts   # Stripe checkout/verify
```

## Environment Variables

Copy `.env.example` to `.env` and fill in:

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://...` |
| `JWT_SECRET` | Secret for signing JWTs | `random-string` |
| `PORT` | Server port | `5001` |
| `CLIENT_URL` | Frontend origin for CORS | `http://localhost:3000` |
| `STRIPE_SECRET_KEY` | Stripe secret key | `sk_test_...` |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID | `...apps.googleusercontent.com` |

## Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start dev server with `tsx watch` |
| `npm run build` | Generate Prisma client + compile TypeScript |
| `npm start` | Run compiled server from `dist/` |
| `npx prisma migrate dev` | Create and apply a migration |
| `npx prisma studio` | Open Prisma Studio |

## Authentication

- Cookies are set with `httpOnly`, `secure` (production), `sameSite` (`none` in production, `lax` otherwise), `path: "/"`, 7-day maxAge.
- The server also returns `token` in the JSON response body for cross-domain Bearer fallback.
- `verifyToken` middleware reads the token from `req.cookies.token` first, then falls back to the `Authorization: Bearer` header.

## API Endpoints

### Auth
- `POST /api/auth/register` — Register a new user
- `POST /api/auth/login` — Email/password login
- `POST /api/auth/google` — Google OAuth (credential ID token)
- `POST /api/auth/logout` — Clear auth cookie
- `GET /api/auth/me` — Get current user

### Turfs
- `GET /api/turfs` — List turfs (with search/area/sort/pagination)
- `GET /api/turfs/areas` — List distinct areas
- `GET /api/turfs/:id` — Get turf detail
- `POST /api/turfs` — Create turf (owner)
- `PATCH /api/turfs/:id` — Update turf (owner)
- `DELETE /api/turfs/:id` — Delete turf (owner)
- `GET /api/turfs/mine/list` — List owner's turfs

### Bookings
- `POST /api/bookings` — Create a booking
- `GET /api/bookings/mine` — List current user's bookings
- `GET /api/bookings/owner` — List bookings for owner's turfs
- `PATCH /api/bookings/:id/cancel` — Cancel a booking
- `PATCH /api/bookings/:id/status` — Update booking status (owner)

### Admin
- `GET /api/admin/stats` — Dashboard stats
- `GET /api/admin/users` — List all users
- `PATCH /api/admin/users/:id/role` — Change user role
- `PATCH /api/admin/users/:id/block` — Block/unblock user
- `GET /api/payments/admin` — List all payments

### Payments
- `POST /api/payments/checkout/:bookingId` — Create Stripe checkout session
- `POST /api/payments/verify` — Verify payment session

## Deployment

The server is configured to deploy on Render. Set all environment variables in the Render dashboard and use `npm start` as the start command.

## Live Links
- API: https://turf-booking-server-9ssv.onrender.com
- Client: https://turf-booking-client-one.vercel.app
- Client repo: https://github.com/Rashad-Stack/turf-booking-client

## Test Logins
admin@turfbook.test / owner@turfbook.test / player@turfbook.test — password Test@1234

## Token Storage Decision
JWT issued for email/password and Google login; httpOnly cookie + JSON Bearer fallback; client proxies /api through Next rewrites for first-party cookie. verifyToken 401, requireRole 403.

## One Design Decision
No double-booking via unique constraint (turfId, date, startTime), 409 on conflict, cancelled frees slot.

## Payment Note
Stripe test mode, server-side session verification before PAID; BDT amount sent as USD cents in test charge.
