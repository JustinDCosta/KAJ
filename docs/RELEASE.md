# Releasing

How to put KAJ online and on Google Play.

## 1. Contact address

Set `VITE_CONTACT` in `.env` to an email address that somebody reads:

```
VITE_CONTACT=me@example.org
```

It's shown in the privacy policy and on the page for deleting an account. Google requires a working address.

Also check `privacy.html` and `terms.html` before publishing.

## 2. Website and server

This needs a free [Cloudflare account](https://dash.cloudflare.com/sign-up) with a `workers.dev` name.

```
npx wrangler login
npm run deploy
```

The first deploy creates the database and the secrets, uploads everything and saves the address in `.env`, for example
`https://kaj.some-name.workers.dev`. To check that sync works, make an account there and log in from a second browser.

Also test a browser notification: let a reminder ring, wait a minute and press Done in the notification. The automated tests
can't do that.

After the first deploy, commit the `database_id` that was added to `wrangler.jsonc`. It isn't secret.

The address is built into the Android app. When moving to a custom domain later, keep the old address running for people who
haven't updated.

## 3. Signing key

```
node scripts/android.mjs keys
```

This creates `android/upload.jks` and `android/keystore.properties`. Both are ignored by Git, so back them up somewhere safe.

## 4. App bundle

```
node scripts/android.mjs release
```

The bundle for Google Play is `android/app/build/outputs/bundle/release/app-release.aab`. There is also an APK to try on a real
phone first:

```
adb install android/app/build/outputs/apk/release/app-release.apk
```

Some things can only be tested on a real phone, mainly whether it still rings after a night without use and with battery saver
on.

## 5. Google Play

A [Play Console](https://play.google.com/console/signup) account costs 25 dollars once. Google checks the identity, which can
take a few days.

1. Create an app named `KAJ`: English, app, free.
2. Accept Google Play App Signing. Copy the SHA-256 fingerprint of the app signing key from **Test and release > App integrity >
   App signing** and convert it:

   ```
   node scripts/android.mjs hash AA:BB:CC:...
   ```

   Put the result into `wrangler.jsonc` as `ANDROID_KEYS` and deploy again. Without it, people have to log in by hand on a new
   phone. To use APKs that were signed locally, add the upload key as well, separated by a comma.
3. Fill in the store page with the texts and pictures in [`store/`](../store/LISTING.md).
4. Fill in "App content" with the answers in [`store/APP_CONTENT.md`](../store/APP_CONTENT.md).
5. Upload the bundle to closed testing. New personal accounts need at least 12 testers for 14 days in a row before Google allows
   a public release.
6. Apply for production access and release.

## New versions

1. Increase `version` in `package.json`. The Android version code comes from it (1.2.3 becomes 10203).
2. Run the tests, see [DEVELOPING.md](DEVELOPING.md).
3. Run `npm run deploy` first and `node scripts/android.mjs release` after that. People update late, so the server has to work
   with older versions of the app.

## Maintenance

- Google raises the required target version every year. KAJ targets API 37, which is required from August 2027.
- Cloudflare's free plan allows 100,000 requests a day, which should be enough for a few thousand people. The next plan is 5
  dollars a month.
- If somebody asks by mail to delete their account, check that the mail comes from the account's address and run
  `node scripts/forget.mjs their@address`. The data is removed in the next nightly run.
- Resetting a password by mail would need a domain and a mail service. For now there's the recovery key.
