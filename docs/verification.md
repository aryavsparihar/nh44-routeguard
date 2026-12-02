# What "verified" means

One meaning everywhere: in the database, the API, the app and this doc.

## People

The level is `users.verification_level` (enum in `supabase/migrations/20261124160001_enum_values.sql`). Each raise adds a row to `verifications` with its method.

| Level | How you get it | What it unlocks |
| --- | --- | --- |
| `none` | Signed up, nothing checked yet | Read the map and advice |
| `email` | Clerk email code | Sign in, save lots, flag reports |
| `agent_vouched` | Your transport agent vouches for you after you accept their invite (`POST /api/v1/agents/drivers/{id}/vouch`) | Your reports go live as "verified driver" |
| `aadhaar_qr` | Optional, behind `FEATURE_AADHAAR_QR`: drivers and agents scan the Secure QR on their Aadhaar card or e-Aadhaar on `/me`; UIDAI's signature checks out on our server against a pinned certificate and the name matches the profile exactly | Same as `agent_vouched`. Never required |
| `official` | Only the TCU account has it. It is set up by the operator (`scripts/seed-demo.mts`); the app can't grant it (`admin_set_role` refuses `admin` and `police`) | Post official updates, approve accounts, confirm reports on its own |

If a driver moves to a different agent, leaves their agent, or is removed by them, an `agent_vouched` level drops back to `email` (they still signed in by email): the new agent has to vouch again. An Aadhaar check stays (`private.join_fleet` and `private.detach_driver` in `supabase/migrations/20261203020000_fleet_invites.sql`).

## Joining an agent's fleet

A driver joins an agent in one of two ways (`20261203020000_fleet_invites.sql`):

- **Invite code.** The agent makes an 8-character code on their board and gives it to the driver, who types it on theirs. The code is shown once, when it is made: the database keeps only its SHA-256 hash and its last 2 characters, so the agent's list reads `••••••XR`. A code works once, lasts 1 to 30 days (7 by default) and can be cancelled while unused. An agent can have 20 open codes and make 10 an hour; a driver can try 5 codes an hour.
- **Email invite.** The agent types the email the driver signs in with. The server asks Clerk for a verified account with that email and passes the result to `private.request_driver`, which keeps it only if it is an approved driver. The agent gets the same answer every time ("sent"), and their list shows `waiting` for an email with no driver behind it and for a driver who declined, so an agent can't use it to learn who has an account. Only a hint like `b•••@gmail.com` is stored, never the email. The driver sees the request on their board for 7 days and accepts or declines; accepting moves them from any old agent. At most 20 waiting and 20 new an hour per agent.

An agent can take a driver off their fleet, and a driver can leave. Either way the driver comes off that agent's trucks that aren't delivered, with the last position cleared, and it is written to the audit log (`driver.removed_from_fleet`, `driver.left_fleet`).

Each driver has a 4-character tag worked out from their account id (`src/shared/driver-tag.ts`), shown next to their name on the agent's board and on the driver's own board, so two drivers with the same name can be told apart (the driver can read theirs out on the phone). It is a hint, not a check: the agent already sees the account id.

## The Aadhaar QR check

`POST /api/v1/verify/aadhaar-qr` (`src/server/aadhaar/`), 5 tries an hour.

1. The phone reads the QR with the camera (the browser's `BarcodeDetector`, or `jsQR` where that is missing) or from a picture chosen on the phone. Frames and pictures stay on the phone; only the QR's digits are sent.
2. The server turns the digits into bytes, unzips them (refusing anything over 64 KB, so a zip bomb can't use up memory), and checks the RSA-SHA256 signature in the last 256 bytes against the certificates pinned in `config/uidai/certs.json`. Each entry's SHA-256 fingerprint is checked before the key is used.
3. It reads the reference field (the last 4 digits of the Aadhaar number) and the name, and compares the name with the profile name: the same after removing case, spaces and punctuation → `verified`; close (another word order or one typo) → `manual_review`; otherwise `rejected`.
4. `private.record_aadhaar_check()` stores the verdict, the last 4 digits (none for a rejection), the consent version and the certificate version, writes the audit log and, only for `verified`, raises the level to `aadhaar_qr`. Official accounts keep their level.

**One card, one account** (`20261203010000_aadhaar_one_card.sql`). The server also works out a fingerprint of the card: HMAC-SHA256 of the card's name, date of birth, gender and last 4 digits, under the server secret `AADHAAR_FINGERPRINT_KEY`. It is the same for every QR of one card (a new e-Aadhaar download doesn't change it), and those details can't be read back from it without the key. `public.aadhaar_holds` keeps the fingerprint and the account holding the card; nobody signed in can read that table. If another account already holds the card, the check answers `rejected` / `card_in_use`, nothing changes, and the audit log gets a "card already used" row naming the account holding it. TCU frees a card at `/admin/users` (`POST /api/v1/admin/users/{id}/aadhaar-release`, with a reason, audited). Deleting an account frees its card.

**A new name needs a new check.** The check compares the card with the profile name, so a trigger on `users` drops `aadhaar_qr` when the name changes: back to `agent_vouched` if the current agent vouched for them, otherwise `email`. It is audited (`verification.aadhaar_dropped`). The card stays with the account, so the person can scan again. `/me` warns before saving a new name.

**What it still can't prove:** that the person scanning is the cardholder (no holder binding; that needs UIDAI face authentication, which needs a licence we don't have). TCU approving every account is the backstop.

Never stored or logged: the QR, the name, date of birth, gender, address, photo, email or mobile hash (only the keyed fingerprint above, which can't be turned back into them). Nobody is asked to type an Aadhaar number and no card picture is uploaded.

**Demo key.** No real Aadhaar card is used on stage or in screenshots. `scripts/aadhaar/make-demo-qr.mjs` made a key pair, pinned its public half as a `test: true` entry, made `docs/demo/aadhaar-demo-qr.png` for "Demo driver (not vouched)", and threw the private key away. Test entries count only with `AADHAAR_ALLOW_TEST_CERT=true`, and the result then says "Demo check (test key)". UIDAI's pinned certificates and how to add a new one: [runbook](runbook.md#aadhaar-qr).

`manual_review` is stored but no admin screen lists it yet; the person sees why and can fix their profile name and scan again.

## Reports

The numbers live in `config/report-rules.json` (versioned, with a note on where each came from).

- **First, TCU approves the account.** Every new account waits for TCU (`/admin/approvals`); until then it has no role (`20261126040000_tcu_approval.sql`).
- **Who can post:** drivers only once verified (`agent_vouched` or `aadhaar_qr`), plus agents and TCU. A driver at `none` or `email` gets 403 from `POST /api/v1/reports` and a "First, get verified" card on `/report/new`; `private.submit_report()` refuses them again in the database (`20261126020000_verified_drivers_report.sql`). Aadhaar is never the only way: an agent's vouch always works.
- From a verified user (a vouched or Aadhaar-checked driver or agent) or TCU: shown at once with a solid marker.
- From an agent who isn't verified: "unconfirmed", dashed marker.
- **Confirmed** when 2 other verified users within 2 km confirm it within 3 h, or TCU confirms it.
- **Expiry by type:** landslide, rockfall and flash flood 6 h; snow/ice 12 h; accident 3 h; other 3 h. Expired reports leave the map but stay in history.
- **Duplicates:** the same hazard within 500 m and 60 min becomes a confirmation of the first report, not a new pin.
- **Flags:** 3 flags from different users hide an unconfirmed report until TCU looks at it.
- The risk job raises confidence only from **confirmed** reports and official updates.

## Official updates

Each has a source link, an issue time and an expiry. Shown as "From J&K Traffic Police advisory · source · time". Edits make a new version; deletes are soft with a reason; everything is in the audit log. See [guardrails.md](guardrails.md).

## Data

`data/incidents.csv` follows BUILD_PROMPT section 14: each row has its sources and who checked it. `scripts/validate_incidents.py` runs in CI. Thresholds and advice assumptions live in `config/` with notes.

## Translations

Safety text (SEND/HOLD/RAIL/DIVERT, warnings, disclaimers, consent screens) is checked by a fluent Hindi reader and a fluent Urdu reader, logged in `messages/REVIEW.md` with name and date. Strings nobody has reviewed yet are listed there as "not yet reviewed".

## Builds

After every deploy, `scripts/smoke.mjs` hits `/api/v1/health/ready`, `/api/v1/risk` and the home page, and fails the workflow if any is wrong.
