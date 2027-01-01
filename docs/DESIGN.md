# Design notes

## Reminders without an exact time

Most reminder apps need a date and a time. That's fine for a dentist appointment, but it doesn't fit "get a haircut this month".
You pick some random time, you're busy when the notification comes, you swipe it away, and that was the only one.

In KAJ a reminder can have a time window. It can be a single minute, a day, a week, "from the 1st to the 5th" or any three days
of the week. The notifications depend on the window:

| | |
|---|---|
| The window opens | silent notification |
| In between | up to three more, also silent |
| Last day | rings in the morning and again in the evening |
| Still not done | 1, 2, 3, 7, 14 and 30 days later |

If a repeating reminder is missed, the next one replaces it. Coming back from a week away to seven copies of "water the plants"
is a good reason to delete an app.

The loudest setting rings every ten minutes, six times, and then waits for the next notification. The interval can be changed
in the settings. There are no points or streaks.

## Layout

![Three mockups: hills, pads and a board](pictures/directions.png)

There were three mockups for the home screen:

- Pads (middle): every reminder has a strip of days to tick off. This is nice for habits, but renewing a passport would need 120
  boxes, and ten reminders already fill two screens. The history inside a reminder still looks like this.
- Board (right): a departure board, sorted by time. Most of the reminders don't have a time, so half of the left column said
  "any".
- Hills (left): reminders are placed by distance. Far away is small and at the top, close is big and at the bottom.

The hills won because you can see what's urgent without reading dates. The next reminder and its buttons are also at the bottom
of the screen, where your thumb is.

The outline of a hill is a small chart. Where it's high, a lot is due on those days. Steps looked like a skyline and sharp peaks
like a stock chart, so the hills are round.

## Style

- Five flat colours without shadows or gradients.
- One font, [Archivo](https://github.com/Omnibus-Type/Archivo). Its width is variable, so text gets wider and bolder the closer
  a reminder is.
- In dark mode only the front is bright, and only when something is due.
- Text instead of icons where there's room, and simple words, like "Later" instead of "Snooze".
- After typing a reminder you see how the app understood it, for example "Any day from the 1st to the 5th, each month". You can
  change it with the controls below the text.
- Done, delete and snooze can be undone. Unfinished drafts are kept.
- No sign-up screen or tour before you can use it.

## Accessibility

- Contrast meets WCAG AA in both themes. The browser tests check this with axe.
- Everything works with a keyboard and a screen reader. Every swipe also has a button.
- Text follows the system font size up to 200 %. Headings grow less than body text so that they still fit.
- Animations are off if the system asks for reduced motion.
- Checked in portrait, landscape, split screen and on a foldable.

## Technical choices

### One interface for both platforms

The Android app is the web app in a Capacitor shell. A separate Android interface would have doubled the work for every screen.
Kotlin does what a web view can't do well: alarms, notifications, the widget, the Quick Settings tile, the lock and background
sync.

### Alarms on the phone

A push message needs a connection at the right moment, so the phone sets its own alarms. It stores a plan for the next 60 days
and always has the next exact alarm set. After a reboot it can ring before the phone is unlocked, but it can't show the text yet.

### Own notification code

With the usual Capacitor plugin, pressing a button in a notification opens the app. Here Done and snooze run in the background.

### No Firebase

Push messages on Android normally need a Firebase project. KAJ registers with Play services the same way browsers do for web
push, with its own key. The messages are empty and only tell the app to sync. If this ever stops working, reminders still ring
on time, and changes from other devices arrive when the app is opened or twice a day.

### Cloudflare Workers

The free plan is enough for a small app, and there's no server to maintain. Every user has their own Durable Object with its own
database, so a wrong query can't return somebody else's reminders. The free plan limits requests to 10 ms of CPU time, which is
one of the reasons why passwords are hashed on the device.

### Sync conflicts

The newest change wins, for each field separately. CRDTs would be too much for small records that one person edits on two or
three devices.

### No end-to-end encryption

See [SECURITY.md](SECURITY.md#known-limits).
