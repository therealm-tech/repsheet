# Architecture

## Overview

RepSheet is a single-page web app backed by a JSON API and a PostgreSQL database. The browser loads
the static front end from nginx, which also forwards `/api/` to the API; the API is the only
component that talks to the database. Commands to build and run it are in the
[README](README.md#getting-started).

```mermaid
flowchart LR
    browser["Browser<br/>(phone)"]
    subgraph webapp["repsheet-webapp image"]
        nginx["nginx<br/>static files + reverse proxy"]
    end
    subgraph api["repsheet-api image"]
        server["repsheet-api<br/>axum"]
    end
    postgres[("PostgreSQL")]

    browser -->|"HTTPS: /, /assets/"| nginx
    browser -->|"HTTPS: /api/v1/…, Bearer token"| nginx
    nginx -->|"HTTP: /v1/… (prefix stripped)"| server
    server -->|"sqlx, TLS optional"| postgres
```

## Components

### `repsheet-api`

The Rust HTTP server in [repsheet-api/](repsheet-api/), built on `axum` with `aide` generating the
OpenAPI document from the handlers. It owns the database schema and applies its migrations
([repsheet-api/migrations/](repsheet-api/migrations/)) on start-up. It is layered so that each layer
only knows the one below:

- [`api`](repsheet-api/src/api.rs) — routes, request and response DTOs, field validation with
  `validator`, and the checks that need the database (an exercise belongs to the user, a set fits its
  exercise). DTOs are the only types serialised to the wire.
- [`domain`](repsheet-api/src/domain.rs) — the vocabulary: modes, load rules, equipment, grips,
  block kinds and the rules a set must follow for a mode and a load rule.
- [`db`](repsheet-api/src/db.rs) — one module per aggregate, running the SQL kept in
  [repsheet-api/queries/](repsheet-api/queries/).
- [`auth`](repsheet-api/src/auth.rs) — password hashing, bearer tokens, and the caller's role.
- [`bootstrap`](repsheet-api/src/bootstrap.rs) — the super admin account, upserted on start-up.

It serves `/openapi.json`, the Scalar reference at `/docs`, and `/healthz` for probes; the last two
stay out of the OpenAPI document.

### `repsheet-webapp`

The React and TypeScript client in [repsheet-webapp/](repsheet-webapp/), served as static files by
nginx ([repsheet-webapp/nginx/](repsheet-webapp/nginx/)). Every API response is parsed with `zod`
before use, so a contract mismatch fails loudly at the boundary. It keeps the bearer token in
`localStorage` and derives everything else from the API: the logging sheet's pre-filled values, the
planned blocks of a workout, the progression charts. A coach plans a session for an athlete on a
page laid out like a workout, with the same block sheet: there, "last time" is the athlete's, read
with `athleteId`, never the coach's own history. The workouts an athlete shares are read-only apart
from the comments on their exercises, and show no "last time" comparison. A workout coached by the
caller opens on the workout page instead, editable but not deletable, in the coach's unit, with
"last time" read with `athleteId` and the exercises' comments. A coach logs the workouts
of a profile they manage on the workout page itself, in the profile's unit, with "last time" read
from the profile's history and no comments; a planned session goes to such an athlete as text,
built in the client and handed to the Web Share API or the clipboard, with nothing on the server.
It is an installable Progressive Web App: a web app manifest and a Workbox service worker are
generated at build time ([repsheet-webapp/pwa.config.ts](repsheet-webapp/pwa.config.ts)), and its
PNG icons are rendered from `public/logo.svg` during the same build.

### PostgreSQL

The single store. Nothing else holds state: the API is stateless and can run as several replicas.

## Data flow

Logging a block, the path that repeats for every block of a workout:

```mermaid
sequenceDiagram
    participant W as repsheet-webapp
    participant A as repsheet-api
    participant P as PostgreSQL

    W->>A: GET /v1/exercises/{id}/performances?beforeWorkoutId={id}&mode={mode}&equipment={equipment}&grip={grip}&perPage=1
    A->>P: sets of this exercise in that mode, with that equipment and grip, in the workout before
    A-->>W: previous performance (prefill)
    W->>A: POST /v1/workouts/{id}/blocks
    A->>A: validate fields (validator)
    A->>P: BEGIN, check workout, exercises and template block belong to the user
    A->>A: check each exercise's mode, equipment and grip, and every set against the mode and the load rule
    A->>P: insert block, block exercises, sets, COMMIT
    A-->>W: 201 BlockResponse (kind derived)
```

Creating or replacing a block, and creating or replacing a template, each run in one transaction:
a failed check leaves nothing behind. `PUT` replaces a block's sets wholesale and its exercises by
`id`: one sent with its `id` is updated in place, even with another `exerciseId`, one without is
created, and one left out is deleted with its sets and comments. A retried request is therefore harmless; `DELETE` answers `204`
whether or not the resource still exists. A comment written while logging a new block is posted
through `/v1/comments` once the block exists, as two requests: a failed comment leaves the block
saved, and the client sends it again against the block it now holds.

Planning a block takes the same path for a coach: `GET /v1/exercises/{id}/performances?athleteId=…`
prefills the grid with the athlete's last time, then `POST /v1/planned-sessions/{id}/blocks` checks
the exercises against those the athlete can use and the sets against the same rules, in one
transaction. The session stays a draft until `PUT /v1/planned-sessions/{id}/status` sends it.

## State and persistence

```mermaid
erDiagram
    users ||--o{ access_tokens : "logs in with"
    users ||--o{ users : "manages (profiles)"
    users ||--o| athlete_invitations : "invited through"
    users ||--o{ exercises : "creates (custom)"
    users ||--o{ exercise_labels : "labels with"
    exercises ||--o{ exercise_labels : "labelled by"
    users ||--o{ templates : owns
    users ||--o{ templates : "plans (as coach)"
    users ||--o{ coaching_links : "is coached through"
    users ||--o{ coaching_links : "coaches through"
    workouts ||--o{ workout_shares : "shared through"
    users ||--o{ workout_shares : "reads (as coach)"
    workouts ||--o| workout_coaching : "coached through"
    users ||--o{ workout_coaching : "coaches"
    users ||--o{ workouts : logs
    templates ||--o{ template_blocks : "plans"
    template_blocks ||--o{ template_block_exercises : contains
    template_block_exercises ||--o{ template_block_sets : "plans"
    workouts ||--o{ blocks : contains
    blocks }o--o| template_blocks : "logged from"
    blocks ||--o{ block_exercises : contains
    block_exercises ||--o{ workout_sets : records
    block_exercises ||--o{ block_exercise_comments : "discussed in"
    users ||--o{ block_exercise_comments : writes
    exercises ||--o{ block_exercises : "performed as"
    exercises ||--o{ template_block_exercises : "planned as"
```

- A **set** is one exercise in one round of a block: `round` orders the rounds, and the fields filled
  depend on the mode the block exercise is counted in (`block_exercises.mode`) and on the exercise's
  load rule. A superset's sets are therefore read round by round (A1, B1, A2, B2…), the order they
  are performed in.
- An **exercise** declares the `modes` it can be counted in (a non-empty set of `reps`, `time` and
  `distance`), a `default_mode` among them and a `load` rule (`none`, `optional` or `required`). It
  likewise declares the `equipment` it can be done with (a non-empty set of `barbell`, `dumbbell`,
  `kettlebell`, `machine`, `cable`, `bodyweight` and `other`) and a `default_equipment` among them,
  and the `grips` it can be held with (a possibly empty set of `pronation`, `supination`, `neutral`
  and `mixed`) with a `default_grip` among them, null exactly when there are none. Table checks keep
  each list a set and its default one of it. A block exercise records the `mode`, the `equipment`
  and the `grip` chosen for it, the grip null when it is not known; a template exercise records all
  three too, next to its target and an optional `note`, the instructions of the template's author.
- A **planned set** (`template_block_sets`) has the shape of a set and belongs to an exercise of a
  planned session. It is never a `workout_sets` row: the history, the progression, "last time" and
  the last-used dates read only what was logged.
- **Exercises** with no owner form the built-in catalog, seeded by the migrations and visible to
  everyone; the others belong to the user who created them. Names are unique per user, built-ins
  included, compared through the SQL function `fold()` (lowercase, accents stripped), which also
  powers the search.
- An **exercise label** (`exercise_labels`) is a short text, 1 to 30 characters, that one user puts
  on one exercise they see, built-in or their own; an exercise holds at most 10 of a user's labels.
  Labels compare through `fold()`: a unique index keeps one per folded text on an exercise, and a
  label added again on another exercise takes the spelling the user already gave it. Deleting the
  exercise or the account deletes its labels.
- A **workout** carries the day it took place on (`performed_on`) and an optional duration, not
  start and end times. Workouts are ordered by day, then by creation for a same day.
- An account has a **locale** (`fr` or `en`). A built-in exercise has a name in each language
  (`name_fr`, `name_en`); a custom one has at least the name its owner typed. The SQL function
  `exercise_name()` picks the name in the caller's locale and falls back on the other.
- An account has a **role**: `user`, or `super_admin` for the accounts that manage the others and the
  built-in catalog.
- A **profile** is a `users` row with no email and no password and a `managed_by`, the coach who
  created it for an athlete with no account, linked to that coach by a coaching link like any
  athlete. Table checks keep the email and the password both set or both null, and a row with no
  email managed. Deleting the coach deletes their profiles and all they hold. A profile cannot log
  in, is not listed with the accounts, and its sessions are sent as they are planned.
- An **invitation** (`athlete_invitations`) is a one-time token for one profile, kept as its SHA-256
  like an access token, valid for 7 days; a profile has at most one, and a new one replaces it.
- A **coaching link** (`coaching_links`) says that an athlete has an account as a coach. It is
  written and removed by the athlete alone, or written with the profile by the coach who manages
  it, and every coach check reads it at request time.
- A **workout share** (`workout_shares`) lets one of the athlete's coaches read one workout. Removing
  the coach deletes their shares, so adding them again starts with nothing shared; deleting the
  workout deletes its shares.
- A **workout coaching** (`workout_coaching`) names the one coach who coached a workout, and whether
  they were paid for it (`paid`). Naming another coach starts unpaid. Like a share, it goes when the
  coach is removed or the workout deleted.
- A **planned session** is a template with a `planned_on` day and an `author_id`, the coach who wrote
  it; it belongs to the athlete (`user_id`). Templates without a day form the template library.
  Deleting the author's account sets `author_id` to null and keeps the session. Its `sent_at` is null
  while it is a draft, and set once its author sends it; a table check keeps it null on a template
  of the library.
- A **comment** (`block_exercise_comments`) belongs to one block exercise and has an `author_id`
  and creation and update times; a block exercise's comments, ordered by creation, form its thread.
  Deleting the block exercise deletes its thread; deleting the author's account sets `author_id` to
  null and keeps the comment.
- Deleting a template, planned session included, keeps the workouts started from it: their
  `template_id` and their blocks' `template_block_id` become null.

## Design decisions

**The block kind is derived, never stored.** One exercise is a simple block, two a superset, three or
more a circuit. Storing it would allow a "superset" of one exercise; deriving it keeps one structure
for the three cases, and the client never asks the user to pick.

**The exercise says how it can be counted; each block picks one way.** A crunch is done for reps one
week and for a minute the next, a rowing machine for distance or for time. A single fixed measure per
exercise would split such an exercise into two catalog entries and its history with them. So an
exercise lists its modes and a default one, and each block exercise records the mode chosen for that
block: it applies to every round, since a column mixing reps and seconds could be neither summarised
nor compared. A set in `reps` mode needs `reps`, in `time` mode `durationSeconds`, in `distance` mode
`distanceMeters`, and the other two are rejected.

**The load is a rule of its own, not part of the mode.** Whether a set carries a weight does not
follow from how it is counted: a farmer's walk is a distance with a required load, a plank a time
with an optional one, a crunch takes none. `weightKg` is therefore required, optional (an extra load,
negative when assisted) or rejected according to the exercise's load rule, whatever the mode.

**The exercise says what it can be done with; each block picks one.** A bench press is the same
movement with a barbell or with dumbbells, and a coach switches between them from one week to the
next. Two catalog entries would split one movement's history and make the user pick between near
duplicates, so an exercise lists its equipment and a default one, and each block exercise records
the equipment used, exactly as it does its mode. A movement that differs, not just its equipment,
stays an exercise of its own: a one-arm dumbbell row is not a barbell row done with dumbbells. The
choice covers every round of the block, and only the load depends on it: the sets follow the same
rules whatever the equipment.

**The exercise says how it can be held; each block picks a grip, or none.** A pulldown is one
movement with the palms away, towards the body or facing each other, and the grip changes the load
much as the equipment does, so an exercise lists its grips and each block exercise records the one
held, exactly like its equipment: for every round, not set by set, since the rounds of a block are
the same movement repeated and a grip changing between them would split one block across curves. A squat or a plank has no grip to speak of: the
list is empty and the block records none. The grip is nullable where mode and equipment are not:
a block logged without one keeps it unknown rather than taking the default, since a guessed grip
would put a set on the wrong curve. Grip width is not modelled: a wide and a close grip stay the
same grip.

**Progress is compared within a mode, an equipment and a grip.** Performances can be filtered by
mode, by equipment and by grip, so "last time" and the pre-filled values of a block come from the
last block counted the same way and done with the same equipment and grip, and the client charts one
of each at a time: twenty reps and one minute never share a curve, and neither do 60 kg on a barbell
and 22 kg dumbbells, nor a supinated and a pronated row. The `grip` filter takes `none` for the
blocks with no grip recorded, which form a series of their own, while leaving it out lists every
grip. The history still lists every performance, each with its mode, its equipment and its grip.

**The Progression tab compares each exercise with its latest performance, in one request.**
`GET /v1/exercise-progressions` lists the exercises the user performed, most recently performed
first, each with one series: the blocks done in the mode, with the equipment and the grip (or no
grip) of its latest performance, and in a block of the same kind, simple, superset or circuit, since
a squat at 60 kg in a circuit says nothing about the 100 kg of a simple block. A point is the best
working value of one day for the exercise's metric, the one the exercise page charts: the heaviest
load for reps with a required load, otherwise the most reps, the longest time or the longest
distance. Each series carries its first point, the latest one before the last 100 days and every one
within them: at most one a day, so the page stays bounded however long the history, and enough for
the client to compute the change over 4 weeks, 3 months or since the start, from the latest point
before the period, and to class each exercise as up, steady, down or not done in it. Reading the
performances of every exercise one by one would cost a request per exercise.

**An exercise's progress keeps its block kinds apart.** The same squat is heavier in a simple block
than in a superset, and lighter still in a circuit, by design: drawn on one line, a circuit reads as
a regression and two blocks on one day as two sessions. So the exercise page charts the simple
blocks as a line and the supersets and circuits as markers of their own, over real dates, and each
performance in its history grid is compared with the previous one of the same block kind, in the
mode, with the equipment and the grip shown: the like-with-like rule of the Progression tab. The
page opens on the latest performance's mode, equipment and grip with that performance selected, so
it starts from the series the tab shows for the exercise. The page compares performances where the
tab compares days: two blocks of one kind on the same day are two points on the page and one, the
best, on the tab. The chart and the grid measure a performance one of three ways: its best
working set in the exercise's metric, its total working reps, or its volume, the sum over its
working sets of reps × kg for reps with a required load, and of the reps, the seconds or the metres
otherwise, whatever extra load or assistance they carry. Total reps are offered only for reps with
a required load: otherwise they are the volume already, and a time or distance exercise has none.
Comparing on the best load, an equal load falls back on the total reps, so a session that adds reps
at the same weight still shows as progress.

**Weights are stored in kilograms.** The user's unit (`kg` or `lb`) is a display preference applied
by the client; history stays consistent if the preference changes.

**Templates hold targets; planned sessions hold sets.** A template of the library is reused week
after week, so it holds a target, free text (`6–8`, `max`, `1 min`), kept with the mode, the
equipment and the grip it is done in, so a block logged from it opens that way; a template exercise
that plans no grip opens a block with none. The weight comes from the user's history, which is what
moves from one week to the next. A planned session is one day for one athlete, and its coach
decides the loads: each exercise holds its sets round by round, in the shape of logged sets and
checked by the same rules, and the block logged from it opens on exactly those cells. Planned sets
live in a table of their own rather than in `workout_sets` with a flag, so that no query on what was
performed can count one by mistake. A planned block with no planned sets opens from its targets, as a
block of the library does: that is what `PUT /v1/templates/{id}` leaves of a planned session, a
template request carrying targets only. A workout block keeps a link to the template block it was
logged from, which is how the client knows which planned blocks remain; updating a template keeps a
block's identity when the request carries its `id`, so that link survives edits. A logged block keeps its exercises' identity
the same way, which is what keeps their comments when the athlete corrects a set, or replaces the
exercise with the variant actually performed: the thread is about that slot of the block, whatever
the exercise is called. The client keeps whatever values of the replaced exercise the new one can
hold, its choices where offered and its sets as the new mode and load rule allow, and the API
checks the result like any other write.

**A plan gives instructions; a workout holds a conversation.** A template exercise carries one
`note`, the instructions of whoever wrote the plan (`tempo 3-1-1`, `close grip`), as part of the
plan like its target: there is one author, so one field. In a template of the library, the client
shows it while the block is logged and never copies it into the workout: the same instruction would
repeat in the history every week and bury what actually happened. A coach's note in a planned
session is addressed to the athlete for that one day, so it starts the conversation instead: when
the athlete logs the block, the API copies it as the first comment of the matching exercise, written
by the coach, and the athlete answers in that thread. Exercises match by their rank among those of
the same exercise, so an exercise added or removed around them leaves the others matched. The copy
is made once: editing the note afterwards changes the plan, not a thread already started. A logged exercise carries a thread instead, because two
people write about it: the athlete says how it went (`shoulder twinge`), a coach answers (`drop to
75 next week`). Each comment keeps its author, so the client tells the athlete from their coaches
and shows a comment whose author's account is gone without a name. A comment hangs off the block
exercise rather than the workout's own `note`, so it shows in that exercise's history next to the
sets it is about. Comments have their own endpoints (`/v1/comments`), not a field of the block:
whoever reads the workout comments, which for a coach is not the right to change the workout.
An author edits their comments; they or the workout's owner delete them, so the athlete keeps the
last word on their own record. A template made from a workout leaves its comments behind.

**A coach is a link between two accounts, not a role.** Any account can coach any other, and an
athlete can have several coaches, so a coach is not a kind of account: `Role` stays about
administration. The athlete adds a coach by the email of their account, with no acceptance step,
because the link only grants the coach access to the athlete's data and asks nothing of the coach.
The athlete removes it alone and the coach loses access at once: nothing is cached, every request a
coach makes checks the link. Adding by email tells the caller whether an account uses that email;
sign-up already does, so this reveals nothing new.

**An athlete without an account is a profile, not a separate kind of record.** A coach also coaches
people who never install the app. Storing them as `users` rows, with no credentials and the coach as
manager, lets everything that hangs off an athlete work unchanged: planned sessions, workouts,
"last time", the coaching link that every coach check reads. The coach then writes for the profile
through the same endpoints as for themselves: a workout is created for it with `athleteId`, and each
write on an existing one is allowed to its owner or to the coach managing it (`acts_for()` in
SQL), with the exercises the profile may use, the built-in catalog, since it owns none. A generic
"act as" header would open every route, tokens and coaching included, to the coach by default, where
an explicit parameter opens only what a coach must do for the athlete.
Nobody else sees a profile, so its sessions skip the draft state, and the coach reads all its
workouts, not only those shared. There is nobody to read comments either: the client shows none on
a profile's workouts. Sending a session to such an athlete is a text message the client composes,
not a public page: there is no unauthenticated route to secure and no link to revoke.

**An invitation turns the profile into the account, rather than copying it.** Signing up with an
invitation sets the profile's email, password and preferences and drops its manager: the row keeps
its id, so its workouts, planned sessions and coaching link stay attached with nothing to move.
Logging in with it instead moves the profile's workouts and sessions to the existing account, links
its coach, and deletes the profile. Either way the coach stops managing the athlete and becomes a
coach like any other, so the workouts they logged for the profile are shared with them on the way:
they keep reading what they wrote, and the athlete may unshare it. The token is used up in the same
transaction as the claim, so a failed sign-up (an email already taken) leaves it valid.

**An invitation token never goes in a URL.** The token is a credential, and a URL lands in access
logs, traces and browser history. The API takes it in request bodies only: reading an invitation is
a `POST /v1/invitation-lookups` rather than a `GET` on a path holding the token, and accepting one a
`POST /v1/invitation-acceptances`. The link the coach shares is `/invite#<token>`: a browser never
sends a URL's fragment to a server, in the request or in a `Referer`, so the token reaches nginx
only inside the API call's body. Since an invitation is only ever named by
its token, creating one answers `201` with no `Location`.

**A coach merges a profile into an account without the athlete's step.** When the athlete already
has an account and added the coach, the coach sees them twice: the profile and the account. The coach
merges the profile into that account themselves, the same merge as logging in with an invitation,
with its invitation deleted along with it. Having added the coach is the athlete's consent: a coach
can only merge into an account that has them as a coach, and only a profile they manage; any other
pairing answers `404`, so the call tells nothing about a profile or an account the caller does not
see.

**A planned session is a dated template.** A coach's plan has the shape of a template, blocks of
exercises with modes, equipment and grips, plus a day. Storing it as a template with `planned_on`
and `author_id` reuses the block structure, the validation, and the links a workout already keeps to
its template and template blocks, which is what tells whether the session was logged and which
planned blocks remain. A separate table would duplicate the block structure and the logging path.
The coach writes it the way a workout is logged, block by block
(`/v1/planned-sessions/{id}/blocks`), so the session is a draft while it is written: its athlete
does not see it, in the list, by id, as a template or through its blocks, until the coach sends it
(`PUT /v1/planned-sessions/{id}/status`). Sending is a state of the session rather than an action
endpoint, and it is one way: once the athlete may have seen or logged it, it stays sent, and the
coach keeps editing it in place. The session belongs to the athlete, who logs from it like from any template and
may edit or delete it; it stays theirs when the coach is removed. Planned sessions are listed apart
(`/v1/planned-sessions`) and kept out of the template library, which is for reusable plans. A coach
plans with the exercises the athlete can use, the catalog and the athlete's own, since the athlete
could not log an exercise private to the coach.

**A coach sees what they planned, coached or were shared, nothing else.** While linked, a coach
lists, reads, edits and deletes the planned sessions they wrote for the athlete, and reads the
workouts logged from them, sets included: planning a session is what grants that read. Any other
workout is private until the athlete shares it with that coach, one workout and one coach at a time,
or names them as its coach. A shared workout is read as an outcome, without editing it, though the
coach comments on its exercises; the coach a workout names also edits its details and its blocks,
since the session was theirs to run, but never deletes it, shares it or names another coach. The "last time" a coach plans from is read from those same workouts
(`coach_reads_workout()` in SQL), so it can be older than the athlete's real last time: seeing more
would be a grant the athlete never gave. The athlete's templates and
exercises, the sessions another coach planned and the workouts logged from them stay private. Every
read checks both the grant and the link, so removing a coach cuts both at once, and their shares are
deleted with the link rather than kept dormant: adding the same coach back later shares nothing the
athlete did not choose to share again.

**Who coached a session is the writer's word; whether it was paid is the coach's.** A coach who does
not plan still coaches sessions and gets paid for them, so the athlete names the coach on the workout
(`PUT /v1/workouts/{id}/coach`, or `coachId` on creation), among their own coaches, and the coach
alone records the payment (`PUT /v1/workouts/{id}/payment`). Both are resources of their own rather
than fields of the workout: whoever writes the workout's details may not touch the payment, and the
coach who records the payment may not change who coached. A session has one coach, so the coaching is
one row per workout, and naming a coach grants them the read a share would, since a coach cannot
bill a session they cannot see. A shared workout is not billed: athletes share sessions they did
alone for an opinion, and those would fill the unpaid list. The coaching and its payment show to the
workout's writer and to that coach only; another coach reading the workout through a share sees
neither. A profile's sessions are coached by its manager, whom the client names on every workout it
logs for it. The unpaid list (`/v1/coached-workouts?paid=false`) and each athlete's
`unpaidWorkoutCount` cover the athletes the coach still coaches: removing a coach removes their
coachings with the link, as it does their shares.

**Labels belong to the user, not to the exercise.** A label says how one person organises their
training (`programme A`, `knee-friendly`, the machines of their gym), so it is stored per user and
per exercise, which lets everyone label the shared catalog without seeing each other's labels; a
coach included, since their labels say how they organise their own exercises. They are not a field of
the exercise: a super admin editing the catalog would otherwise edit everyone's labels. An exercise's
labels are replaced together (`PUT /v1/exercises/{id}/labels`), so a retried request is harmless,
and `GET /v1/exercises?label=…` filters on the server, where the picker's search and its first 50
matches are computed.

**Tokens are opaque and stored hashed.** A login returns 256 random bits; the database keeps their
SHA-256. Unlike a self-contained JWT, a token can be revoked (`DELETE /v1/tokens/current`) and
expires server-side, with no signing key to manage. The cost is one indexed lookup per request.

**Workouts are dated, not timed.** Most sessions are logged after the fact, sometimes days later and
out of order, so a workout records its day and an optional duration rather than timestamps taken
when the app was opened. "Last time" for a workout is the workout that precedes it in that order
(`beforeWorkoutId`), not the most recent one, so logging an old session late compares it against the
right one.

**The super admin comes from the configuration.** `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`
are applied on every start-up: the account is created if missing, and otherwise gets that password
and the super admin role back. A deployment can therefore never lose its last administrator, and
rotating the password is a configuration change. Other super admins are promoted through the API;
none can demote or delete themselves.

**The language belongs to the account, and the API localizes exercise names.** The client sends the
detected language on sign-up and changes it through the preferences endpoint, so the phone and the
desktop agree. The API returns each exercise's name in that language, which keeps clients free of
catalog translations and makes the search match either language. One column per language is the
simplest model for two languages; supporting a third means a migration adding its column, not a new
table. Error responses stay in English: they are for developers, and the client translates them from
the problem `type` and the HTTP status.

**Built-in and custom exercises share one table and one API.** A super admin edits the catalog with
the same endpoints a user edits their own exercises with. Three rules protect history: a mode the
exercise was logged in cannot be removed from it (`409`, problem type `mode-locked`), nor can
equipment it was logged with (`409`, `equipment-locked`) or a grip it was held with (`409`,
`grip-locked`), and an exercise referenced by a workout or a template cannot be deleted. Template
exercises counted in a mode, or done with equipment or a grip, that is removed move to the new
default one, or to no grip when none is left, since a plan is not history. The load rule can change at any
time: it applies to the sets written from then on, including those of a logged block being edited.

**SQL lives in `.sql` files.** Queries are loaded with `include_str!`, so `sqlfluff` lints them like
the migrations and the Rust code reads as calls, not strings. They are checked at runtime rather than
by `sqlx`'s compile-time macros, so building needs no database.

**Two images.** The API ships as a static musl binary on a distroless image, with no shell and no
package manager; its health check runs the binary itself (`repsheet-api healthcheck`). The front end
is plain static files, so nginx serves them and proxies the API, which keeps both on one origin and
spares the API from CORS.

**The service worker caches the shell, never the data.** It precaches the built front end (HTML,
JS, CSS, fonts, icons), so the installed app starts without waiting on the network, and it routes no
request to `/api/`: API calls always reach the server, and a cached answer can never show a workout
that has since changed. Navigations to `/api/` and `/healthz` are excluded from the shell fallback,
so the service worker never answers them with `index.html`. Updates are automatic: a new service
worker activates as soon as it is installed, without a prompt, and the new front end takes effect at
the next launch rather than reloading a page that may hold an unsaved set. This only works because
nginx serves every unhashed file (`index.html`, `sw.js`, `registerSW.js`, the manifest) with
`Cache-Control: no-cache`; only the content-hashed `/assets/` are cached for good.

**The Helm chart deploys the application, not its database.** [charts/repsheet/](charts/repsheet/)
runs the two images as Deployments and only hands the API a `DATABASE_URL`. Backups, upgrades and
high availability of PostgreSQL belong to whatever operates it, a managed service or an operator; a
database bundled in the chart would tie its lifecycle to every upgrade of the application. The chart
carries its own version, and its `appVersion` names the release of the images it deploys.

## Invariants and constraints

- Every query on user data filters by the authenticated user, or for a planned session by its
  athlete once it is sent or by its author while the coaching link exists, and for reading a workout by its owner or
  by a linked coach who planned its session, coached it or was shared it, and for writing a workout's
  details and blocks by its owner or the linked coach who coached it (`edits_workout()` in SQL, which
  each workout response reflects as `editable`); deleting a workout, naming its coach and sharing it
  stay with its owner (`acts_for()`). The coach managing a profile reads and writes its workouts as
  its owner would. A resource the caller cannot see answers
  `404`, never `403`, so its existence does not leak. `403` answers a super-admin-only action
  attempted by a user, a coach action naming an athlete who does not have the caller as a coach
  (`not-coach`), with the same answer whether that account exists or not, and an action reserved to
  the manager of a profile naming an athlete who has an account (`not-manager`). Merging a profile
  into an account is the exception: it answers `404` to any pairing it refuses.
- Exercise labels are read and written by their user alone: every query on them filters by the
  caller, with no coach or super admin exception.
- A comment is read and written by whoever reads its workout, under the rule above, and goes with
  that access: a removed coach no longer sees their comments, which stay on the athlete's record.
  Only its author edits it, and only its author or the workout's owner deletes it; anyone else who
  reads it gets `403` (`not-author`).
- Every error response is an RFC 9457 problem document (`application/problem+json`) with a stable
  `type` URN, unknown paths (`404`) and methods (`405`) included; validation failures list the
  offending fields by their JSON path (`exercises[0].sets[2].reps`).
- A block or template exercise is counted in one of its exercise's modes, done with one of its
  equipment and held with one of its grips or none. No table check can see across the two tables:
  the API checks it on every write, and refusing to remove a logged mode, equipment or grip keeps it
  true afterwards. A block may hold the same exercise more than once, done differently.
- A block's `position` orders it in its workout or planned session. Moving one
  (`PUT /v1/workouts/{id}/blocks/{blockId}/position`, and the same under
  `/v1/planned-sessions/{id}`) locks the blocks of its parent, then puts it at its place and
  renumbers the others from 1 in one statement, so positions are contiguous and unique after a move
  and a concurrent move waits its turn. A deleted block leaves a gap until the next move; the order
  is kept. A template's blocks take their positions from their order in the `PUT` that replaces it.
- Every collection endpoint is paginated (`page`, `perPage` ≤ 100) and returns
  `{ items, page, perPage, total }`.
- A migration that has been applied is never edited: `sqlx` checksums them and refuses to start on
  a mismatch.
- Every API replica applies the migrations on start-up, under a PostgreSQL advisory lock taken by
  `sqlx`: replicas starting together apply them once, and the others wait, then find them applied.

## Limitations

- The client needs the network for data: the installed app opens offline, but shows no workout and
  cannot log one until the API is reachable again.
- There is no password reset and no email verification; an account is an email and a password.
- One weight unit per user, applied to every exercise.
- A coach's custom exercises cannot be used in a planned session: the athlete could not see them.
- A coach plans from the athlete's last time among the workouts they read, not from the athlete's
  whole history.
- A sent planned session cannot go back to draft.
- Nothing notifies an athlete of a new planned session or comment, or a coach of a logged session or
  a reply; each sees it the next time they open the app.
- A thread comes whole with its workout and with each performance of the history, unpaginated.
- The exercise picker lists the first 50 matches of a search, and offers the first 100 labels as
  filters.
