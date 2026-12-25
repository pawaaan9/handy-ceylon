# Handy Ceylon

Home-services and technician-booking marketplace for Sri Lanka. Customers book plumbers,
electricians, AC technicians, cleaners, painters, carpenters and more using **Get Help Now**
(urgent) or **Get a Quote** (technician visit or online quote).

**Stack:** Next.js 16 (App Router, Turbopack, Cache Components) · TypeScript (strict) ·
Tailwind CSS 4 · shadcn/ui (Radix) · Lucide · Zod · React Hook Form · Firebase Auth,
Firestore, Storage · Firebase Admin SDK.

**Status:** foundation, landing page, authentication & user management, service catalogue, saved
addresses, customer service requests (Phase 4), **Get Help Now** (Phase 5), **Get a Quote** —
Technician Visit and Quote Online (Phase 6) — the **technician workspace and profiles** (Phase 7),
**technician discovery and booking management** (Phase 8), **payments and financial records** (Phase 9),
**notifications and communication** (Phase 10), **job completion, reviews and support** (Phase 11) and the
**admin dashboard and marketplace management** (Phase 12) are built, and the whole application has been through a
**security audit with end-to-end tests** (Phase 13, see [Security model](#security-model) and [Tests](#tests)). Online payment is **off by default** and real-money
mode is locked: it has not been run against a PayHere account yet. See [Payments](#payments). Email is **off**
until a mail provider is configured. See [Email and other channels](#email-and-other-channels).

## Features

- **Sinhala, Tamil and English** everywhere: public pages, sign-up, all three workspaces, error messages,
  notifications and emails. Visitors pick a language in the header; people with an account
  also in their settings — see [Languages](#languages).
- **Sign up / log in** with email + password, **mobile number (SMS code)** or **Google**.
  Public sign-up always creates a customer; Google and mobile users complete a short profile.
- Email verification, forgot/reset password (custom `/auth/action` handler), remember-me sessions,
  linking an email to a mobile-only account.
- **Separate role collections**: `customers`, `technicians`, `admins`.
- **Technician applications** with document uploads; admins approve, reject or **request more documents**
  (the applicant edits and resubmits); approval creates the technician account. Admins can **suspend**
  technicians, with a reason they see, and **reactivate** them. Every decision is kept.
- **Technician workspace** (`/technician/*`, approved technicians only): a dashboard of incoming
  requests, assigned jobs and upcoming visits, offers awaiting customers, quotations awaiting a
  decision and recent decisions, active and completed jobs; a two-week **calendar** with working days,
  hours and days off; **profile and services**; **notifications**; and **account settings**.
- **Technician profiles**: name, photo, mobile, district and town, biography, years of experience,
  languages, skills, categories and specific services, service districts, optional travel radius and
  usual visit fee, qualifications, certifications, private documents, working days and hours, a
  completion checklist and a clear verification status. Ratings and job counts start at zero and only
  ever come from real jobs.
- **Service catalogue** in Firestore with search, category filters, subcategories and active/inactive control.
- **Saved addresses** with a default address, full validation and ownership enforced on the server.
- **Get Help Now**: online technicians covering the category and district see urgent requests and accept
  or decline; the first acceptance wins. The customer sees the verified technician, inspection fee and
  ETA, confirms the visit, follows the job, and approves or rejects an itemized quotation (with
  revisions). Work can only start after approval. Technicians toggle their availability.
- **Get a Quote › Technician Visit**: eligible technicians offer a visit fee and up to three visit times;
  the customer compares offers (profile, verification, rating, fee, times), books one, and then
  approves, asks to revise, or rejects the itemized quotation made after the inspection.
- **Get a Quote › Quote Online**: eligible technicians send sealed itemized quotations (labour,
  materials, extras, timeline, exclusions, assumptions, validity) from the description, measurements,
  site details and media. Selecting one creates a confirmed booking. Price changes on site need a
  reasoned revision with itemized differences and the customer's approval.
- **Live notifications** for customers, technicians and administrators: a notification page with older pages,
  an unread count that updates by itself, a pop-up on other pages, and links to the request or job.
  Optional **email** for the same updates, with retries and an admin page showing what was sent.
- **Messages** between the customer and each responding technician, live, with photos and PDFs. Either
  person can **block** or **report**; administrators review reports.
- **Find technicians** (`/customer/technicians`): verified technicians filtered by service, district
  served, home district, online status and working day, with services, experience, service area and
  real reviews; a public **profile page**; and a side-by-side **comparison** of up to three, marking who
  covers the customer's service, district and date.
- **Bookings** for customers (`/customer/bookings`) and technicians (`/technician/jobs`): every job
  with its full lifecycle, quotation and status history, cancellation, and **requests to move the
  visit** that the other party approves or declines. The request page tracks the booking method,
  status history, responses, the booked visit and **updates** (notifications) for that request.
- **Job completion**: the technician asks with notes and optional before/after photos; the job is completed only
  when the customer confirms it, or an administrator decides. The customer can report a problem instead.
- **Reviews**: one per completed booking, written by its customer, shown on technician profiles with a rating
  worked out from the published reviews. Reported reviews go to administrators.
- **Help and support** (`/customer/support`): customers report issues about a booking, payment or technician.
  Administrators investigate, keep private notes, and link refunds or price reductions to the case.
- **Technician work queue** filters by type, category, service, district, urgency and timing.
- **Admin dashboard** counted from the database for chosen dates, with how each figure is counted.
- **Admin management** of technicians, customers, requests, jobs, support and the **service catalogue** (details,
  pictures, what customers should have ready, order, live or hidden), with contact details masked until needed.
- **Finance reports** that keep customer payments, refunds, platform revenue and technician earnings apart, with
  **CSV exports**, and an **audit log** of what administrators did and why.
- **Payments**: an LKR breakdown before paying, PayHere hosted checkout, cash confirmed by both sides, a
  transaction history, refund requests, and technician settlement recorded by administrators.
- Every list is **paginated**, with empty, loading and error states.
- **Service requests**: a multi-step form (service → address → details → photos/videos → review) for
  **Get Help Now**, **Get a Quote › Technician Visit** and **Get a Quote › Quote Online**, with draft
  saving, upload progress, duplicate-safe submission, a request list, a detail page and cancellation.
- Role-protected customer, technician and admin areas; flat, gradient-free UI with split-screen auth pages.

## Requirements

- Node.js 20.9+ (developed on Node 25), npm 10+
- A Firebase project on the **Blaze** plan (needed for phone/SMS auth and Storage)
- For local emulators: [Firebase CLI](https://firebase.google.com/docs/cli) and **JDK 21+**

## Getting started

```bash
cd handy-ceylon
npm install
cp .env.example .env.local      # fill in values — see below
npm run seed:catalogue          # load service categories into Firestore
npm run dev                     # http://localhost:3000
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Develop, build, serve |
| `npm run i18n [-- --tidy]` | Lists texts with no Sinhala or Tamil yet, and writes the dictionaries the browser downloads — see [Languages](#languages) |
| `npm run lint` · `npm run typecheck` | ESLint · route types + `tsc --noEmit` |
| `npm test` | Unit tests (Vitest) |
| `npm run test:emulators` | Repository, Server Action and Security Rules tests against the Auth/Firestore/Storage emulators (Java 21+) |
| `npm run test:e2e` | Builds the app for production into `.next-e2e` and uses it over HTTP against the emulators — see [Tests](#tests) |
| `npm run seed:catalogue [-- --dry-run]` | Seed/refresh the service catalogue (idempotent, never deletes, leaves anything edited in the admin panel alone) |
| `npm run admin:grant -- <email> [--revoke \| --create]` | Grant or revoke the administrator role, or create a dedicated admin login |
| `npm run emulators` | Start the Firebase Emulator Suite |

The emulators need Java 21+, e.g.
`export JAVA_HOME=$(/usr/libexec/java_home -v 21)` (or `/opt/homebrew/opt/openjdk@21` with Homebrew).

## Languages

The English sentence in the code is the key: `t("Save changes")`. Translations are in `src/i18n/messages/si.json` and
`ta.json`; anything without one shows in English.

| Where | How to translate |
|---|---|
| Components | `import { useT } from "#i18n"; const t = useT();` |
| Async server components, page titles | `const t = await getT();` from `@/i18n/server` |
| Server Actions, API routes | `await requestTranslator()` from `@/i18n/request` |
| Messages to somebody else (notifications, emails) | `await translatorFor(locale)` from `@/i18n/dictionaries`, with that person's language |

- `t("Hello {name}", { name })` fills in blanks, `t.n(count, "{n} job", "{n} jobs")` counts, and `t.rich` keeps links and
  bold text. `t.message(text)` translates a sentence that was finished before it arrived, such as a stored notification:
  its dictionary key has numbered blanks (`"{1} left to pay."`).
- A word with two meanings carries a note that never shows, so each can be translated: `t("Free#time")`.
- **To change a wording**, edit it in `si.json` or `ta.json`. **After adding or changing English text**, run `npm run i18n`: it
  lists what is missing. Either way it rewrites `si.client.json` and `ta.client.json`, the smaller part sent to
  browsers, so don't edit those two by hand. `npm test` fails while a translation is missing or has lost a blank or a link.
- **Which language is shown:** pages live under `src/app/[lang]`, but addresses stay plain. `src/proxy.ts` uses the language in the
  address (`/si/services`, `/ta/services`), or else the `lang` cookie, or else the browser's own preference. Search engines
  get each public page in all three (`src/app/sitemap.ts`).
- **Accounts** keep their language in `language`, which emails use too. Logging in on another device brings it along, unless the
  person has just picked a different one there.
- Money is always written as `LKR 3,500`. Dates and months come from `src/lib/format.ts`. What people write, names, and services
  added in the admin panel are shown as typed. Finance CSV files are in English.
- Fonts: Sora for Latin letters, **Noto Serif Sinhala** and **Noto Sans Tamil** (`src/app/[lang]/layout.tsx`).

A native speaker should read the Sinhala and Tamil before launch, above all the Terms and the Privacy Policy.

## Environment configuration

All variables are documented in [.env.example](.env.example).

| Variable | Exposure | Source |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_*` | Browser (public by design) | Project settings → Your apps → Web app |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Browser | Optional, Google Analytics |
| `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` | Browser | `true` for local emulators |
| `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` | **Server only** | Service account key |
| `FIREBASE_STORAGE_BUCKET` | Server only | Optional override |
| `PAYMENTS_MODE` | Server only | `off` (default) · `test` · `sandbox` · `live` — see [Payments](#payments) |
| `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET` | **Server only** | PayHere → Integrations → your domain |
| `PAYHERE_APP_ID`, `PAYHERE_APP_SECRET` | **Server only** | Optional; PayHere → Settings → API Keys (refunds, status lookups) |
| `PAYMENTS_PUBLIC_URL` | Server only | The site's public `https` address |
| `PLATFORM_COMMISSION_PERCENT` | Server only | Handy Ceylon's commission in percent, currently `10`; required for live |
| `PAYMENTS_MAX_ONLINE_LKR` | Server only | Largest single online payment; default `50000` |
| `PAYMENTS_LIVE_VERIFIED_MERCHANT_ID` | Server only | Live lock; set last, after the go-live checklist |
| `EMAIL_PROVIDER` | Server only | Empty (default, no email) · `smtp` — see [Email and other channels](#email-and-other-channels) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | **Server only** | Your mail provider's SMTP settings; port `587` by default |
| `EMAIL_FROM` | Server only | Sender, e.g. `Handy Ceylon <no-reply@your-domain>` |
| `APP_PUBLIC_URL` | Server only | The site's public `https` address, for links in emails, link previews and the sitemap; set it for the build too |
| `CLIENT_IP_HEADER` | Server only | The header your host puts the visitor's address in, e.g. `x-real-ip`; used to limit sign-ups. Default: the first `X-Forwarded-For` entry, which visitors can forge on some hosts |
| `CRON_SECRET` | **Server only** | Optional, 32+ characters; lets a scheduler retry emails |
| `SMS_PROVIDER`, `WHATSAPP_PROVIDER`, `PUSH_PROVIDER` | Server only | Leave empty; no provider is built in yet |

Never prefix Admin, PayHere or SMTP credentials with `NEXT_PUBLIC_` or commit `.env.local` / service-account JSON
(both are git-ignored). Admin modules import `server-only`, so client imports fail the build.

## Firebase setup (console)

1. **Firestore** → *Create database* (production mode, `asia-south1`).
2. **Storage** → create the default bucket.
3. **Authentication → Sign-in method** → enable:
   - **Email/Password**
   - **Google** (set a support email)
   - **Phone** — requires the Blaze plan; under *Settings → SMS region policy* allow **Sri Lanka (+94)**.
     Add test phone numbers for development if you don't want real SMS.
4. **Authentication → Settings → Authorized domains** → add your production domain (`localhost` is there by default).
5. *Optional:* **Authentication → Templates** → set the action URL to `https://<your-domain>/auth/action`
   so reset/verification links use the branded pages (Firebase's default pages also work).
6. Deploy rules and indexes:
   ```bash
   # .firebaserc points the CLI at the "handy-ceylon" project; use --project <id> for another one.
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```
7. Seed the catalogue: `npm run seed:catalogue`.
8. Create the first administrator — see below.
9. Deploying `firestore.indexes.json` creates the composite indexes the technician request list,
   technician counts, quotation comparisons and technician dashboard need (`serviceRequests`,
   `technicians`, `quotations`, `bookings`, and a collection-group index on `offers`), and the ones the
   payment pages need (`payments`, `paymentAttempts`, `paymentEvents`, `refunds`), and the ones for the
   live unread count, email delivery and message reports (`items`, `notificationDeliveries`, `messageReports`),
   and the ones for reviews and support cases (`reviews`, `supportCases`).
   Wait until they finish building in **Firestore → Indexes** before testing in production.
   It also turns on automatic deletion of old counters (`rateLimits.expiresAt`).
10. *Recommended:* in **Google Cloud Console → Cloud Storage → your bucket → Lifecycle**, add a rule
   to delete objects with the prefixes `requestMedia/`, `messageDrafts/` and `evidenceDrafts/` older than 7 days.
   This removes files that were uploaded but never submitted or sent. Don't add `completionMedia/`,
   `supportMedia/` or `conversations/`: those are the saved files.

### First administrator

1. Sign up normally (email + password) and verify the email.
2. On a trusted machine with `.env.local` credentials: `npm run admin:grant -- you@example.com`.
3. Log in again — you land on `/admin/dashboard`. Revoke with `npm run admin:grant -- you@example.com --revoke`.

For a dedicated admin login that isn't a customer account, create it directly (the password is
read from a hidden prompt, or `ADMIN_PASSWORD`; never pass it as an argument):

```bash
npm run admin:grant -- admin@example.com --create --name "Handy Ceylon Admin"
```

There is no admin sign-up page, and nothing in the app can make someone an administrator: not a form, not an API, not
another administrator. Only this script can, and each use is added to the audit log.

### Local emulators

```bash
npm run emulators   # Auth :9099, Firestore :8080, Storage :9199, UI :4000
```

Set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true` and the `FIREBASE_*_EMULATOR_HOST` variables from
`.env.example`. Phone sign-in codes and email links appear in the emulator UI / terminal; Google
sign-in shows the emulator's test account picker.

## Data model (summary)

| Collection | Contents |
|---|---|
| `customers/{uid}` (+ `/addresses/{id}`) | Customer accounts and saved addresses. All three kinds of account may have `language` (`en`, `si`, `ta`) |
| `technicians/{uid}` (+ `/calendar/{date}_{timeSlot}`) | Approved technician accounts and profiles; booked visit slots — see Technician workspace |
| `admins/{uid}` | Administrator accounts |
| `technicianApplications/{uid}` | Applications and review decisions |
| `serviceCategories/{slug}`, `services/{id}` | Catalogue (active flags, subcategories, pictures, `requirements`, `sortOrder`); `editedBy` marks entries changed in the admin panel |
| `phoneIndex/{E.164}` | One account per mobile number |
| `serviceRequests/{id}` (+ `/private/details`, `/history/{id}`, `/offers/{technicianId}`) | Customer service requests — see below |
| `bookings/{id}` (+ `/statusHistory/{id}`, `/reschedules/{id}`, `/completions/{id}`) | One technician's job for one request — see Get Help Now; requests to move the visit — see Discovery and booking management; completion requests with notes, photos and the customer's answer — see Job completion, reviews and support |
| `quotations/{id}` | Itemized quotations: on-site, online and revisions (versioned, never edited once decided) |
| `payments/{bookingId}` (+ `/ledger/{id}`) | Each job's account: what's owed, paid online and in cash, and its status; the ledger is its transaction history — see Payments |
| `paymentAttempts/{orderId}` | One online checkout: amount, currency, status, PayHere reference, timestamps |
| `paymentEvents/{id}` | Verified messages from PayHere, one per distinct message, with how often it arrived |
| `refunds/{id}` | Refund requests and refunds, with who decided and why |
| `settlements/{bookingId}` | Payout to the technician (or commission received on cash), with its reference |
| `reviews/{bookingId}` (+ `/history/{id}`), `reviewReports/{reviewId}_{uid}` | One review per booking, every version and moderation decision; reports about reviews |
| `supportCases/{id}` (+ `/events/{id}`, `/internal/{id}`) | Reported issues and completion disputes: the timeline people see, and separately the notes only administrators see |
| `conversations/{requestId}_{technicianId}` (+ `/messages/{id}`) | Customer ↔ technician threads; messages hold `senderId`, `body`, `attachments`, `createdAt` |
| `messageReports/{id}`, `messageBlocks/{blockerId}_{blockedId}`, `conversationAccessLog/{id}` | Reports and decisions, blocks, and each time an administrator opened a reported conversation |
| `notifications/{uid}/items/{id}` | In-app notifications for any role (`recipientId`, `type`, `title`, `body`, `link`, `entityType`, `entityId`, `requestId`, `count`, `read`, `readAt`, `createdAt`, `updatedAt`) |
| `notificationDeliveries/{id}` | One notification on one outside channel: status, attempts, next try, last error; never the address |
| `adminAuditLog/{id}` | What an administrator did: `actorId`, `action`, the record, `reason`, `changes` (before and after), `at` — see Admin panel |
| `rateLimits/{action}_{uid}` | Counters for messages, reports, completion requests and support cases |

Security Rules: `firestore.rules` and `storage.rules`. Full field-level types: `src/lib/firestore/models.ts`.

### Service requests

| Path | Fields | Who can read (from a browser) |
|---|---|---|
| `serviceRequests/{id}` | `customerId`, `mode` (`urgent` · `quote_visit` · `quote_online`), `status` (`open` · `assigned` · `cancelled` · `expired`), `categoryId`, `serviceId`, `catalogue` (category/service/subcategory names at submission), `addressId`, `city`, `district`, `title`, `description`, `urgency`, `preferredSchedule` (`asap` · `flexible` · `scheduled` + date & time slot, Asia/Colombo), `measurements`, `attachments[]`, `selectedTechnicianId`, `acceptedQuotationId`, `bookingId`, `offerCount`, `quotationCount`, `cancellation`, `expiresAt`, `createdAt`, `updatedAt` | Owner, the assigned technician; while `open`, approved and active technicians covering its category and district |
| `…/private/details` | `address` (full snapshot of the saved address), `accessInstructions` | Owner, assigned technician |
| `…/history/{eventId}` | Append-only audit log: `from`, `to`, `actorId`, `actorRole`, `note`, `at` | Owner, assigned technician |

- **Writes are server-only.** Customers create and cancel requests through Server Actions; rules deny
  every client write, so nobody can set a status or assign a technician from the browser.
- **IDs and timestamps** are generated on the server. The document id is derived from the customer's uid
  and a per-submission key, so double-clicks and retries resolve to the same request.
- **Address snapshot:** the chosen address is copied into `private/details`, so later edits to (or
  deletion of) the saved address never change the request.
- **Money** is stored as whole LKR integers (`Lkr`) on offers, quotations, bookings and payments, never as floats or cents.
- **Attachments** (up to 6: photos ≤ 10 MB; up to 2 videos ≤ 50 MB / 60 s) upload to the customer's
  draft folder `requestMedia/{uid}/{submissionKey}/`. On submission the server re-reads each file's
  real type and size, then copies it to the server-owned `serviceRequests/{id}/media/` and deletes the draft.
- Customers may have at most 10 open requests. `expiresAt` is 24 h for urgent requests and 7 days for
  quotes. An overdue open request is marked `expired` (with a `system` history event) the next time it
  is opened or a technician tries to accept it, and it is hidden from technicians immediately.

### Get Help Now

**Status model.** The request covers the time before a technician accepts; the booking covers the job.

| Stage | Where | Status | Who moves it on |
|---|---|---|---|
| Submitted / awaiting technician | request | `open` | a technician accepts (first wins) · customer cancels · `expired` by the system |
| Technician assigned | booking | `technician_assigned` | customer confirms the visit after seeing the inspection fee + ETA |
| Visit scheduled | booking | `visit_scheduled` | technician: "I'm on my way" → `en_route` |
| Inspecting | booking | `en_route` → `inspecting` | technician arrives, then sends findings + itemized quotation |
| Awaiting customer approval | booking | `awaiting_customer_approval` | customer approves → `confirmed` · asks for a revision → `quote_rejected` · rejects → `cancelled` |
| Revision requested | booking | `quote_rejected` | technician sends a revision (max 3 versions) · either side cancels |
| Confirmed job | booking | `confirmed` | technician starts work → `work_in_progress` |
| Completion to confirm | booking | `work_in_progress` → `completion_requested` | technician asks; the customer confirms or reports a problem |
| Problem reported | booking | `completion_requested` → `completion_disputed` | customer; the technician puts it right and asks again |
| Completed | booking | `completed` | customer confirms, or an administrator decides — never the technician |
| Cancelled | booking (+ request) | `cancelled` | see below |

The request mirrors the booking's status in `bookingStatus` for lists. Transitions live in
`src/features/bookings/state-machine.ts`; clients only send named steps (`confirm_visit`,
`start_travel`, `arrive`, `start_work`), never a status. Finishing a job has its own actions: see
[Job completion, reviews and support](#job-completion-reviews-and-support).

**Who may cancel when**

| Booking status | Customer | Technician | Admin |
|---|---|---|---|
| assigned · visit scheduled · en route | ✓ | ✓ — request **reopens** for other technicians (or expires if overdue) | ✓ |
| inspecting | ✓ fee due | ✓ fee waived | ✓ |
| awaiting approval | ✓ fee due (quotation withdrawn) | — | ✓ |
| quote rejected | ✓ fee due | ✓ fee due | ✓ |
| confirmed | ✓ fee due | — | ✓ |
| work in progress | — | — | ✓ |
| completion to confirm · problem reported | — | — | ✓ |

"Fee due" applies only when the agreed inspection fee is above 0; it is recorded on the booking's
`cancellation`. Admin cancellations never set a fee. Every cancellation needs a reason.

**Safety rules**

- **One winner:** accepting runs in a Firestore transaction that re-reads the request. Concurrent
  acceptances serialise; only the first sees `open`, the rest are told another technician accepted.
- **Real availability:** a technician can accept only if their stored profile is `approved`, `active`,
  `availability: "online"` and covers the request's category (and specific service, if they narrowed
  it) and district — checked inside the transaction. Customers are shown the actual count of such
  technicians online, never an estimate.
- **One urgent job at a time:** a technician already assigned, travelling to or inspecting an urgent
  job can't accept another until it reaches a quotation or is cancelled. The check runs in the
  acceptance transaction, which also writes the technician's profile, so two simultaneous
  acceptances by the same technician can't both succeed.
- **No unapproved work:** `work_in_progress` is reachable only from `confirmed`, which only the
  customer can set by approving a quotation.
- **Money:** whole LKR integers (`Lkr`). The inspection fee is set when accepting and shown before the
  customer confirms the visit. Quotation totals (labour, materials, additional, inspection fee, total)
  are computed on the server from the line items.
- **Retries:** accepting again returns the same booking; a repeated step or decision is a no-op;
  quotations use a per-submission key, so a retried submit can't add a version.
- **Audit:** every request and booking change appends `{from, to, actorId, actorRole, note, at}` to
  `history` / `statusHistory` with a server timestamp.
- **Privacy:** technicians see only the area and description before accepting. The address snapshot,
  access instructions, contact number and media are readable only by the assigned technician.

### Get a Quote

Both options reuse the request form (with optional **site details** that quoting technicians can see)
and the booking lifecycle above. Only approved, active technicians covering the request's category
and district can respond; unlike Get Help Now, they don't need to be online.

**Technician Visit (`quote_visit`)**

1. Technicians send an offer: a **visit fee** (visit and inspection only, whole LKR, 0 = free;
   pre-filled from their usual fee) and up to 3 visit times within 30 days. Each time must fall on a
   working day, overlap their working hours, avoid their days off and not clash with a visit already
   booked. They can update the offer while pending, or withdraw it.
2. The customer compares offers (cheapest first) with each technician's profile, verification, rating,
   fee and times, messages them if needed, picks a time and confirms.
3. Selection runs in one transaction: the request must still be open, the offer still pending and the
   technician still eligible and free at that time. It reserves the slot in
   `technicians/{uid}/calendar/{date}_{timeSlot}` — two customers picking the same technician and
   time at once conflict on that document, so only one booking succeeds — creates the booking at
   `visit_scheduled` (the visit and fee are confirmed), marks every other offer `not_selected`, and
   creates the payment record. Cancelling the booking frees the slot.
4. Then as Get Help Now: travel → inspect → itemized final quotation → approve / request revision /
   reject → `confirmed` → work. Paid work can't start before approval.

**Quote Online (`quote_online`)**

1. Technicians send sealed quotations — other technicians can never read them (Security Rules and
   server) — with labour, materials and additional lines, estimated hours, exclusions, assumptions and
   a validity period (1–30 days). A new version supersedes their pending one (max 3).
2. The customer compares quotations (cheapest first) with profiles, ratings, timelines and scope, and
   can message each technician.
3. Selecting one runs in one transaction: request open, quotation pending and unexpired, technician
   still eligible. The quotation becomes `accepted`, the others `not_selected`, and a booking is
   created already `confirmed` at that price, with its payment record.
4. The technician travels (`confirmed` → `en_route` → on site). If the site matches, they start work.

**Price change policy (all options)**

- Once a quotation is accepted, any change is a **new revised quotation** linked to it
  (`revisionOfQuotationId`) with a required **reason** and stored **itemized differences**
  (added / removed / changed lines and the total change).
- Submitting it pauses the job at `awaiting_customer_approval` — even mid-work — so no extra paid work
  can happen until the customer approves. They can also ask for another revision or reject (cancel).
- On approval the previous accepted quotation becomes `superseded` but keeps its `acceptedAt`, prices
  and lines; nothing is overwritten. Every version, reason and decision stays in `quotations` and the
  booking's `statusHistory`.

**Quotation statuses:** `submitted` → `accepted` · `revision_requested` · `rejected` · `not_selected` ·
`withdrawn` · `superseded` · `expired` (past `validUntil`; on-site quotations are valid for 7 days).
An expired quotation can't be selected or approved; an expired on-site quotation sends the job back
to `quote_rejected` for a revision.

**Fees and payments.** Visit/inspection fees are always stored and shown apart from repair charges
(labour + materials + additional). `payments/{bookingId}` holds `visitFeeLkr`, `repairChargesLkr`,
`totalDueLkr` and `status`, updated in the same transaction as the booking. How they are paid is under
[Payments](#payments).

**Withdrawal before arrival.** If the chosen technician withdraws before arriving, the request reopens
and the other technicians' `not_selected` offers or unexpired quotations become selectable again.

### Technician workspace

**Routes** (role `technician` only — checked in `src/proxy.ts` and again by every page and Server Action):
`/technician/dashboard`, `/technician/requests`, `/technician/jobs`, `/technician/calendar`,
`/technician/profile`, `/technician/notifications`, `/technician/settings`. Applicants keep the
customer role and use `/technician/register` and `/technician/application`.

**Account states**

| State | Stored as | Can do |
|---|---|---|
| Applicant — pending, under review, documents requested, not approved | `technicianApplications/{uid}.applicationStatus`; no `technicians/{uid}` | See their application; edit and resubmit when documents are requested or after rejection. No requests, jobs or workspace. |
| Approved | `technicians/{uid}.verificationStatus: "approved"`, `accountStatus: "active"` | Everything below |
| Suspended by an admin | `verificationStatus: "suspended"`, `suspension {reason, at, by}` | Read their profile, settings and notifications, edit their profile, and cancel jobs they hold. Can't see requests, go online, accept, offer, quote or move a job forward. |

Application decisions follow `src/features/technicians/types.ts`: `pending` → `under_review` ·
`info_requested` · `approved` · `rejected`; `info_requested` / `rejected` → `pending` when the
applicant resubmits. Only admins decide, never on their own application. A suspended login account
(`accountStatus: "suspended"`) can't sign in at all.

**Profile fields** (`technicians/{uid}`, all written by Server Actions only)

- *Technician-editable, per section:* `displayName`, `phoneNumber` (unique via `phoneIndex`), photo;
  `bio`, `yearsOfExperience`, `district`, `city`, `languages`, `skills`; `categoryIds`,
  `servicesByCategory` (specific services per category — none listed means the whole category),
  `serviceDistricts`, `travelRadiusKm`, `baseVisitFeeLkr`; `qualifications`, `certifications[]`
  (name, issuer, year), `documentPaths` (private, max 10); `workingDays`, `workingHours {start, end}`,
  `unavailableDates` (days off).
- *Admin only:* `verificationStatus`, `suspension`, `approvedAt`, `approvedBy`.
- *Server only:* `availability`, `ratingAverage`, `ratingCount`, `ratingCounts`, `completedJobs`, `lastUrgentAcceptedAt`.

The **completion indicator** is an eight-item checklist (photo, mobile, biography, experience and
town, languages, services and districts, working hours, credentials), each linking to where it's fixed.

**Request eligibility.** A technician sees and can respond to a request only if their account is
approved and active, their categories (and specific services) and districts cover it, and it isn't
their own, expired or declined. Get Help Now also needs them online and not on another urgent job;
visit times must fit their schedule and calendar. Every one of these is re-checked on the server
inside the transaction that acts on it, and suspension takes effect on the technician's next action.
Before assignment a technician sees the area, description and site details — plus the photos and
videos of a Get a Quote request, through short-lived links signed only for active accounts — but
never the customer's name, phone, address or access instructions (Security Rules deny
`private/details`; Get Help Now media is for the assigned technician only).

Technicians' notifications are described under [Notifications and messages](#notifications-and-messages).

### Payments

PayHere's hosted checkout is the online provider. **Real payments are off and locked** until the
go-live checklist below is finished.

**What the customer pays, and when**

| Payment | Payable | Amount |
|---|---|---|
| Visit / inspection fee | Once the inspection is done and a quotation has been sent | The agreed fee |
| Final balance | When the job is completed (or cancelled with a fee due) | What's owed less everything already paid |

No deposit is taken. The booking page shows the full LKR breakdown before the Pay button. Customers can
still pay **cash**: the technician reports it, and it counts only once the customer confirms.

**How an online payment is confirmed**

1. The server works out the amount from the job's record. The browser's figure is only compared with
   it; a mismatch is refused.
2. The server creates `paymentAttempts/{orderId}` (`pending`) and signs the order. The browser posts it
   to PayHere, where the card is entered. Card details never reach this app, and the masked card fields
   in PayHere's callback are dropped before anything is logged or stored.
3. PayHere calls `POST /api/payments/payhere/notify`. The server checks the signature, order, amount,
   currency, merchant and environment, then updates the attempt, the job and the ledger in one transaction.
4. The return page shows only the saved status. Coming back from PayHere never marks anything paid.

Each distinct message is recorded once in `paymentEvents`, so repeats have no effect. If a callback goes
missing and API keys are set, the return page asks PayHere's status API, and the answer passes the same
checks. A wrong amount, a second charge on one order, an overpayment or a chargeback is flagged under
**Admin → Payments → Needs attention**.

| Record | Statuses |
|---|---|
| Job account (`payments`) | `awaiting_completion` · `due` · `paid` · `refund_due` · `void` |
| Online payment (`paymentAttempts`) | `pending` · `successful` · `failed` · `cancelled` · `partially_refunded` · `refunded` · `charged_back` |
| Refund (`refunds`) | `requested` · `processing` · `needs_review` · `completed` · `failed` · `rejected` |

`payments/{bookingId}/ledger` is the transaction history. The app only adds entries, and Security Rules
refuse every client write to payment data, including an administrator's.

**Refunds.** Customers can ask; only administrators can issue one, with a reason, up to what was paid.
The amount is reserved before PayHere is called, so two administrators can't refund the same money. If
PayHere's answer is unclear, the refund waits as `needs_review` and is never retried automatically: check
PayHere's dashboard, then record the result. Without API keys, and for payments not made by card, make the
refund in PayHere's dashboard and record its reference. Cancelling a job never refunds by itself; money
paid above what is still due shows as **Refund owed**. Refunds and price reductions decided in a support case
are linked to it: see [Job completion, reviews and support](#job-completion-reviews-and-support).

**Technician earnings.** Money collected is shown as *pending settlement*, never as earnings, until an
administrator records the payout and its reference. A job can't be settled while a support case about it is
open. The app doesn't send bank transfers. The 10% commission
(`PLATFORM_COMMISSION_PERCENT`) applies to everything collected for the job, cash included; for cash jobs the technician owes the
commission. PayHere's own fees are not deducted from the technician's share.

**Modes** (`PAYMENTS_MODE`)

| Mode | Behaviour |
|---|---|
| `off` | Default. Cash only. |
| `test` | Built-in simulator for development; a production build refuses it. No PayHere account needed. |
| `sandbox` | PayHere's sandbox, with sandbox credentials and a public `https` address. |
| `live` | Real money. Stays disabled until every item listed at the top of **Admin → Payments** is resolved. |

Test and sandbox money is labelled everywhere and never counts towards a live job. Use a separate
Firebase project for sandbox testing all the same, so test jobs and notifications stay out of real data.

#### PayHere setup (manual)

Do this first on a [sandbox account](https://sandbox.payhere.lk), then again on the live account.

1. **Integrations → Add Domain/App**: add the site's domain and wait for approval (up to 24 hours).
   Copy the **Merchant ID** and that domain's **Merchant Secret**.
2. Set `PAYMENTS_MODE=sandbox`, `PAYHERE_MERCHANT_ID`, `PAYHERE_MERCHANT_SECRET` and `PAYMENTS_PUBLIC_URL`.
3. **Webhook:** nothing to register. The app sends its callback address,
   `<PAYMENTS_PUBLIC_URL>/api/payments/payhere/notify`, with every order. It must be reachable from the
   internet without a login, password page or firewall challenge. PayHere can't reach `localhost`, so a
   payment started on your computer is confirmed through the deployed site, which needs the **same PayHere
   settings** and the same Firebase project. Before a checkout opens, the app asks that address whether it could
   record a payment. If it can't and lookups (step 4) aren't set up either, nobody is sent to pay.
4. *Refunds and status lookups:* **Settings → API Keys**, create a key with the *Automated Charging API*
   permission, then set `PAYHERE_APP_ID` and `PAYHERE_APP_SECRET`. The key's domain is `*` in the sandbox and the
   site's own domain on the live account. With it the app finds payments whose confirmation never arrived, also from
   `localhost`. Live API calls also need your server's IP address whitelisted by PayHere support, so the host needs
   a fixed outgoing IP.
5. Restart or redeploy. **Admin → Payments** shows the mode, anything still missing, and whether confirmations arrive.

After paying, customers return to `APP_PUBLIC_URL`, or to `PAYMENTS_PUBLIC_URL` if that isn't set.

PayHere's documentation: [checkout](https://support.payhere.lk/api-&-mobile-sdk/checkout-api) ·
[refunds](https://support.payhere.lk/api-&-mobile-sdk/refund-api) ·
[status lookup](https://support.payhere.lk/api-&-mobile-sdk/retrieval-api) ·
[sandbox testing](https://support.payhere.lk/sandbox-and-testing) · [plans](https://www.payhere.lk/fees/).

#### Go-live checklist

- [ ] PayHere has confirmed **in writing** that it accepts a marketplace that collects for technicians. Its
      [terms](https://www.payhere.lk/legal/) prohibit "aggregation type services".
- [ ] The live merchant account and domain are approved, and the plan allows your largest payment
      (`PAYMENTS_MAX_ONLINE_LKR`; plans differ in their limit per payment and in API access).
- [ ] `PLATFORM_COMMISSION_PERCENT=10` is set on the host, how soon technicians are paid is decided, and the
      terms page states the commission, payout and refund rules.
- [ ] Rules and indexes are deployed: `firebase deploy --only firestore:rules,firestore:indexes,storage`.
- [ ] On the deployed site with sandbox credentials: one successful payment, one declined, one abandoned,
      and one full and one partial refund. Each shows the expected messages in **Admin → Payments → the job**.
- [ ] The open items under [Still open](#still-open) have been read and decided.
- [ ] Live credentials are in the host's secret settings, not in the repository.
- [ ] Only then set `PAYMENTS_LIVE_VERIFIED_MERCHANT_ID` to the live merchant ID, make one small real
      payment and refund it.

### Discovery and booking management

**Routes.** Customers: `/customer/technicians` (directory), `/customer/technicians/{uid}` (profile),
`/customer/technicians/compare?id=…&id=…`, `/customer/bookings`, `/customer/bookings/{id}`,
`/customer/notifications`, and the request page `/customer/requests/{id}`. Technicians:
`/technician/requests` (work queue), `/technician/jobs` and `/technician/jobs/{id}`. Admins:
`/admin/requests`, `/admin/requests/{id}`, `/admin/jobs`, `/admin/jobs/{id}`.

**Directory.** Only technicians whose profile is `approved` and whose account is `active` are listed;
a suspension removes them immediately. Customers see the public fields only — name, photo, biography,
experience, home town and district, languages, skills, services, districts served, travel radius,
usual visit fee, qualifications, certifications, working days and hours, the online switch, ratings
and completed jobs. Phone, email, documents and admin fields are never included
(`src/features/technicians/server/directory.ts`). Nothing is estimated: "online" is the technician's
own switch, "works on this date" comes from their working days and days off (no schedule means not
shown as available), ratings come from `reviews` left after completed bookings ("No reviews yet"
until then), and the actual price is always the one in an offer or quotation. Customers still book
by sending a request; the directory and comparison help them choose among the technicians who reply.

**Work queue.** `/technician/requests` lists open requests the technician is eligible for (see
Request eligibility), newest first, filtered by type, category, service, district, urgency and timing.
Filters can only narrow what they cover — a district or category outside their profile is ignored.

**Requests to move a visit** (`bookings/{id}/reschedules/{id}`: `requestedBy`, `requesterId`, `from`,
`to`, `reason`, `status`, `responseNote`, `decidedBy`, `decidedAt`). Either party may ask, with a
reason, while the visit is booked but the technician hasn't set off: a Technician Visit at
`visit_scheduled`, or a Quote Online job at `confirmed`. Get Help Now jobs run on an arrival estimate
and are cancelled instead. Only one request can be pending (`booking.pendingRescheduleId`), at most
five per booking, and only the other party can approve or decline; the requester can withdraw.
A time that has already passed can't be requested or approved.
Approval moves `scheduledVisit` and the technician's calendar slot in one transaction — the new slot
document is created with a conflict check, so two jobs can never take the same technician slot. A
pending request closes automatically (`closed`) when the job moves on or is cancelled. Statuses:
`pending` → `approved` · `declined` · `withdrawn` · `closed`. Admins can see these but not act on them.

**Customer updates.** The request page shows the notifications about that request, matched by
`requestId` — see [Notifications and messages](#notifications-and-messages).

**Admin oversight.** Requests and jobs are paginated with status tabs (counted with aggregation
queries), filters by type, district and category, and a search. A search that is an exact request or
job id opens that record; otherwise every word must appear in the title, service, area, or customer
or technician name. The admin request page shows the private address, the customer's contact details,
the status history, every visit offer (in any state) and every quotation version. Admin queries check
the caller's role themselves (`src/features/admin/server/actor.ts`), not just the page.

**Pagination.** Lists use cursor pagination (`?after=…&trail=…`, `src/lib/pagination.ts`), 20 per page.
Filters Firestore can't express are applied while scanning a bounded number of records; when the scan
stops early, the list says so and offers "Keep looking" instead of implying there are no more.
Composite indexes for these queries are in `firestore.indexes.json` (`firebase deploy --only
firestore:indexes`); the emulator doesn't need them.

### Notifications and messages

**Routes.** `/customer/notifications`, `/technician/notifications` and `/admin/notifications` for the signed-in
person's own notifications; `/admin/reports` and `/admin/reports/{id}` for reported conversations;
`/admin/delivery` for email.

**What people are told about**

| Who | Updates |
|---|---|
| Customer | Request received; technician accepted; visit offers and changes to them; quotations and revisions; visit booked, moved or asked to move; each job step; completion to confirm; cancellations; payments, failed payments and refunds; replies and outcomes on support cases; their review taken down or put back; the outcome of a report |
| Technician | Offer or quotation chosen or not; quotation approved, sent back, rejected or expired; visit changes; completion confirmed or a problem reported; new reviews; cancellations; payments and settlements; application received and decided; suspension and reinstatement |
| Administrator | New applications, payments needing attention, refund requests, reported conversations and reviews, support cases, completion disputes and completion requests nobody answered |

**No duplicates.** A notification is written in the same transaction as its event, so a retried action can't
add a second one. Events that can arrive more than once (PayHere callbacks, admin alerts) use a fixed id made
from the event, so each reaches a person once. Repeating topics, such as several messages in one conversation,
update one notification with a count.

**Live updates.** Each signed-in tab keeps one Firestore listener, on that person's own unread notifications.
It drives the count and pop-ups and refreshes the open page. An open conversation adds a second listener, which
stops when the conversation is closed or scrolled away.

**Messages**

- Only the customer and that technician can read a conversation, and only the server can write one.
- They can write while the technician's offer or quotation stands or the job is active, and for 14 days after
  the job ends. A suspended technician can't write.
- Up to 2,000 characters and 3 files (JPG, PNG, WebP or PDF, 10 MB each). The server checks each file's
  contents, not just its name, and files are served through
  `/api/messages/{conversationId}/{messageId}/{index}`, which checks access every time.
- Each person can send 15 messages a minute and 300 a day, and 10 reports a day.
- **Block** stops messages both ways between two people, in all their conversations. The job itself carries
  on, and the other person isn't told who blocked.
- **Report** sends the conversation to the administrators. An administrator can open a conversation **only
  after it has been reported**, each opening is recorded in `conversationAccessLog`, and administrators can't
  write in it. They can stop messages in that conversation or close the report; the person who reported is told.

#### Email and other channels

Notifications always appear in the app. Email is optional and off until every setting is present; nothing is
queued or sent before that.

Every email shares one layout in the site's colours (`renderLayout` in `src/features/notifications/email.ts`), with the
drawn header inside the message, so nothing is loaded from the internet. **Verification and password reset emails** use it
too, and link to this site's `/auth/action`. They are sent directly, never stored, and limited per account, inbox and
network address. While email is off, or if the mail server refuses one, Firebase sends its own plain version instead. Set
**Firebase → Project settings → Public-facing name** to "Handy Ceylon", because that version shows it.

1. Choose a mail provider that offers **SMTP**, and verify your sending domain with it (it will ask for SPF
   and DKIM DNS records). Without this, messages are likely to be refused or marked as spam.
   *For testing without a domain*, a Gmail account works: turn on 2-Step Verification, create an
   [app password](https://myaccount.google.com/apppasswords), and use `smtp.gmail.com`, port `465`, that address as
   `SMTP_USER` and in `EMAIL_FROM`, and the app password as `SMTP_PASSWORD`. Gmail limits how many it sends a day.
2. Set these on the server (`.env.local`, or your host's secret settings), then restart:

   ```bash
   EMAIL_PROVIDER=smtp
   SMTP_HOST=            # from your provider
   SMTP_PORT=587         # 587 (STARTTLS) or 465 (TLS); unencrypted sending is refused
   SMTP_USER=
   SMTP_PASSWORD=
   EMAIL_FROM="Handy Ceylon <no-reply@your-domain>"
   APP_PUBLIC_URL=https://your-domain
   ```
3. Open **Admin → Email delivery**. It lists anything missing. Use **Send a test email to me**.
4. *Recommended:* set `CRON_SECRET` to a random value of 32 characters or more (`openssl rand -hex 32`) and have a
   scheduler call `/api/notifications/deliver` every few minutes, by GET or POST, with the header
   `Authorization: Bearer <CRON_SECRET>`. Without it, retries happen only while people are using the site. The same
   call sends the reminders about unanswered completion requests, **even if email is off**; without a scheduler
   those reminders aren't sent.

**Who gets email.** Only addresses verified in Firebase Auth, and never disabled accounts. Accounts with only a mobile number get
in-app notifications. Chat messages, offer edits and minor job steps stay in the app.

**What the statuses mean.** *Accepted by provider* means the mail server took the message, not that it reached
an inbox. *Failed* means it was refused, or that all 6 tries, spread over nearly 11 hours, failed; an administrator can use **Try
again**. *Not sent* means it was never handed over, for example because there is no verified address or it was more than 24 hours
late. If the server stops in the middle of sending, the message is tried again, so in rare cases someone may
get the same email twice.

**SMS, WhatsApp and push** each have their own switch but no provider yet, so leave them empty; naming one shows
as a problem on the admin page and sends nothing. To add one, implement `ChannelProvider`
(`src/features/notifications/server/channels/types.ts`), register it in `channels/index.ts`, and add its settings
to `src/config/messaging.server.ts`.

### Job completion, reviews and support

**Routes.** Completion is on the job pages (`/customer/bookings/{id}`, `/technician/jobs/{id}`, `/admin/jobs/{id}`).
Reviews: `/customer/bookings/{id}`, `/customer/technicians/{uid}`, `/technician/reviews`, `/admin/reviews`.
Support: `/customer/support`, `/customer/support/{id}`, `/admin/support`,
`/admin/support/{id}`.

**Completion rules**

1. The booked technician asks for completion while the job is in progress, with notes (10–2,000 characters) and up
   to 4 before and 4 after photos. The request records the accepted quotation and price at that moment.
   Quotations themselves are never changed.
2. The customer **confirms**, or **reports a problem**. The technician can take the request back to carry on working.
3. Only the customer's confirmation, or an administrator's decision with an explanation, completes the job. Only
   then does the balance become due and the job count for the technician.
4. **Nothing is completed automatically.** If the customer doesn't answer, they are reminded once after 2 days and
   administrators are told once after 5 (both need the scheduler).

**When the customer disagrees**, the job becomes `completion_disputed` and a support case opens that the customer,
the technician and administrators all see. The technician puts it right and asks again, the customer confirms after
all, or an administrator decides: complete, back to work, or cancel. Further problems on the same job continue the
same case. The case closes when the job is confirmed, decided complete or cancelled. No money moves by itself.

**Reviews**

- Only the customer of a `completed` booking can write one, within 90 days, once. The review's id is the booking's id,
  so a second one can't exist.
- A whole number of stars from 1 to 5 and up to 1,000 characters (optional). The customer can change it twice within
  14 days; every version is kept.
- `ratingCounts`, `ratingCount` and `ratingAverage` on the technician change in the same transaction as the review and
  are worked out from published reviews. No action accepts an average.
- Profiles show the customer's first name, the service and the date. Technicians can't edit or remove reviews. They
  can report one about themselves, and customers can report any review.
- Administrators can take a review down, put it back or keep it, always with a reason. They can't change its words or
  stars. A review that has been taken down doesn't count towards the rating and can't be replaced.

**Support cases**

- A customer reports an issue about one of their own bookings: a category, a description and up to 5 files (JPG,
  PNG, WebP or PDF). The technician isn't told and can't see it.
- Statuses: `open` → `investigating` ⇄ `waiting_for_customer` → `resolved`, and administrators can reopen a case. Every
  step is stored with who did it and when, including the time it was resolved.
- Internal notes are stored in a separate collection (`internal`) that customer and technician pages never read.
- Limits: 5 new cases a day; 5 replies a minute and 50 a day.

**Refunds and price reductions**

- Opening a case never refunds anything. An administrator decides on the job's payment page, opened from the case.
- **Refund**: the same process as in [Payments](#payments). A case can be closed as *Refunded* only after a linked refund is
  confirmed by PayHere, or recorded with PayHere's reference, and can't be closed while one is unconfirmed.
- **Price reduction**: lowers the unpaid balance of a finished job and is recorded in the transaction history. Money
  already paid can only go back as a refund.

**Files.** Photos and documents are uploaded to `evidenceDrafts/{uid}/…`, checked by content, and moved to
`completionMedia/` or `supportMedia/`, which no browser can read. They are opened through `/api/bookings/…` and
`/api/support/…`, which check who is asking every time.

### Admin panel

**Routes.** `/admin/dashboard`, `/admin/technician-applications`, `/admin/technicians`, `/admin/customers`,
`/admin/requests`, `/admin/jobs`, `/admin/payments`, `/admin/finance`, `/admin/support`, `/admin/reviews`,
`/admin/reports`, `/admin/delivery`, `/admin/catalogue`, `/admin/audit`, most with a page per record. APIs:
`POST /api/admin/reports/{transactions|refunds|settlements}` and
`GET /api/admin/technicians/{uid}/documents/{file}`.

**Access.** Every page, action and API checks for the administrator role on the server, and the functions behind them
check the caller again.

**Dashboard and dates.** Days are Sri Lankan calendar days and the last day is included in full. Choose a preset or up to
a year. Sections load and fail separately.

| Figure | How it is counted |
|---|---|
| Customers, approved technicians | Accounts now (technicians: approved and not suspended), plus how many joined or were approved in the dates |
| Applications to decide | New and under review, now |
| Service requests | Created in the dates, by where they stand now and by booking method. Unanswered requests past their deadline count as expired |
| Bookings | Active: not completed or cancelled, now. Started, completed, cancelled: by the date it happened |
| Quotations | Sent, accepted and rejected: by the date it happened. Awaiting a decision: still valid, now |
| Online checkouts | Opened in the dates, by status now. Cash isn't included |
| Unresolved cases, recent activity | Now, whatever the dates |

**Finance.** All money figures come from the append-only transaction history and the settlements:

- **Gross customer payments** = confirmed online payments + cash the customer confirmed.
- **Net customer payments** = gross − refunds confirmed as made − payments reversed by the bank.
- **Platform revenue** = commission on jobs *settled* in the dates. **Technician earnings** = the rest of what was collected
  for those jobs. Before a job is settled its money is nobody's earnings, and the page says how much is waiting.
- Money returned after a job was settled is shown separately. It isn't taken off the commission recorded at settlement.
- Profit is never shown: payment fees, salaries, tax and other costs aren't recorded in this app.
- Test and sandbox money never counts when payments are live, and the page and file names say when it isn't real money.
- More than 5,000 records between the dates is refused with a request for shorter dates, so a total is never partial.

**CSV exports** need a reason, are recorded before the file is sent, and contain customer IDs instead of names or contact
details. Cells that a spreadsheet would run as a formula are marked as text.

**Private information.** Lists and pages show masked email addresses and mobile numbers, and no street addresses.
Choosing a reason shows them once, and records it. Certificates and identity documents open one at a time through the
app, which records each opening. Searching by a full email address or number still works.

**Service catalogue.** New entries start hidden. Hiding a category, subcategory or service needs a reason, and a
confirmation if open requests or jobs in progress use it. Those carry on and keep the name they were made with. Nothing is
deleted, and web addresses and IDs never change.

**Audit log.** An entry is saved in the same transaction as the action, so neither exists without the other. It covers
application decisions, suspensions, cancellations, completion decisions, refunds, price reductions, settlements, support,
reviews, message reports, catalogue changes, private details opened, exports and admin access. Nothing in the app edits or
deletes entries, and no browser can read or write them. It starts with Phase 12: earlier decisions aren't in it. Anyone with
direct access to the Firebase project can still change the database, so keep that access to a few people.

**Not included:** different levels of administrator (every administrator can do everything) and suspending customers.

### Phone apps

The customer app and the technician app (their own repositories, Flutter) use this website as their server, so prices, commission,
approvals and payments follow one set of rules. Administrators work on the website only.

| Address | What it does |
|---|---|
| `POST /api/apps/v1/actions/{name}` | Runs one Server Action with the JSON body as its input |
| `GET /api/apps/v1/screens/{name}` | Reads what one screen shows |

- **Who is asking:** each request carries the person's Firebase ID token (`Authorization: Bearer …`), checked on every request, including
  for revoked sign-ins and suspended accounts. Cookies are ignored there, so another website can't make a visitor's browser use it.
- **What is open:** only what is listed in `src/features/apps/server/actions.ts` and `screens.ts`, each with the roles that may use it.
  Nothing for administrators is listed. Every action and read still makes its own checks, as it does for the website.
- **Answers** are `{ ok: true, data }` or `{ ok: false, error, fieldErrors?, code? }`, in the language of the `Accept-Language` header.
- Photos and files go straight to Cloud Storage under the same Storage Rules. Files shown in messages, support cases and completed
  jobs open at the same addresses as on the website, with the token instead of the cookie.
- The apps already on people's phones keep calling these addresses: add to an answer freely, but don't rename or remove anything in `v1`.
- The list of conversations uses an index in `firestore.indexes.json`: run `firebase deploy --only firestore:indexes` once.

## Security model

No set of checks makes an application certainly secure. This is what is in place and tested; [Still open](#still-open) lists
what isn't, and what needs a person to decide or verify.

**Who may do what**

- The server decides roles from the role collections on every page and every action; the browser's claims are only used
  by Security Rules. `src/proxy.ts` picks the language and saves a page load for people who aren't logged in: it protects nothing by itself.
- All writes go through Server Actions using the Admin SDK, which **bypasses Security Rules**. So each one checks the
  session, role, ownership and state itself, validates its input with Zod, and takes user ids from the session only.
  `tests/integration/server-actions.test.ts` lists who may call every action, and fails when a new one isn't listed.
- Every page under `/admin`, `/customer` and `/technician` calls `requireRole` itself. `src/app/access.test.ts` fails
  when a page or API route is added without its check.
- Sessions are `httpOnly`, `Secure` (production), `SameSite=Lax` cookies checked against Firebase on each request, so
  disabling a login or revoking its sessions works at once. Suspended technicians can log in and read why, but not work.
- Verified email values always come from Firebase Auth, never from form input. A mobile number typed on the sign-up form
  is **not** verified; one used to log in by SMS is.
- An account can never change its own role, verification status, ratings or job counts: each form's action accepts only that
  form's fields. Administrators can't approve their own application, and only `npm run admin:grant` creates administrators.

**What a browser can read directly**

Rules deny everything that isn't named, and every client write to Firestore. Pages get the rest from the server.

| Data | Readable by |
|---|---|
| Own account, addresses, application, notifications | Their owner |
| Active categories and services; profile photos and category pictures | Everyone |
| Requests | Their customer and the chosen technician; while open, approved, active technicians covering it (Rules read `technicians/{uid}`, not just the claim) |
| Bookings, quotations, moves of a visit, conversations, what a job costs and what was paid (`payments/{bookingId}`) | The two people in the job |
| Checkouts, provider messages, refunds, settlements, the ledger, completion requests, reviews, reports, support cases, audit log, deliveries, rate limits | Nobody: they hold administrators' notes or other people's details |

An administrator's browser has no direct access either: the panel gets data from the server, which masks contact details
and records when they are shown. `tests/rules/default-deny.rules.test.ts` tries every collection in
`src/lib/firestore/collections.ts` as every kind of person.

**Files**

- Uploads go to the uploader's own folder and can't be replaced afterwards. The server then recognises each file by its first
  bytes, whatever its name or declared type says, and copies it to a folder no browser can write to.
- Certificates and identity documents (`technicianDocuments/{uid}/…`) are readable by their owner, and opened by
  administrators through the app, one at a time and recorded. Once an application is sent, its documents can't be removed.
- Files are served with `nosniff` and a policy that stops them running as pages. Only profile photos and category pictures are public.
- Profile photos are cropped in the browser and saved as a new JPG of at most 800×800, so details in the original, such as where it
  was taken, never leave the device. Their owner reopens one for cropping through `/api/profile-photo`. Removing a photo deletes the
  file; people whose technician application is being checked, and technicians, can change theirs but not remove it.

**Requests at the same time, or twice**

Changes run in Firestore transactions that check the current state, and forms carry a submission key, so a double click, a
retry or two people pressing at once has one result. Actions that answer something (an offer, a cash report, a completion
request) send what the person was looking at, and are refused if it has changed since. PayHere's messages are applied once,
however often they arrive, and only if their signature, amount and currency match.

**Response headers**

`src/config/security-headers.ts` sets a Content Security Policy, HSTS (production), and the usual protections against framing and
type guessing. A new browser-side service (Analytics, a map, an error tracker) must be added there first, or browsers will
block it. The policy allows inline scripts, because prerendered pages can't carry a per-visit nonce.

**Emulators**

A production build refuses to build or start with emulator settings for a real project: emulators accept unsigned logins. Only
projects named `demo-…`, which have no real data, may use them.

### Tests

| Suite | What it covers |
|---|---|
| `npm test` | Rules of the business, validation, signatures, headers, page protection, languages and complete translations |
| `npm run test:emulators` | Every workflow and its refusals, simultaneous requests, Security Rules for every collection and folder, who may call each action |
| `npm run test:e2e` | The production build over HTTP: all three booking methods from request to settlement, with a stranger trying each step first; every page and file as every kind of visitor; headers; secrets in the browser's files |

The end-to-end tests empty every setting in your `.env` files and use made-up ones, so they never touch your project or
PayHere. While editing them, `E2E_REUSE_BUILD=1` keeps the build between runs (delete `.next-e2e` when done). They send what
a browser would send, but don't run one: check pages by hand in a browser after changing the Content Security Policy.

### Still open

- **PayHere**: only tested with made-up credentials and signed messages. Follow [PayHere setup](#payhere-setup-manual) and the
  [go-live checklist](#go-live-checklist) with a real sandbox account first.
- **Firebase App Check** isn't set up, so scripts can call Firebase's own sign-in and upload addresses with the public web key.
  Consider it, and reCAPTCHA for sign-in, before launch. In Google Cloud, restrict the web API key to your domain.
- **Administrators** have no second login step. Protect those email accounts, and consider multi-factor sign-in.
- **`CLIENT_IP_HEADER`** depends on your host; until it's right, someone can get around the sign-up limit.
- **Signing out** ends that browser's session. A stolen cookie keeps working until it expires (1 day, or 14 with "remember me")
  or an administrator of the Firebase project revokes the account's sessions.
- **Sign-up** says when an email or mobile number already has an account. It's limited per network address.
- **Profile photos** are public and kept as uploaded, including any location a phone saved in them.
- **Technicians** can add service categories after approval without another review.
- **Requests nobody answers** are only marked expired when someone opens them, and an accepted urgent visit the customer never
  confirms stays open until one of them cancels it.
- **Composite indexes** aren't enforced by the emulators: after deploying, open each list and filter once.
- **Sinhala and Tamil** texts haven't been read by a native speaker yet.
- **Terms and Privacy** are placeholders and need legal review, including how long personal data is kept.
- An independent security review and penetration test are still worthwhile before taking real money.

## Design

Flat brand colours only (no gradients): teal `primary`, orange `urgent`, `navy`, plus `sand`, `clay`,
`leaf` and `sky` swatches for illustrations and tiles (`src/app/globals.css`). Text is set in Sora, with a Noto font for
Sinhala and for Tamil. Illustrations are hand-built SVGs in `src/components/illustrations`. Styles that start with `local:`
apply only in Sinhala and Tamil, whose words are longer. Tables use `as-cards:` styles: where
the columns don't fit beside the side menu, each row becomes a card, so nothing hides off to the side.
