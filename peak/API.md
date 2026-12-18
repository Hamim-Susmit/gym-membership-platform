# HTTP API

GET /openapi.json returns the machine-readable route inventory. See [integrations](ROADMAP.md) for identity, campaign, wallet, monitoring and cache settings.

Use JSON with Content-Type application/json on every POST. The same-origin browser includes the session cookie automatically. Responses are JSON. Successful mutations return 200 and an object. Read the new state after a mutation. Failures return an error string and status 400 (validation), 401 (session), 403 (permissions), 404 (unknown), 409 (state conflict), 413 (size) or 429 (login attempts). Times are epoch milliseconds. IDs and cents are integers.

| Method and path | Body or response | Access |
| --- | --- | --- |
| GET /health | ok, demo | Public |
| POST /api/login | email, password, otp if enrolled | Public, sets 8-hour cookie |
| POST /api/logout | {} | Clears current cookie |
| GET /api/state | me, now, plans, members, team, visits, classes, bookings, counts, payments, workouts, notices, audit | Signed in, role filtered |
| POST /api/profile | name, phone | Own profile |
| POST /api/password | current, password | Revokes all own sessions and passes |
| POST /api/create | name, email, password, role | Owner creates Staff, Trainer or Member. Staff creates Member |
| POST /api/plan | name, cents, days | Owner. Same name updates pricing |
| POST /api/sell | uid, plan | Staff or owner |
| POST /api/refund | id of payment | Owner |
| POST /api/status | uid, state (Paused, Active or Cancelled) | Staff or owner |
| POST /api/pass | {} returns code, modules, expires | Active member. Replaces prior pass |
| POST /api/enter | code or uid | Staff or owner |
| POST /api/exit | uid | Staff or owner |
| POST /api/schedule | title, trainer, start, minutes, capacity | Staff, owner or trainer. Trainer identity overrides trainer field |
| POST /api/cancelClass | cid | Staff, owner or assigned trainer |
| POST /api/book or /api/leave | cid and optional uid | Member acts on self. Staff and owner supply uid |
| POST /api/attendance | cid, uid, status (Attended or Missed) | Assigned trainer, staff or owner after start |
| POST /api/workout | uid, title, instructions | Trainer |
| POST /api/complete | id of workout | Assigned member |
| POST /api/announce | body | Owner to all members |
| POST /api/read | {} | Mark own notices read |

Members receive only their own transactions, assignments, bookings, visits and contacts. All users can see team names and class totals. Trainers can see member names and membership status, their own class rosters and their own assignments. Staff can see billing and contact details but cannot refund, edit plans or access workout notes. The owner can see all workouts and the audit trail. The inbox snapshot includes the most recent 50 notices.

Example using a temporary cookie file on localhost with demo data:

```sh
jar=$(mktemp)
curl -s -c "$jar" -H 'Content-Type: application/json' -d '{"email":"member@peak.test","password":"PeakDemo24!"}' http://127.0.0.1:3000/api/login
curl -s -b "$jar" http://127.0.0.1:3000/api/state
curl -s -b "$jar" -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3000/api/logout
rm "$jar"
```

## Club, journal and subscription commands

The state response includes clubs with occupancy, the selected preference, guests, private training logs and billing availability. Native clients use POST /api/login with native set to true and send the returned token in an Authorization Bearer header. Browser sign-in uses cookies.

| POST path | Body | Access |
| --- | --- | --- |
| /api/club | optional id, name, address, amenities, hours, capacity | Owner |
| /api/choose | club ID as club | All roles |
| /api/guest | name | Active member |
| /api/admit or /api/depart | guest id | Staff or owner at the selected club |
| /api/revoke | guest id | Host, staff or owner |
| /api/goal | goal from 1 to 14 | Member |
| /api/log | title, minutes from 1 to 600, effort from 1 to 10 | Member |
| /api/checkout | plan name as plan | Member, configured private mode |
| /api/portal | {} | Member with linked customer |
| /api/webhook | Unmodified JSON and Stripe-Signature header | Stripe |

The server validates the exact webhook body and a five-minute signature window. Duplicate invoice IDs never create a second receipt.

## Member wellness

These POST commands are restricted to the logged-in member. No supplied user ID can redirect a journal entry. Session state returns the member's own meals, logs, activity summaries, activity types, movement instructions and routines. Use a device-local YYYY-MM-DD value for localday.

| Path | Request |
| --- | --- |
| /api/foods | q, two to 90 characters. Each result contains ID, name, kcal, protein, carbs and fat per 100 grams |
| /api/meal | localday, meal (Breakfast, Lunch, Dinner or Snack), grams, food (numeric catalog ID). For custom labels replace food with name, kcal, protein, carbs and fat per 100 g |
| /api/water | localday, ml |
| /api/removeEntry | id of a food or water entry |
| /api/log | title, minutes, effort from 1 to 10. Optional kg and activity index for a population-based estimate |
| /api/removeLog | id of your workout |
| /api/healthSync | localday, source (Apple Health, Health Connect or Manual), consent set to true and at least one non-null quantity (steps, active). Active uses kcal. Replaces the entire day |
| /api/eraseHealth | Empty object. Deletes all saved daily summaries from this member account |

Device values are self-reported by the client. Do not use them as proof of identity, physical performance or eligibility.

## Equipment and operations

| Path | Request and permission |
| --- | --- |
| /api/machine | label, zone. Owner only |
| /api/use | id. Active member checked into this location |
| /api/returnMachine | id. Occupant or desk |
| /api/report | id, issue. Team or checked-in member |
| /api/repair | id. Staff or owner |
| /api/expense | description, cents. Owner only |
| /api/trial | uid. Staff or owner. New member only |
| /api/favorite | id of trainer. Toggles own favorite |

## Enterprise endpoints

GET /api/catalog returns anonymous public content. POST /api/register requires name, email, password, numeric club and accept equal to trial-v1, with optional invite. Enable PUBLIC_TRIALS=1 for private development. The endpoint creates an account without a session. Sign in separately.

Additional POST actions under /api/ use JSON. Each operation derives the actor from the session. A branch-limited staff session receives a reduced state payload and cannot choose a new club. See [operations](ENTERPRISE.md) for scope and pricing rules.

| Action | Fields | Access |
| --- | --- | --- |
| scope | uid, club (0 restores network desk) | Owner |
| shift, unshift | uid, start in ms, minutes, cents or id for removal | Owner |
| stock | item, signed integer qty | Local desk or owner |
| ticket, resolve | kind and body or id and reply | Members can open Support. Team members can report Incident. Local desk resolves |
| measure, eraseMeasure | grams and waist in mm or id | Member, self |
| saveClass, pin | id for class, or machine id with slot 0–36 | Member saves. Owner positions |
| vacation | days 1–30 or resume true | Member, self |
| review, publishReview | stars and body or member id | Visitor with recorded visit submits. Owner toggles publication |
| promo | code, discount percent, days | Owner |
| sponsor, linkGroup | name, kind, seats, discount or uid and sponsor name (empty unlinks) | Owner |
| invite | Empty object | Member |
| sell | uid, plan, optional code or redeem | Network desk or owner |

## Legacy feature consolidation

Member-only `POST /api/log` accepts optional `clientId` (16–80 URL-safe
characters) and `completedAt` (Unix milliseconds, at most 90 days old) together
for offline retry receipts. Offline requests cannot include weight. Receipt IDs
are scoped to the authenticated account and retries do not recreate removed logs.

`POST /api/shareWorkout` takes `{id,consent:true}` for an owned workout log;
the share appears in the currently selected club member feed.
`POST /api/unshareWorkout` takes `{id}` and removes the share regardless of the
member's current club. Member state includes `sharedWorkouts` for owned posts and
`workoutFeed` for the current club. Other members' private log identifiers are
returned as null. Staff and trainers cannot access this feed.
