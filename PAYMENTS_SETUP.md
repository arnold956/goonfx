# GoonFx Payless manual deposits — deployment setup

This release adds a manual M-Pesa deposit-request workflow. It does not initiate STK Push and does not automatically credit a trading balance.

## 1. Provision persistent storage

In the Vercel project connected to this repository, add a Vercel Postgres/Neon-compatible Postgres database and connect it to the project. The deployment must receive the connection variables expected by `@vercel/postgres` (normally `POSTGRES_URL` and the related Vercel Postgres variables). The API creates the `goonfx_deposits` table on first use.

## 2. Configure administrator access

Add this environment variable in Vercel Project Settings → Environment Variables:

- `GOONFX_DEPOSIT_ADMIN_KEY`: a long, randomly generated secret. Keep it private; never put it in frontend code or commit it to GitHub.

Redeploy after adding environment variables.

## 3. Pages

- Customer deposit form: `/deposits.html`
- Admin review: `/admin-deposits.html`

The admin page asks for the secret at runtime and sends it in the `x-admin-key` request header. Only share the admin page and key with authorised staff.

## 4. How review works

Customer submits the M-Pesa transaction code and request details. The record is stored as PENDING. Staff must compare the code, amount, payer and date against the Payless merchant transaction statement before approving or rejecting it.

Approval currently changes the deposit request status only. It does not credit any trading wallet. GoonFx currently has no verified customer identity/wallet ledger connected to this manual-deposit workflow, so do not treat an approved request as a wallet balance.

## 5. STK Push limitation

Merchant ID `M701641` and phone number `0769095526` are displayed as the merchant details supplied by the operator. They are not STK Push credentials. Automatic STK Push remains disabled until Payless supplies an authorised integration method and the correct merchant shortcode/API credentials.
