# AMINE COSTUME

## Local preview

Requires Node.js 24+. From this directory, run `npm ci` and `npm run dev`. The server binds to `127.0.0.1:4180`. Open the storefront at `/` and the dashboard at `/admin`.

The first run creates a preview account and prints its temporary password in the terminal. The default preview email is `admin@example.test`. Use **نسيت كلمة السر؟** and open `/_local/mail` to set a new preview password. This inbox is available on loopback only. Set `LOCAL_MAILPIT_URL` to a loopback Mailpit URL to capture recovery emails there instead. The preview account, orders and media live in the ignored `.local/` folder. Preview data and credentials are independent of production.

`npm test` runs the API tests and runs the hosted Postgres migration in a local PGlite database. `npm run test:browser` drives the local app in Chrome. Set `CHROME_EXECUTABLE` if Chrome is installed in a different path, and optionally set `AMINE_HEIC_FIXTURE` to check an actual HEIC photo.

## Future cloud setup

Wait for explicit permission before any cloud setup, push, deployment, upload or real email. This build provides the production integration, and local preview data is disposable. For the approved launch:

1. Create a store-owned Supabase project. Apply the SQL migrations in order and provision Amin's confirmed Auth user with public registration disabled. The seed includes the 21 catalog entries and keeps their existing product IDs. Supabase Storage limits new objects to WebP and 350,000 bytes.
2. Set up custom SMTP in Supabase. If using Resend, verify the owner's sending domain. Configure Supabase's recovery template from `supabase/templates/recovery.html`, six-digit codes, 600-second expiry, and a resend interval of at least 60 seconds. Amin's receiving address can be an existing mailbox. Store the sender credentials in Supabase.
3. Configure a Cloudflare Pages build using Node.js 24, `npm run build`, and output directory `dist`. Configure Turnstile for the production hostname. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL`, `ADMIN_USER_ID`, `TURNSTILE_SITE_KEY`, and `TURNSTILE_SECRET_KEY` in the Pages environment. Keep service credentials in Cloudflare secrets. The Worker checks Turnstile for the order endpoint and validates Supabase Auth on admin requests.
4. After approval, verify the live storefront, image upload and cleanup, one test order, the administrator's access, and authorized delivery of one recovery code. Review storage and bandwidth usage in Supabase after launch.

Hosted password recovery defaults to the Supabase recovery link. Set `AUTH_RECOVERY_METHOD=code` in the hosting environment and redeploy once custom SMTP is configured and the Supabase recovery email displays the six-digit token from the template above.

For the single-admin setup without a sending domain, deploy `scripts/apps-script-recovery.gs` as a Google Apps Script web app that executes as its owner. Set the script property `RECOVERY_RECIPIENT` to the admin inbox and `RECOVERY_RELAY_SECRET` to a randomly generated 32-byte hex key. Authorize MailApp, then set `AUTH_MAIL_RELAY_URL` to the deployment's HTTPS execution URL and `AUTH_MAIL_RELAY_SECRET` to the same hex key in the hosting environment. Save the Supabase HTTP Send Email hook's signing secret as `AUTH_EMAIL_HOOK_SECRET`. Point the hook at `/api/auth/send-email` and enable it together with `AUTH_RECOVERY_METHOD=code` after testing delivery. The hook only handles password recovery for the configured administrator. Disable the hook and unset code mode together to restore link recovery.

The public store shows published products and an order confirmation with a reference and optional WhatsApp follow-up. Customers send WhatsApp messages themselves. Order item names and quantities are recorded when an order is accepted, so later catalog changes preserve the order history. Uploaded photos are processed in the browser and limited on both the API and storage sides. Unused uploaded files older than 24 hours are cleaned on admin sign-in and successful catalog or settings changes. Bundled seed assets are managed with the static build.

## Vercel deployment

The existing Vercel deployment can use the same Supabase and Turnstile environment variables listed above. Until they are configured, the storefront uses the bundled catalog and WhatsApp. The administration and order APIs require the hosted credentials. Production variables belong in the host settings.
