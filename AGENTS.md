# AGENTS.md — Sounds of Catalan

Instructions and guardrails for AI coding agents working in this repository.

## 1. Tech Stack
- **Framework:** Next.js 16 (App Router, `src/app/`), React 18, TypeScript
- **Styling:** Tailwind CSS v4, Framer Motion, `next-themes`
- **Auth & Roles:** Clerk (`@clerk/nextjs`) — `role: "admin"` and lesson counters (`unscheduled_lessons`, `scheduled_lessons`) live in Clerk `publicMetadata`
- **Database:** PostgreSQL + Prisma (`@prisma/client`, `@prisma/adapter-pg`, `pg`) — models `Lesson` and `Message` in `prisma/schema.prisma`
- **Integrations:** Stripe (Checkout), Cal.com (Embed + `/api/webhooks/cal`), Pusher (real-time chat), Resend (contact email)

## 2. Project Conventions & Guardrails
- **Database Client:** Always import Prisma from `@/lib/db` (`src/lib/db.ts`). Never instantiate `new PrismaClient()` directly in app routes or actions.
- **Server vs. Client:**
  - Keep `page.tsx` files as Server Components by default; only add `"use client"` to components/pages that need React hooks, browser APIs, or client widgets.
  - Put server mutations in `actions.ts` (`"use server"`) and external HTTP endpoints in `src/app/api/.../route.ts`.
- **Auth & Security:**
  - Always check `auth()` (and `sessionClaims?.metadata?.role === "admin"` for admin actions) at the top of Server Actions.
  - Never trust client-supplied prices, `senderId`, or role claims. Calculate prices on the server (`purchaseLessons` in `src/app/payment/actions.ts`).
  - Never commit `.env*` files or expose secret keys with `NEXT_PUBLIC_`.
- **Cache Revalidation:** Call `revalidatePath("/dashboard")` / `revalidatePath("/admin")` after mutating bookings, roles, or lesson counts.

## 3. Verification Commands
Run these checks after making code changes:
- `npm run lint` — ESLint checks
- `npx tsc --noEmit` — TypeScript type checking
- `npm run build` — verify Next.js production build (when changing routes/components)
- `npm test` — run automated tests (once Vitest is configured per `TESTING_SPEC.md`)

