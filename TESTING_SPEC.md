# Basic Testing Specification — Payment Validation

## 1. Goal
Keep testing small and focused on the highest-risk area: **validating lesson purchases and pricing** in [src/app/payment/actions.ts](file:///Users/julia/Documents/My%20projects/React-nextjs/languageWeb/src/app/payment/actions.ts) (`purchaseLessons`).

---

## 2. Setup
- **Test Runner:** **Vitest** (`vitest`)
- **Script in `package.json`:** `"test": "vitest run"`
- **Mocked Dependencies** (so tests run offline without hitting real APIs):
  - `@clerk/nextjs/server` (`auth`)
  - `stripe` (`checkout.sessions.create`)
  - `next/headers` (`headers`)
  - `next/navigation` (`redirect`)

---

## 3. Test Cases (`tests/payment.test.ts`)

| # | Test Case | Input / Setup | Expected Result |
|---|---|---|---|
| 1 | **Not logged in** | `auth()` returns `{ userId: null }` | Throws `"Not authorized"` |
| 2 | **Zero or negative lessons** | `lessons = "0"` or `"-3"` | Throws `"Invalid lessons amount"` |
| 3 | **Non-numeric input** | `lessons = "abc"` or `""` | Throws `"Invalid lessons amount"` |
| 4 | **Standard price (1–4 lessons)** | `lessons = "3"` | Calls Stripe with `unit_amount: 3600` (\$36) and `quantity: 3` |
| 5 | **Discount price (5+ lessons)** | `lessons = "5"` | Calls Stripe with `unit_amount: 3500` (\$35) and `quantity: 5` |
| 6 | **Redirects to Stripe** | Stripe returns `{ url: "https://checkout.stripe.com/..." }` | Calls `redirect("https://checkout.stripe.com/...")` |

---

## 4. Done When
- Running `npm test` executes all 6 tests and passes in under 2 seconds with no real network calls.

