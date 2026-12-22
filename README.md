# EBELTECHS GRAPHIX: website and backend

Node.js backend with no packages to install. Needs **Node 22.13 or newer**.

## Run it on your computer
1. Install Node from nodejs.org.
2. Copy `.env.example` to `.env`. Set `ADMIN_PASSWORD` (12+ characters).
3. Copy your website images into `public/` (see below).
4. In this folder run `npm start`, then open http://localhost:3000
5. Your admin panel is at http://localhost:3000/admin.html (log in with `ADMIN_EMAIL`).

`npm test` checks logins, privacy between clients, quotations and payments.

## Images to copy into public/
favicon.png, cap.jpg, polo.jpg, sweatshirt.jpg, tshirt.jpg, turtleneck.jpg, zip-jacket.jpg,
service-branding.jpg, service-digital.jpg, service-graphic.jpg, service-merch.jpg,
service-multimedia.jpg, service-web.jpg, hub-preview-1.jpg, hub-preview-2.jpg, hub-preview-3.jpg,
images/story-bg-1.jpg to story-bg-4.jpg, and any other image your current site folder holds.

## Put it online
This needs a host that **runs Node** and has a **permanent disk**. Static hosting
(GitHub Pages, Netlify drag-and-drop) and PHP-only shared hosting will not run it.
Options: a VPS, or Render / Railway with a persistent disk (usually paid).

- Set the values from `.env.example` in your host's settings.
- Set `NODE_ENV=production`, `BASE_URL=https://your-domain`, `TRUST_PROXY=1` (behind a proxy).
- Set `DATA_DIR` to the persistent disk. Without it, **data is lost on every redeploy**.
- Use HTTPS. In production, login cookies only work over HTTPS.
- A `Dockerfile` is included.

## Email alerts (optional)
Create a resend.com account, verify your domain, then set `RESEND_API_KEY` and `MAIL_FROM`.
Until then, new projects are still emailed through FormSubmit from the client's browser.
Messages, payments and support requests always appear in the admin panel.

## M-Pesa (optional)
Create an app at developer.safaricom.co.ke and fill the `MPESA_` values. Start with `sandbox`.
`BASE_URL` must be a public HTTPS address so Safaricom can reach the callback.
Without these values, payments are recorded and you verify them by hand in the admin panel.
Always check your statement before pressing Verify.

## Back up
Copy the whole `DATA_DIR` folder (database and uploaded files) regularly.

## Not included
- "Forgot password" by email: reset a client's password from Admin > Clients.
- Email verification and two-factor login.
- Creative Hub drafts are still saved in the visitor's browser.
- Shop orders are logged, but there is no stock or checkout system.
