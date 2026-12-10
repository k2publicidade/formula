# Local implementation contract

## v0.3.0 Supabase integration
`F1W_BACKEND=sqlite` retains the synchronous engine/auth contract below. `F1W_BACKEND=supabase` uses `lib/engine-postgres.js`, `lib/postgres.js`, `lib/supabase-auth.js`, and `lib/supabase-app.js`. Server consumers await both engines. Supabase engine exports async `provisionUser`, `getUser`, `hasAdmin`, `state`, `execute`, `processDue`, provider methods, `health` and `close`; account registration/password/session management belongs to Supabase Auth. No password hashes or SQLite files are opened in that path. Migrations are 001/002/004; 003/005 are verification SQL. Configuration and safe provisioning are documented in `../supabase/README.md`.

The Supabase path always sets sandbox=true and rejects LIVE_PIX_ENABLED=true; all domain actions and background processing persist in PostgreSQL with provisional rules. Public Auth signup/confirm/recover/reset are implemented server-side. Auth sessions use opaque cookies and encrypted PostgreSQL token storage. The `/api/setup` route is denied there; the SQL operator provisions an already confirmed profile with `f1w.provision_admin`. Financial mutations require a backend connection using f1w_app, never client-role writes. Auth and 2PP project verification remains a separate acceptance step.

Stack: Node 24 ESM, node:sqlite persistence, built-in HTTP server, vanilla HTML/CSS/JS. No paid dependencies. Local financial sandbox only until real Pix integration and business decisions are approved. All money is INTEGER CENTS in API and storage. UI pt-BR. Dates ISO UTC. Business timezone America/Sao_Paulo.

## Ownership
- Financial agent: lib/engine.js and lib/* except auth.js; owns schema and domain business logic.
- UI agent: public/* only.
- Root ATLAS: server.js, lib/auth.js, package.json, integration and launch.
- QA agent: test/* and README.md; coordinate contract issues with root.

## Engine export
`export function createEngine({filename, now = () => new Date(), sandbox = true} = {})` returns sync methods: `register({name,email,phone,passwordHash,referralCode})`, `findUserByEmail(email)` (includes passwordHash for server only), `getUser(id)` (safe), `state(userId)`, `execute(userId, action, payload={})`, `processDue()`, `close()`.
Root auth will use crypto.scrypt, passwordHash strings and server-side sessions, never expose passwordHash. Admin seeded separately by root through register + execute or engine env: first registration does NOT automatically become admin. Engine may provide `bootstrapAdmin({name,email,phone,passwordHash})` for root-controlled setup.
Errors: throw Error with `.status` HTTP status, default 400. Atomic DB transactions, unique events and proper rollback. No side effects from state reads. Global action processing deterministic. All state changes audit/ledger.

## API
- GET /api/session -> {user: safeUser|null, sandbox:true}
- POST /api/register {name,email,phone,password,referralCode?} -> {user}; signs in
- POST /api/login {email,password} -> {user}; signs in
- POST /api/logout -> {ok:true}
- GET /api/state -> state below (auth required)
- POST /api/action {action, ...payload} -> {result, state}; auth+same-origin checked
- POST /api/recover {email} -> generic {ok:true}; local recovery link shown ONLY in server terminal in sandbox. Root owns recovery.
- POST /api/reset {token,password} -> {ok:true}
All errors JSON {error:'mensagem'}. No secrets in state. Static UI /.

## State
`{user:{id,name,email,phone,role,referralCode,cpf?}, sandbox:true, now:ISO, wallets:{purchase:number,dividends:number,blocked:number,team:number,reserved:number}, products:[{id,name,priceCents,dailyRateBps,discountBps,available}], packages:[{id,productName,priceCents,paidCents,dailyRateBps,capCents,earnedCents,status,activatedAt,nextReleaseAt}], ledger:[{id,kind,wallet,amountCents,createdAt,description}], withdrawals:[{id,wallet,grossCents,feeCents,netCents,status,createdAt}], charges:[{id,purpose,amountCents,status,createdAt}], tickets:[{id,subject,message,status,reply?,createdAt}], network:{total,active,todayCents,yesterdayCents,members:[{id,name,phone,depth,parentId,active}]}, admin?:{users:[],withdrawals:[],tickets:[],codes:[],audit:[],metrics:{}}}`
Engine may add fields, must retain these names. Root/UI handle optional arrays gracefully. Default products eight from PDF; dailyRateBps 260..400 (bps of principal). Prefix simulated charge strings so no fake payable QR code.

## Actions
- purchase {productId, wallet:'purchase'|'dividends'|'team'|'pix', requestId} => package or pending charge. Single payment source; stored price/rate/cap snapshot.
- deposit {amountCents, requestId} => sandbox charge.
- sandbox_confirm {chargeId} => confirm OWN charge only; sandbox mode only; admin can confirm others. Idempotent.
- withdraw {wallet:'dividends'|'team', amountCents, cpf?, requestId} => reserve gross; window 12:00 inclusive to 18:00 exclusive Brasilia, minimum 2500 cents; no bypass for normal user.
- redeem {code, requestId} => purchase credit; one redemption per user; concurrent-safe.
- ticket {subject,message} => ticket.
- admin_product {productId, name?, priceCents?, dailyRateBps?, discountBps?, available?}
- admin_code {code, amountCents, maxUses, expiresAt, enabled:true}
- admin_withdrawal {withdrawalId,status:'paid'|'rejected'}; sandbox only for paid marker; release reservation on reject once.
- admin_ticket {ticketId,reply,status:'open'|'closed'}; may update CPF with separately audited admin_user.
- admin_user {targetUserId,name?,phone?,cpf?}; no password fields. Empty cpf clears the document (one CPF per account).
- admin_adjust {targetUserId,wallet,amountCents,reason}; sandbox only.
- admin_voucher {targetUserId,productId,reason}; activates a package without charge or network commission, daily accrual unchanged; audit voucher_activated.
- admin_community {whatsapp,telegram}; https links from WhatsApp/Telegram hosts, stored in settings.community_links and rendered as the official group buttons.
- admin_tick {advanceHours:number}; sandbox only, admin only; deterministic simulated clock persisted by engine so scheduler follows it. processDue reads simulated now; state.now exposes it. Max 24*365 hours per request to bound work.

## Explicit provisional sandbox defaults
No referral allowed (root user), discounts all methods; volumes paid prices; equal packages oldest then ID; due dividends processed chronological then package ID, each event immediately generates commissions, eligibility re-evaluated at each event; fractions use integer floor per event with lost fractional remainder recorded (pending business approval); existing packages preserve acquisition terms; reject payout restores gross exactly once, uncertain payout stays reserved. CPF changes via audited admin after ticket. No real Pix/emails or deployment. These defaults MUST be labelled provisional in docs/UI and may not enable live money.
