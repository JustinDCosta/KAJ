# App content

Answers for **Policy and programs > App content** in the Play Console. Update them when the app starts to store or send something
new.

| | |
|---|---|
| Privacy policy | `https://ADDRESS/privacy` |
| Ads | No |
| App access | Everything is available without special access. An account is optional and can be created in the app. |
| Content rating | Category "Utility, productivity, communication or other". No to all questions. Users can't see each other's content. |
| Target audience | 13 and over, not designed for children |
| News, health, financial or government app | No |
| Advertising ID | Not used |
| Exact alarms | Nothing to declare. The app asks the user for `SCHEDULE_EXACT_ALARM` and doesn't use `USE_EXACT_ALARM`. |

## Data safety

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes |
| Is all of the user data collected by your app encrypted in transit? | Yes |
| Which methods of account creation does your app support? | Username and password |
| Delete account URL | `https://ADDRESS/delete-account` |
| Can users request that some data is deleted without deleting the account? | Yes, described on `https://ADDRESS/delete-account` |

Collected data, only for users with an account:

| Data type | Shared | Optional | Why |
|---|---|---|---|
| Personal info: Email address | No | Yes | Account management, App functionality |
| App activity: Other user-generated content (reminders, notes, tags, when they were finished) | No | Yes | App functionality |
| Device or other IDs (the address for push messages, and the model name shown under Devices) | No | Yes | App functionality |

The data isn't processed "ephemerally". It's stored until the user deletes it.

Cloudflare stores the data for KAJ. For Google that's a service provider, which doesn't count as sharing. Push messages through
Google are empty. Have I Been Pwned only gets five characters of a hash.
