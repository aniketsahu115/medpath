# MedPath: medical store and pathology management

One installable web app for a medical store and a pathology lab that keep separate names, bill series, staff and reports but share customers.

Next.js, Tailwind, Supabase (Postgres, Auth, Storage), React-PDF, ExcelJS, WhatsApp Cloud API.

## Run it on this Mac

Needs Node 22+ and a container runtime (`colima start` or Docker Desktop).

```
npm install
npm run db:start               # local Supabase
npm run dev                    # http://localhost:3000
```

Sample logins are `owner@demo.test`, `store@demo.test`, `lab@demo.test` and `doctor@demo.test`. The password is `SETUP_PASSWORD` in `.env.local`.
To start again with fresh sample data: `npm run db:reset && npm run setup -- --sample`.

## Checks

```
npm run typecheck && npm run lint
npm test                       # money, stock, lab and access rules in the database
npm run build && npm run e2e   # full journeys in Chrome, desktop and phone
```

**Tests add records to whichever database they point at.** Never run them against real records. To use a separate copy, set `E2E_URL`, `TEST_DB_URL` and `MAILPIT_URL`.

## Put it on the internet

1. **Supabase:** create a project on the Pro plan in **Mumbai (ap-south-1)**. The region cannot be changed later. In Authentication settings, turn off new sign-ups, set the minimum password length to 10, and set the Site URL to your web address. For "Forgot password", add your own SMTP sender and paste `supabase/templates/recovery.html` into the *Reset password* email template.
2. **Database:** `npx supabase login`, `npx supabase link`, `npx supabase db push`.
3. **Vercel:** import this folder on the Pro plan. Add every variable from `.env.example` except the `SETUP_` ones. `CRON_SECRET` must be a long random value. `vercel.json` already sets the Mumbai region and the nightly backup at 2:00 am IST.
4. **Owner login:** put the production keys and `SETUP_` values in `.env.production.local`, then run `npx tsx --env-file=.env.production.local scripts/setup.ts`. Delete that file afterwards.
5. Sign in, open Settings, and fill in the address, licence and GST details of both units before the first bill.

## Turn on automatic WhatsApp

Manual sharing works without any setup. For automatic sending:

1. Verify the business with Meta and add a dedicated phone number.
2. Create three *utility* templates, each with a **document header**. Body values in order: `invoice_ready` (unit, bill no, amount), `payment_received` (unit, bill no, amount), `report_ready` (unit, booking no).
3. Set the `WHATSAPP_` variables in Vercel, and point Meta's webhook to `https://YOUR-DOMAIN/api/whatsapp/webhook`, subscribed to `messages`.
4. Enter each unit's phone number ID in Settings. Send one test message before relying on it.

## How the important rules work

- Billing, returns, purchases, stock and lab results change only through functions in `supabase/migrations`. Each is a single transaction, and staff cannot write to those tables directly.
- Final bills are never edited: they are returned or cancelled, and the number is kept.
- Stock is counted in single units (tablets). MRP and rates are per pack.
- A wrong purchase is corrected or cancelled with a reason. Stock, cost and profit follow; stock already sold cannot be removed.
- Calculated results (such as LDL) follow the formula on the test. When its condition is not met, staff type the value. The authorised signatory should confirm every formula and range before use.
- The UPI QR only opens the customer's payment app with the amount filled in. Staff must check the money arrived and record it.
- Reminders are never sent automatically, and need the customer's separate consent.
- A signed lab report is a frozen copy. Corrections withdraw it and create a new version.
- PDFs are produced from saved records on request, so there are no separate files to lose or back up.
- Backups: Supabase daily (7 days), a nightly copy in the private `backups` bucket (30 days, same Supabase project), and the owner's download on the Reports page. **Download one monthly and keep it elsewhere.**
