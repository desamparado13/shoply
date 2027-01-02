# Shoply

Shoply is a React + TypeScript dashboard for managing digital products, email templates, inventory credentials, notes, defects, and salary payment intervals.

## Stack

- Vite
- React
- TypeScript
- Supabase Auth
- Supabase Postgres
- Lucide React icons
- Git / GitHub

## Local setup

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and add your Supabase project values:

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Run `supabase/schema.sql` in the Supabase SQL editor to create the Postgres tables, storage buckets, and row-level security policies. After signing in, Products, Product Variations, Email Templates, Accounts & Keys, Notes, Defects, and Salary records are saved to Supabase Postgres. For an existing Shoply database, run `supabase/fix-defects.sql` to add the Defects table and picture storage.

For an existing database, run `supabase/fix-pro-plus-keys.sql` to enable Pro Plus keys in inventory and cut history.

Run `supabase/fix-windows-key-editions.sql` to enable separate Windows Pro and Windows Home inventories. Existing Windows keys remain available under Windows Pro.

## Chatbox

For new and existing databases, run [supabase/fix-chatbox.sql](supabase/fix-chatbox.sql) once in the Supabase SQL editor. It creates the chat history table, restricts access to the signed-in account, and enables Realtime for that table.

Choose Zoshua, Top, or Person 3 each time you open Chatbox. Everyone using the same Shoply login can read the conversation and pick any of the three nicknames. Switch changes the display name for future messages on that device. The latest 50 messages load first. Use **Load older messages** for previous pages. Messages remain available across months.

## Salary

For an existing database, run [supabase/fix-salary.sql](supabase/fix-salary.sql) in the Supabase SQL editor. This adds a private payment rotation for each account and leaves existing troubleshooting data untouched.

Until the table is installed, signed-in changes stay in the current browser. After installing the table, open Salary in that browser first to copy the rotation into an empty account. Signed-out data stays separate in the browser.

Select the highlighted recipient, enter the actual peso amount, and press Enter. Usual amounts are optional. Monthly totals include payments to recipients removed from the rotation. Reset clears the current month's payment totals and starts round 1 with the same recipients. A new calendar month starts fresh using the device's local time.

New recipients have no monthly maximum by default. The starter amounts include monthly limits of ₱25,000 for Owner 1 and ₱12,000 for Owner 2. Use the pencil to set, change or clear a limit. Payments cannot exceed the remaining balance. A recipient at their limit stays visible as **FULL** and is skipped until the maximum is raised or cleared, the month changes or you reset the payments.

### Expenses

After installing the Salary table, run [supabase/fix-salary-expenses.sql](supabase/fix-salary-expenses.sql) for both new and existing projects. Provision each participating account in the private schema with its auth user UUID and a bcrypt hash of its four-digit passcode generated locally. Use a private admin connection and bind the UUID and hash to the parameters below. Keep credentials and hashes out of source control.

```sql
insert into shoply_private.expense_access (user_id, pin_hash)
values ($1, $2);
```

While signed in, use **Add expense** or **+** at any time. Saved items are permanent. **View list** shows the pending balance and itemized paid history. When every eligible recipient is paid, select **Paid** and enter your passcode. This records the pending total once, archives the list, and starts a new round. An empty list can be closed without adding a zero payment. Five wrong codes pause attempts for one minute. Both pending items and paid history survive resets and new months.

Run `node --test tests/salary.test.mjs` with Node 24 to check the payment rotation and totals.

## GitHub

Repository: https://github.com/desamparado13/shoply

## Vercel deployment

Shoply is ready for Vercel as a Vite static app.

Project settings:

- Framework preset: Vite
- Install command: `npm install`
- Build command: `npm run build`
- Output directory: `dist`

Environment variables to add in Vercel for Production, Preview, and Development:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

The committed `vercel.json` includes a fallback rewrite to `index.html`, so the app will keep working if client-side routes are added later.
