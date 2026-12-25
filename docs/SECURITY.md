# Security checklist

## Built in

- [x] Passwords hashed with scrypt. Session tokens stored only as hashes, in HttpOnly, SameSite cookies, Secure over HTTPS
- [x] Sign-in, setup, public forms and uploads are rate-limited
- [x] In production the first account needs `SETUP_TOKEN`, so a stranger can't claim a new installation
- [x] Every page, action and API route checks the session and role on the server
- [x] Every record is looked up together with its channel
- [x] API keys and Google tokens encrypted with AES-256-GCM. They are never sent back to the browser
- [x] Google sign-in uses state and PKCE. Disconnecting revokes access
- [x] Input validated with zod. Database access is parameterized
- [x] Uploaded files identified by content, not by name, size-limited, stored under random names and served with safe types
- [x] Content Security Policy, no framing, cross-site requests refused
- [x] Log fields that hold keys or tokens are redacted
- [x] Approving, publishing, connecting and managing people are owner-only
- [x] Demo channels can't publish

## Before you open it to the internet

- [ ] HTTPS in front, and `APP_URL` starts with `https://`
- [ ] New `ENCRYPTION_KEY`, `SETUP_TOKEN` and database password, stored in a password manager
- [ ] Database not reachable from the internet
- [ ] Owner account created right after the first start
- [ ] Google API key restricted to the YouTube Data API
- [ ] Spending limits set at Anthropic, OpenAI and ElevenLabs
- [ ] 2-step verification on the Google account that owns the channel
- [ ] Daily backup, copied elsewhere, and one restore tried
- [ ] Privacy notice for your country if you collect leads

## Known limits

- No 2-step sign-in for this app, and no password reset by email. Owners reset on the server.
- The webhook address is called as an owner typed it, private networks included, and its requests aren't signed.
- Uploads aren't virus-scanned. Only people you invite can upload.
- Leads contain personal data. Delete a lead in the app when someone asks. Backups keep it until they expire.
