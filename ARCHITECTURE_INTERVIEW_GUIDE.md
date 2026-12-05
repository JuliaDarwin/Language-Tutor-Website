# Sounds of Catalan — Architecture & Junior Interview Guide

This document explains how **Sounds of Catalan** (a full-stack language tutoring web app) is built, how its main features work, and how you can explain the architecture clearly in a junior developer interview.

---

## 1. The 30-Second Elevator Pitch (How to Start)

> *"I built **Sounds of Catalan**, a full-stack web app for a private Catalan and Spanish tutor. Students can sign up, buy lesson packages, book 1-on-1 lessons on a calendar, message the teacher in real time, and track their upcoming and past lessons on a dashboard. On the teacher/admin side, there's an admin panel to manage students, adjust their lesson credits, view all bookings, and reply to student messages."*

---

## 2. Tech Stack at a Glance

Here is what each tool does in plain English:

- **Next.js (App Router) + React + TypeScript**: The core framework. It handles both the frontend UI and the backend logic (Server Components, Server Actions, and API routes) in one codebase.
- **Tailwind CSS + Framer Motion + `next-themes`**: Used for responsive styling, smooth animations, and light/dark mode.
- **Clerk (`@clerk/nextjs`)**: Handles authentication (sign-in/sign-up), user profiles, roles (`admin` vs. regular student), and stores quick user counters (like how many unscheduled lessons a student has left) in `publicMetadata`.
- **PostgreSQL + Prisma (`@prisma/client` + `@prisma/adapter-pg`)**: The relational database. Stores structured data that grows over time — specifically `Lesson` bookings and `Message` chat history.
- **Stripe**: Handles credit/debit card checkout when a student buys lesson packages.
- **Cal.com (`@calcom/embed-react`) + Webhooks**: Provides the embedded booking calendar and sends automatic notifications (webhooks) to the app when a lesson is cancelled or rescheduled.
- **Pusher (`pusher` & `pusher-js`)**: Powers real-time WebSocket chat so messages appear instantly without refreshing the page.
- **Resend**: Sends emails when someone submits the contact form.

---

## 3. High-Level Architecture

```
Browser (React Client Components)
   ├── UI Pages, Cal.com Embed, Pusher WebSocket Listener
   │
   ▼
Next.js Server Layer
   ├── Middleware (src/middleware.ts) ──► Protects private & admin routes
   ├── Server Components (page.tsx)   ──► Fetches initial data securely on server
   ├── Server Actions (actions.ts)    ──► Handles forms, payments, bookings, chat
   └── API Route (/api/webhooks/cal)  ──► Listens for Cal.com cancel/reschedule events
   │
   ├──► Clerk (Auth, Roles, & Lesson Credit Counters)
   ├──► PostgreSQL via Prisma (Lessons & Messages tables)
   ├──► Stripe (Checkout Sessions)
   ├──► Pusher (Real-time message events)
   └──► Resend (Contact form emails)
```

### Why this structure?
In Next.js App Router, **Server Components** and **Server Actions** let you run database queries and secret API calls (like Stripe or Clerk admin updates) directly on the server without exposing API keys to the browser, and without having to write separate REST API endpoints for every single form.

---

## 4. Core Features & How They Work

### A. Authentication & Route Protection
**Files:** `src/middleware.ts`, `src/app/auth-callback/page.tsx`

- **How it works:**
  1. `clerkMiddleware` runs **before every request**.
  2. It defines **public routes** (`/`, `/sign-in`, `/sign-up`, `/about`, `/contact`, `/lessons`, `/api/webhooks`) that anyone can visit.
  3. If a user tries to visit a private route (like `/dashboard`, `/booking`, `/payment`, `/messages`) without being signed in, middleware redirects them to sign in.
  4. If a user tries to visit `/admin(...)` and their Clerk `sessionClaims.metadata.role` is not `"admin"`, middleware redirects them back to `/`.
  5. After signing in, `/auth-callback` checks the user's role and sends admins to `/admin` and students to `/dashboard`.

> **Interview tip:** Emphasize that authorization is checked **both** in middleware (at the route level) and inside Server Actions (at the data level), so even if someone tried to call an action directly, it still checks `auth()`.

---

### B. Database & Data Storage Split (Clerk Metadata vs. PostgreSQL)
**Files:** `prisma/schema.prisma`, `src/lib/db.ts`

- **PostgreSQL (via Prisma)** has two models:
  - `Lesson`: `id`, `userId` (Clerk ID), `date`, `uid` (Cal.com booking ID), `isPast`, `createdAt`.
  - `Message`: `id`, `userId` (student's chat room ID), `userName`, `senderId` (who sent it), `text`, `createdAt`.
- **Clerk `publicMetadata`** stores:
  - `role` (`"admin"` or unset)
  - `unscheduled_lessons` (number of lesson credits available to book)
  - `scheduled_lessons` (count of booked lessons)
- **Prisma Singleton (`src/lib/db.ts`):** Uses `globalThis.prismaGlobal` in development so Next.js hot-reloading doesn't create a new database connection pool on every file save.

> **How to explain this in an interview:**
> *"I used Clerk for auth and lightweight user counters like `unscheduled_lessons` so I didn't have to build my own auth or user table from scratch. Then I used PostgreSQL with Prisma for relational/list data like `Lesson` bookings and `Message` history, where I need to query, sort by date, and filter by user."*

---

### C. Buying Lesson Credits (Stripe Checkout)
**Files:** `src/app/payment/actions.ts`, `src/app/payment/success/page.tsx`, `src/app/payment/cancel/page.tsx`

1. The student chooses how many lessons to buy on `/payment`.
2. The `purchaseLessons` Server Action validates the number on the server, calculates the price on the server (**\$36/lesson** for 1–4 lessons, **\$35/lesson** for 5+ lessons — never trusting a price from the client!), and creates a **Stripe Checkout Session**.
3. It attaches `client_reference_id: userId` and `metadata: { lessons }` to the session, then redirects the user to Stripe's hosted payment page.
4. After paying, Stripe redirects to `/payment/success?session_id=...`.
5. The success page fetches the session from Stripe, verifies `session.payment_status === "paid"`, and adds `lessons` to the user's `unscheduled_lessons` in Clerk.

> **Great junior bonus point (shows awareness of edge cases):**
> *"Right now, lesson credits are added on the `/payment/success` page after verifying the Stripe session. In production, I'd move that to a Stripe webhook (`checkout.session.completed`) with idempotency so that refreshing the success page can't accidentally credit the user twice."*

---

### D. Booking, Cancelling & Rescheduling Lessons (Cal.com + Webhooks)
**Files:** `src/app/booking/page.tsx`, `src/app/booking/actions.ts`, `src/app/api/webhooks/cal/route.ts`

1. **Booking:**
   - `/booking` renders the `<Cal />` embed component, pre-filled with the student's name and email (or a target student's info if the admin is booking on their behalf).
   - When the booking finishes, Cal.com fires a `bookingSuccessful` event in the browser.
   - The callback extracts the `date` and Cal.com `uid`, then calls the `scheduleLessonAction` Server Action.
   - `scheduleLessonAction` checks that `unscheduled_lessons > 0`, creates a `Lesson` row in PostgreSQL, decrements `unscheduled_lessons` by 1, increments `scheduled_lessons` by 1, and calls `revalidatePath("/dashboard")` so the UI updates.
2. **Cancelling & Rescheduling (Webhooks):**
   - If a student cancels or reschedules directly through Cal.com, Cal.com sends a `POST` request to `/api/webhooks/cal`.
   - **`BOOKING_CANCELLED`**: Finds the user in Clerk by email, restores +1 `unscheduled_lessons`, decrements `scheduled_lessons`, and deletes the `Lesson` from PostgreSQL by `uid`.
   - **`BOOKING_RESCHEDULED`**: Finds the lesson in PostgreSQL using `rescheduleUid` (the old booking ID) and updates it with the new `uid` and `date`.

---

### E. Student & Admin Dashboards
**Files:** `src/app/dashboard/page.tsx`, `src/app/admin/page.tsx`, `src/app/admin/actions.ts`, `src/app/admin/[users]/page.tsx`

- **Dashboard (`/dashboard`):**
  - Fetches the latest user data directly via `clerkClient().users.getUser(userId)` (bypassing cached JWT claims so credit counts are always fresh).
  - Queries `prisma.lesson.findMany()` (all lessons for admin, or only `where: { userId }` for students) and splits them into **upcoming** vs. **past** lessons based on `Date.now()`.
- **Admin Panel (`/admin`):**
  - Lists all Clerk users with search filtering (`?query=...`).
  - Lets the admin promote/demote roles (`setRole`, `removeRole`), adjust a student's `unscheduled_lessons` (`updateUnscheduled`), or click into a user's detail page (`/admin/[users]`) to manage their lessons.

---

### F. Real-Time Messaging (Pusher + PostgreSQL)
**Files:** `src/app/messages/page.tsx`, `src/app/messages/actions.ts`

1. **Loading history:** When opening `/messages`, `getMessages(activeChatId)` loads past messages from PostgreSQL. (Admins also see a sidebar of all students who have started a chat via `getChatUsers`).
2. **Sending a message:**
   - The UI does an **optimistic update** (immediately adds a temporary message to React state so typing feels instant).
   - It calls `sendMessage`, which verifies the caller is either the chat owner or an admin, saves the message to PostgreSQL, and triggers two Pusher events:
     - `user-chat-${userId}` (updates the active chat window for the other person)
     - `admin-inbox` (notifies the admin's sidebar if a new student messages)
3. **Receiving a message:** The client subscribes to the Pusher channel in `useEffect` and appends incoming messages (ignoring messages where `senderId === user.id` to avoid duplicating the optimistic message).

---

### G. Contact Form (Resend)
**Files:** `src/app/contact/page.tsx`, `src/app/contact/actions.ts`

- Submits the form (`name`, `email`, `weeklyLessons`, `lessonType`, `message`) to the `sendEmail` Server Action, which uses the **Resend** SDK to email the tutor.

---

## 5. Common Junior Interview Questions & Sample Answers

### Q1: Why did you use Next.js App Router and Server Actions?
> *"Because this app has both public marketing pages (for SEO) and private authenticated features (dashboard, payments, bookings). Next.js let me keep the frontend and backend in one TypeScript project. Server Components let me fetch database records securely without client-side loading spinners, and Server Actions let me handle forms and mutations like Stripe checkout or sending messages without writing boilerplate API routes."*

### Q2: How did you make sure users can't cheat the payment or booking system?
> *"I never trust data coming from the browser. In `purchaseLessons`, the server calculates the price per lesson (\$35 or \$36) from the quantity — the client never sends a price. In `scheduleLessonAction`, the server checks `unscheduled_lessons > 0` before creating a booking, and in `sendMessage`, the server checks `auth()` to make sure a user can't spoof someone else's `senderId` or read another student's chat."*

### Q3: How does real-time chat work without refreshing the page?
> *"I combined PostgreSQL with Pusher. PostgreSQL stores the permanent chat history so messages are still there when you reload. Pusher handles the real-time WebSocket connection: when a message is saved to the DB, the server triggers a Pusher event on that user's chat channel, and the other person's browser listens for that event and updates React state immediately."*

### Q4: What was a tricky bug or challenge you solved?
*(Pick one of these real details from your codebase!)*
1. **Stale JWT data on the Dashboard:** *"Clerk session tokens can cache metadata briefly, so after buying or booking a lesson, the user's balance could look outdated. In `dashboard/page.tsx`, I used `clerkClient().users.getUser(userId)` to fetch the freshest metadata directly from Clerk's API."*
2. **Cal.com Reschedule UIDs:** *"When a user reschedules in Cal.com, Cal.com generates a brand new `uid` and puts the previous one in `rescheduleUid`. In `/api/webhooks/cal`, I had to match the existing database record by `rescheduleUid` and update it with the new `uid` and `date`."*
3. **React Strict Mode double-firing:** *"In `booking/page.tsx`, I used an `isSubscribed` cleanup flag inside `useEffect` so the Cal.com `bookingSuccessful` listener wouldn't fire twice in development."*

### Q5: If you had more time, what would you improve?
> *"Three things:*
> 1. *Move the Stripe credit update from `/payment/success` into a verified Stripe webhook (`stripe.webhooks.constructEvent`) so refreshing the success page can't double-credit a user.*
> 2. *Add webhook signature verification on `/api/webhooks/cal` so only Cal.com can trigger cancellations/reschedules.*
> 3. *Add automated tests (e.g., Playwright for booking/payment flows and unit tests for pricing/credit logic)."*

