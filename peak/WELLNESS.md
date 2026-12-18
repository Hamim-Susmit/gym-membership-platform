# Training, nutrition and devices
 
Progress lets a member explicitly store and delete weight and waist readings. This is separate from the transient workout calculator. The API excludes readings from staff and owner snapshots. Database files and backups contain these values. Use fictional data for demos.

Use the Member role. Training includes movement cues, an exercise library and timed routines. Select the actual activity and session duration before logging. Body weight is optional and used transiently to calculate energy. It is not a profile field. The stored workout record contains the resulting estimate, minutes, effort, title and activity type. Estimated calories and duration can imply approximate weight, so treat the log as sensitive.

## Estimation and data sources

Gross kcal = MET × 3.5 × kg × minutes / 200. Pounds are converted using 0.45359237. Gross expenditure includes energy at rest. A watch’s active energy is kept separate, as is food energy. No calorie deficit, treatment or dietary target is inferred. These are adult population estimates, not individual measurements. Even a correct calculation can differ from actual expenditure.

- [2024 Adult Compendium of Physical Activities](https://pacompendium.com/) activity codes 02056, 17190, 02054, 01200, 02022 and 02101. [UF/IFAS energy equation](https://blogs.ifas.ufl.edu/stlucieco/files/2025/04/Bike-Calories-Equation-2.pdf).
- [NHS strength exercises](https://www.nhs.uk/live-well/exercise/strength-exercises/) and [ACE exercise library](https://www.acefitness.org/resources/everyone/exercise-library/). The routines are optional examples. Choose an appropriate range and seek qualified guidance if uncertain.
- Food nutrition data from TempoLife (tempolife.app), CC-BY-4.0. [Source package](https://www.npmjs.com/package/tempo-food-db/v/1.0.0) by Probyte OÜ, [license](https://creativecommons.org/licenses/by/4.0/), [USDA SR Legacy](https://fdc.nal.usda.gov/data-documentation/). Derived subset of 7,233 rows tagged usda_sr_legacy with numeric kcal, protein, carbohydrate and fat per 100 g. Sorted by name length. The first field is the dataset row ID, not a USDA identifier. We removed unused fields. Values are rounded and food preparation matters. Verify packaged items against labels. Journal macros use tenths of grams internally. Water uses ml.

## Device connection

Open a signed native build on the phone. Enable sharing from the watch companion app into Apple Health or Android Health Connect. Open Devices, select today or yesterday, review the on-device preview and confirm whether to send the daily totals to Peak. A save replaces that date, including blank fields. The last confirmed source wins. The web version supports manual totals. It cannot grant native health permissions. There is no direct Bluetooth pairing, wearable OS app, background collection, GPS access, or write-back.

The phone requests read-only access to steps and activity summary on iOS, and steps and active calories on Android. Steps may include phone and other sources. Apple uses activity summary energy in kcal when available. Health Connect uses aggregate queries. Missing data does not imply inactivity or prove permission denial. Revoke sharing in the phone settings. Delete Peak totals separately in Devices. Removing imports does not change the original watch records. Data belongs to the signed-in account. The server operator can access its database. Use synthetic records for demos.

Build with Expo prebuild and a native development or release client. Expo Go lacks the native modules. Configure bundle identifiers, signing, HTTPS API origin and the HealthKit capability for your team. Android requires a compatible Health Connect installation. Verify store privacy disclosures and platform permissions before distribution. Test denied and partial permissions, a day with no readings, a watch and phone recording together, midnight boundaries, replacing an import, revocation and erasure on physical devices.

[Apple HealthKit access](https://developer.apple.com/documentation/Xcode/configuring-healthkit-access) · [Apple Health sources](https://support.apple.com/en-us/108779) · [Android Health Connect](https://developer.android.com/health-and-fitness/health-connect/get-started)

## Offline workout journal and club celebrations

In the native Peak client, open Training while signed in. Save offline to keep a
workout title, minutes, effort and original completion time in OS secure storage
for this account and server (maximum five pending records). Body weight and
health imports are never included. When connectivity returns, open Training
and explicitly sync. If a request receives no response, retrying the same entry
does not create a second journal record, even after the original was removed.
The server accepts queued completion times up to 90 days old. Failed entries
remain queued; the member can discard them. A cold offline start still requires
a previously loaded session; signing in and fetching the club state require
connectivity. Device-specific secure storage and physical-device behavior need
release validation.

On the browser's Progress page, share an individual workout completion only
after confirming the audience. The selected club's member feed displays the
member's display name and share time, not their title, effort, minutes or health
data. Other members cannot see the private journal ID. No automatic publishing:
the member can unshare from Progress, and removing the workout removes the post.
A club feed displays up to 50 posts from the past 30 days. It does not implement
a friends network, comments, public sharing, or push notification delivery.
