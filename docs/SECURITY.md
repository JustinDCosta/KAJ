# Security

If you find a vulnerability, please use "Report a vulnerability" in the Security tab on GitHub or write to the address in the
privacy policy. Please don't open a public issue for it.

## Passwords

The password never leaves the device. The app runs it through Argon2id (19 MiB of memory, 2 passes, as recommended by
[OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)) and sends the result.

The server stores an HMAC of that result. The key for it, `PEPPER`, isn't in the database, so a stolen database isn't enough to
log in or to guess passwords. With both the database and the key, every guess still costs a full Argon2id run.

New passwords need at least 10 characters and can't contain the name part of the email address. They're also checked against
Have I Been Pwned, which only gets the first five characters of a hash.

If somebody asks for the salt of an unknown email address, the server returns a fake one that stays the same. That way logging in
doesn't reveal who has an account.

## Lost passwords

KAJ doesn't send mail, so there's no reset link. Instead, everybody gets a recovery key when they sign up. It has 24 characters
(about 119 bits), is stored as an HMAC and works once. After it's used, a new one is shown.

Without the password and the recovery key, an account can't be recovered by anyone. Reminders can still be exported from a device
that is logged in.

## Sessions

A session is a random 256-bit token. The database only has its SHA-256 hash.

- On the website it's in a cookie named `__Host-kaj` (`HttpOnly`, `Secure`, `SameSite=Strict`). It expires after 90 days without
  use.
- On Android it's encrypted with a key from the Android Keystore (AES-GCM) and excluded from backups. It expires after 400 days
  without use.
- Cookies aren't accepted as app tokens or the other way round.
- Changing the password or using the recovery key logs out all other devices. The settings list all devices and can log out each
  of them.
- Changing the password, creating a new recovery key and deleting the account need the password again.

## New phones

Android's Restore Credentials store a key pair for KAJ and move it to the next phone. The new phone proves that it has the key and
gets its own session. The server only accepts this from apps signed with a key listed in `ANDROID_KEYS`. Each challenge works once
and expires after five minutes. Logging out on the old phone deletes its key.

## Server

- Request bodies are validated with a strict schema (`server/schema.ts`). Unknown fields are rejected.
- The reminders of each user are in a separate database. Accounts and sessions are in a shared one.
- Requests that change something need the right `Origin` header, in addition to `SameSite=Strict`.
- The website has a strict Content-Security-Policy without inline scripts, and can't be framed.
- Push messages are only sent to known push services, so the server can't be used to send requests anywhere else.
- Live updates use a signed ticket that is valid for 30 seconds, because browsers can't send headers with a WebSocket.
- The logs contain errors, but not who requested what.

There are limits per network address (for IPv6, per /64 block). The address is only stored as a keyed hash.

| | |
|---|---|
| Login, per account and address | 10 in 15 minutes |
| Login, per address | 40 in 15 minutes |
| Login, per account from all addresses | 60 per hour |
| Sign-up, per address | 10 per hour |
| Confirming with the password, per user | 10 in 15 minutes |

## Android app

- Only encrypted connections are allowed.
- Backups only contain the reminders. The cloud backup is skipped if Android can't encrypt it with the screen lock.
- "Lock KAJ" asks for a fingerprint, face or PIN and hides the app in the recent apps. It keeps people from looking at your
  reminders on your unlocked phone. It doesn't encrypt anything by itself.
- Between a reboot and the first unlock, the app can only read when to ring, not the text.

## Known limits

- No end-to-end encryption. The server plans the browser notifications and writes their text, so it can read the reminders, and so
  can the person who runs it. The privacy policy says this too.
- Signing up reveals whether an address already has an account. Hiding it would need a confirmation by mail. The sign-up limit
  slows this down.
- Email addresses aren't verified. They're only used as login names.
- Somebody can block logins to an account by trying 60 wrong passwords per hour. Devices that are already logged in aren't
  affected.
- There's no real protection against a flood of requests. Cloudflare's free plan has 100,000 requests a day for everybody. If
  they're used up, sync pauses until midnight UTC and phones keep ringing. Cloudflare's rate limiting rules would help, but they
  need a custom domain.

## If a secret leaks

| | |
|---|---|
| `PEPPER` | It's useless without the database. Replacing it invalidates all passwords and recovery keys, so nobody could log in any more. Only replace it together with a way to set new passwords. |
| `VAPID_KEY` | Run `npx wrangler secret put VAPID_KEY`. Devices register again the next time KAJ is opened. |
| Google Play upload key | Request a new one in the Play Console under App integrity. |
