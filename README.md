# KAJ

A reminders app for Android and the web, synced between both.

<p>
  <img src="store/phone-1.png" width="24%" alt="Home screen">
  <img src="store/phone-3.png" width="24%" alt="Editing a reminder that is due between the 1st and the 5th of each month">
  <img src="store/phone-5.png" width="24%" alt="Home screen widget">
  <img src="store/phone-6.png" width="24%" alt="Home screen in dark mode">
</p>

KAJ started out as a small to-do app made with Flutter and Firebase. This version is a complete rewrite. I wanted reminders for things that don't have an exact time, like "haircut this month" or "gym 3 times a week". Most apps still make you pick a day and an hour for those.

## Features

- A reminder can be for an exact time, a day, a week, a month, certain weekdays, a range like "between the 1st and 5th", or a number of days per week.
- You can type it as a normal sentence, for example `Dentist 5 march 3pm, remind me 2 hours before`, or set it with buttons.
- The home screen is sorted by distance. What's due soon is big and at the bottom, what's months away is small and at the top.
- Notifications are silent at first and ring on the last day. If you ignore one, it comes back the same evening and then less and less often.
- Each reminder can be silent, ring once, or ring every 10 minutes for up to an hour.
- On Android you can finish or snooze a reminder from the notification without opening the app. There's also a widget, a Quick Settings tile and a share target.
- It works offline and without an account. With an account, reminders sync between your devices.

## Built with

- React, TypeScript and Vite for the interface. The Android app runs the same code through Capacitor.
- Kotlin for alarms, notifications, the widget and background sync.
- Cloudflare Workers with Hono, D1 and Durable Objects for accounts and sync.
- Vitest and Playwright for the tests. They cover the server, the website and the app on an Android emulator.

## Running it

You need [Node](https://nodejs.org) 24 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173. The server and its database run locally too, so you don't need a Cloudflare account.

The Android build is described in [docs/DEVELOPING.md](docs/DEVELOPING.md).

## Folders

| | |
|---|---|
| `src/core` | Dates, repeat rules, parsing of typed reminders and planning of notifications. Used by the app and the server. |
| `src/app` | The app |
| `src/sw` | Service worker for offline use and browser notifications |
| `src/site` | Landing page, together with the `.html` files |
| `server` | API, sync and browser push |
| `android` | Android project with the Kotlin code |
| `tests` | All tests |

## Docs

- [Development and tests](docs/DEVELOPING.md)
- [Design notes](docs/DESIGN.md)
- [Security](docs/SECURITY.md)
- [Release steps](docs/RELEASE.md)

## Licence

MIT, see [LICENSE](LICENSE). The font is [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL Open Font License).
