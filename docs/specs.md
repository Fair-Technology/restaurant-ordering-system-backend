# Restaurant-ordering-system — what the product is and the rules it runs on

This is the **current-truth spec** for the restaurant ordering platform: what
has been decided, organised by subject so a rule can be looked up without
reading the file end to end. It is the source a ticket is cut from.

**What belongs here:** durable product law and the configuration numbers that
are product decisions. **What does not:** how any of it is implemented. That
lives in the code.

**This is the only specification document.** Everything ruled out of scope, with
the reason, is in §22 — if a feature seems missing, check there before assuming
it was forgotten. Open work is tracked on the kanban board, not in this file.
The 2026-08-27 audit of the pre-spec code was reconciled on 2026-11-13: every
conflict it named is resolved (built the decided way, or superseded by a later
decision here) and everything it listed as missing is built, except the
link-preview / `noindex` work (§16).

**Decided in the design interview of 2026-08-26/27 (session
`b7830bf6-afd2-4617-b9f2-bcb61c312187`).** Edit this file in place to say the
new truth; when a change is non-obvious, also write a note in
`wiki/work/decisions/` saying why.

---

## 1. What the product is

An **online ordering system that a restaurant clips onto its own website.** A
restaurant owner signs up, builds a menu, and gets a link — `<domain>/shops/<slug>` (the "shop link") —
which they link from their existing site. Their customers follow the link,
order, and pay the restaurant directly. Manish runs the platform and charges
each restaurant a monthly subscription. He takes no commission and never
handles the customer's money.

It is **not a marketplace.** The root page simply lists every restaurant, with
no special design, because it isn't advertised (Manish, 2026-09-30). There is no
search, ranking or cross-restaurant discovery beyond that plain list. Diners
reach a storefront through the restaurant's own link (e.g. Ma Pasta's website
links to its storefront), so each storefront's design is what matters.

Three groups of people use it, each through their own web app:

| Who | Their app | What they do |
|---|---|---|
| **Customer** | storefront (`restaurant-ordering-system-storefront`) | Follows a restaurant's link, orders, pays. No account, ever. |
| **Restaurant owner and staff** | admin (`restaurant-ordering-system-admin`) | Menu, orders, tables, staff, subscription, settings. |
| **Platform operator** | superadmin (`restaurant-ordering-system-superadmin`) | Plans, limits, roles, allergen and tax lists, all restaurants, audit. |

All three talk to one backend (`restaurant-ordering-system-backend`). A fifth
repo (`rs-e2e`) holds the end-to-end browser tests and the daily contract check
against the deployed dev environment. The check goes red only when a live spec
or committed snapshot cannot be fetched, or a frontend calls a route the live
API lacks; a frontend's committed `openapi/swagger.json` merely differing from
the live spec is a warning (app named, brief diff, how to refresh), not a failure.

**Germany first, global by design.** The pilot is Ma Pasta (`www.mapasta.de`),
a friend's Italian restaurant in Germany that is already trading — its Shop
button will point at `<domain>/mapasta`. Australia and other markets later.
Currency, time zone, tax and address handling are built to support that from
the start (§14).

### Built on the existing code, not from scratch

The four repos at `~/FairTech/restaurant-ordering-system` (≈330 commits, last
touched March 2026) are the starting point. They are on exactly the chosen
stack — React + Vite + Tailwind front-ends, Azure Functions backend, Cosmos DB,
Blob storage, TypeScript strict, Entra External ID via MSAL, Stripe — and
roughly two thirds of the platform spine already matched this spec; the rest has
since been built or reshaped.

**Copyshop-system is untouched.** Its lessons are carried over; its code is
not, and it is never refactored to share anything with this product.

### Restaurants only, on a reusable spine

The product is marketed and built for restaurants. The platform underneath —
sign-up, tenants, subscriptions, limits, staff, audit, superadmin, deployment —
is generic, so a second vertical (a florist, a bakery) later costs only its own
vertical-specific part. But no feature in this spec is made generic to serve a
vertical that does not exist yet.

### Five separate repositories, not a monorepo

Mirroring copyshop: a plain container folder, five independent git repos, no
shared tooling. **A change is never atomic across two of them.** A feature that
needs a backend field and a screen that reads it is two commits with a window
where one has shipped and the other has not. Plan for it.

### Where a test lives

A test that fakes the backend (mocks or stubs the API) lives in its own app's
repo (rs-storefront, rs-admin, rs-superadmin or rs-backend) and runs before that
app deploys. A test that needs the real backend running, or that exercises two
apps together, lives in `rs-e2e`. Never split one test's assertions across two
repos.

`rs-e2e` covers the storefront header's compact and hamburger-menu states
(`tests/customer/header-compact-and-menu.spec.mjs`) and the admin
logo-includes-name toggle (`tests/admin/logo-includes-name.spec.mjs`).

---

## 2. Money and tax

### Money is whole cents, never a decimal

Every amount — stored, computed, sent — is an integer count of minor units.
€12.34 is `1234`. Percentages (VAT, discounts) resolve with one rule in one
place: **round half up.** Front-ends format for display and never do
arithmetic on money. This includes client-side state such as a shopping
cart: line prices are held as integer cents, never as decimal euros.

### Prices are VAT-inclusive; tax is extracted, never added

The number the owner types is the number the customer pays. €10 is €10. The
tax is a portion *of* that number:

```
vatAmount = round_half_up(gross × rate / (100 + rate))
```

Getting this backwards overcharged copyshop customers by 19%; hence the rule is
absolute and has no exceptions — dishes, delivery fees, surcharges.

### The rate comes from the dish's tax class, and the model keeps room for more

**Germany no longer taxes food differently by how it is served.** From
1 January 2026 all food is 7% — eaten in, collected or delivered alike — and
beverages stay at 19%. The previous split (19% eat-in, 7% takeaway) is gone.
Legal basis: `Steueränderungsgesetz 2025`, passed 4 December 2025 and approved
by the Bundesrat on 19 December 2025, with implementation detail in the BMF
letter of 22 December 2025.

So in Germany the fulfilment mode is irrelevant to tax. The model keeps the
dimension anyway, because the platform is meant to work in other countries and
several of them — including Germany until nine months ago — do split by mode.
Retrofitting that dimension later would mean recomputing the tax of every order
already taken, which is the one thing that cannot be undone.

- **Tax classes are a platform-owned list per country** (§13), like allergens.
  Adding one is a superadmin data change, not a deploy.
- **Each country has a rate table: tax class × fulfilment mode → rate**, and a
  restaurant inherits its country's table. Germany's rows hold the same value
  across all three modes.
- **Every rate row carries an effective-from date.** A rate change is a new row,
  never an edit — otherwise changing a rate silently rewrites the tax on orders
  already invoiced. This also handles the grace periods these transitions come
  with: the BMF let restaurants leave their tills at 19% for the whole of New
  Year's Eve 2025 rather than switch at midnight.
- **A new rate's "Starts on" is a date, anchored at local midnight in the
  country's time zone** — DE = `Europe/Berlin` — never the superadmin's browser
  time zone, and correct across DST *(decided 2026-11-30, Manish)*. The rates
  table shows each row's date in the country's time zone too, omitting the
  time unless the stored instant isn't exactly local midnight there (older
  data) — in which case the time is shown too, still in the country's zone.
  Existing rows are display-only; this never rewrites a saved `effectiveFrom`.
- **The settings screen collapses while a country's columns are identical** —
  one rate per class, no grid. The mode dimension only surfaces where a country
  actually uses it. No German restaurant should ever see a matrix of repeated
  numbers.
- **Every dish owns its tax class** *(changed 2026-10-12, Manish)*. A category's
  class (Pizza → Food, Drinks → Beverage) is only the **suggestion for new
  dishes**: the dish's tax box fills in from its first category and the dish
  keeps its own copy. Changing a category, or listing a dish in a second
  category, never re-taxes it. The box is shown in every wizard mode. An amber
  note appears when a chosen category suggests a different class ("Kids suggests
  Food (7% VAT). This dish uses Beverages (19% VAT)."). The category editor opens in a
  drawer over the category list (no separate edit page, no permanent side column)
  and has "Apply to all dishes in this category" for a section that was set wrong.
  Existing dishes got their own copy by a one-off script (61 dishes on dev,
  2026-10-12; `scripts/convert-dish-tax-classes.ts`, dry run unless `--apply`;
  run it once against any other environment's database after deploying). Why:
  [[dish-owned-tax-class]].
- **Tax classes are named for what is sold, never for their rate** — "Speisen",
  "Getränke" — so a rate change is one dated superadmin row, not every
  restaurant re-tagging every dish (Manish, 2026-10-02). Where the owner picks a
  class (category or dish), the dropdown shows the current rate beside
  the name, e.g. "Speisen (7 % MwSt.)" / "Food (7% VAT)"
  — the en-dash form "Speisen — 7 %" was dropped 2026-11-29 (Manish) because it
  read like a minus sign. Why: [[german-gastronomy-vat-2026]].
- **New category creation requires an explicit tax class (decided 2026-11-27,
  Manish)**: the "New category" dialog no longer preselects the platform default
  tax class. The owner must pick one before the category can be created — a
  Getränke category silently inheriting the Speisen 7 % default (and tagging
  every dish added to it) was the bug this closes. Only affects the create
  dialog; editing an existing category still shows its own saved class.
- Collection and delivery are both "taken away"; dine-in is "eaten in". Kept as
  distinct modes even though Germany treats them alike.
- Delivery fees and any surcharge carry their own rate, set by the restaurant.
- **Built (decided 2026-10-13):** a separate **"Delivery" tax class at 19 %** is
  the default for delivery fees, replacing the Speisen 7 % default. Its own
  class, not Getränke, so each rate can change alone. See
  [[delivery-fee-tax-class]].

> **Built: 8b (2026-10-09, pushed and deployed to dev); Delivery class always
> used since 2026-10-13.** The delivery fee is its own invoice line, always at
> the country's **Delivery** class ("Delivery (19% VAT)" in Germany) — never
> Speisen. The per-shop setting `deliveryFeeTaxClassId` is deprecated and always
> null; the Settings → Delivery class picker is retired.

**Germany's seeded classes: three.** *Food* at 7%, *Beverage* at 19% and
*Delivery* at 19% (the delivery fee's own class) — and that is the whole table —
**no beverage gets the reduced rate.** Not milk-based
drinks, not tap water.

This was an open question and is now settled. Published guidance disagreed,
because the 7% on milk and water comes from the VAT act's list of **goods**,
while a restaurant serving a drink performs a **service** — and the service side
has no reduced beverage rate. IHK Darmstadt was right; tax-software sources
listing milk at ≥75% and tap water at 7% were describing the goods rate, which
does not reach a restaurant's menu.

The practical consequence is a simpler catalogue than first designed: no
*Milk-based beverage* or *Alcoholic beverage* class for Germany, so a category is
either food or drink and nothing else.

### A combo splits its VAT across its components, with an official shortcut

A combo ("any pizza plus a drink for €12") mixes rates in one line, so its tax is
computed from **its components' own rates, apportioned by their share of the
price** — never from the combo as a single thing.

Germany offers a formal alternative. The BMF letter of 22 December 2025 says that
for splitting the total price of a *Kombiangebot* of food including drinks —
naming buffets and all-inclusive offers — *"ist es nicht zu beanstanden, wenn der
auf die Getränke entfallende Entgeltanteil mit 30 Prozent des Pauschalpreises
angesetzt wird."* "Nicht zu beanstanden" is the standard formula for a
simplification the tax office commits not to challenge, so **30% is a fixed
official figure, not an example.**

**The platform offers both: component apportionment by default, and the flat 30%
as a per-combo option**, labelled in the interface as the BMF simplification
("BMF-Vereinfachung (30 % Getränke) – bitte mit Steuerberater abklären"),
offered to German restaurants only, off by default, and applied only when the
diner picks a drink and something else. Component apportionment weighs each
picked dish by what it would cost on its own right now (offer price, size and
extras included). *Built 8e (2026-10-09).*
Component-based is nearly free because every item's price is already known, and
it is always defensible. The 30% rule exists for the bundle whose drink was never
separately priced — a buffet — and refusing it would force a restaurant to invent
a price it does not use.

⚠️ The BMF wording names buffets and all-inclusive offers. Whether it extends to
a combo whose items each have their own menu price is arguable, and an accountant
should confirm before a restaurant relies on it.

### VAT is per line, not per basket

A basket mixes rates. Each line's tax is extracted separately and summed. A
discount reduces the taxable base: VAT is extracted from what the customer
actually pays, spread across lines in proportion to value.

### The server recomputes every price

The basket lives in the customer's browser and its prices are indicative. At
checkout the server revalidates every line against the live menu — price,
availability, the restaurant's LIVE state. Any difference is shown plainly and
needs one confirmation before payment. No customer is charged a figure they
did not see; no restaurant sells at a price it retired.

### No money ever touches the platform

Customer payments go **straight to the restaurant's own Stripe account** as
Stripe Connect direct charges with a zero application fee. The restaurant
carries the card fees and the chargeback risk — this is said plainly when
selling. The platform never holds funds, never refunds on a restaurant's
behalf, and never moves value between restaurants.

---

## 3. Fulfilment

### Three modes, independently switchable

**Collection**, **delivery by the restaurant's own driver**, and **dine-in at a
table.** A restaurant switches each on or off, sets hours per mode, and each
has its own tax treatment. Ma Pasta launches with collection and dine-in only.

### The customer picks the mode at checkout

The menu page asks nothing about fulfilment mode and shows no hint about it: no
mode buttons, no postcode box, no fee or minimum line in the cart. The choice is
made at **checkout** — collection is preselected, choosing delivery shows the
postcode field there, and the delivery fee, minimum order and estimated time all
appear at checkout once it is chosen. The choice is presented as two selectable boxes with a radio mark, one per mode; an unknown delivery fee reads "fee depends on postcode" until a postcode is resolved. A scanned table QR is the one exception:
it pre-selects dine-in and hides the question entirely, on the menu and at
checkout alike. The normal shop link **never offers dine-in** — only a table QR
can start a table order.

A guest at a table can tap "Not at table n? Collect instead" to switch the order
to collection. That does **not** forget the table: the session is kept (so it
survives menu navigation and a reload), a quiet note says "Changed to
collection. This order is no longer for table n." and a "Back to table n"
button undoes the switch without rescanning. Undoing never extends the original
2-hour scan lifetime. The note and the way back disappear on undo, on a placed
order, when the 2-hour window elapses, or when a new table QR is scanned; if
the restaurant turns dine-in off, both are hidden.

Outside a table session no mode is chosen yet, so the menu shows every dish
available in **any** of the restaurant's offered non-table modes (collection
and/or delivery). A dish unavailable in every offered non-table mode is still
hidden entirely. A dish not offered for delivery carries a small "Keine
Lieferung" / "Not for delivery" label on its menu card — only when the
restaurant offers delivery at all, and never for a guest on a table QR session
(dine-in never shows delivery information). The label itself is always in the
page's own language, even when the dish's menu text is in a different language
than the page (e.g. a German-only shop viewed on the English page).

Each dish can additionally be marked as available or not per mode (a draught
beer that cannot leave the building) — an availability rule, never a tax source.

> **Changed 2026-11-28 (Manish).** Until this date the mode was chosen up front
> on the menu, before the basket was built, on the reasoning that the delivery
> fee and minimum order — the things that actually change the total — should be
> visible while the basket is built, not discovered at checkout. That is
> superseded: the choice (and the item-level conflicts it can create, below) now
> surfaces at checkout instead, where the basket is already final and conflicts
> can be resolved line by line.

> **Built 2026-11-28: item-level conflicts at checkout (storefront only; no
> backend API changed).** Nothing is ever removed without the guest's own action.
> - A basket item not offered for delivery, with delivery chosen at checkout, is
>   highlighted "Nicht für Lieferung" / "Not available for delivery", and the guest
>   is offered **Remove** or **Switch to pickup**. The pay button is disabled
>   until it is resolved.
> - The same pattern — say why, disable pay, offer a path to collection — applies
>   to a postcode outside the delivery zone and to a delivery total below the
>   postcode's minimum order.
> - A line flagged only because the chosen mode can't deliver it never also
>   triggers the generic "Your basket has changed" notice (that notice still
>   fires for a genuinely sold-out line, or any other line-level problem). The
>   checkout totals are hidden, not shown as a misleadingly small figure, while
>   any such conflict is unresolved.

### Delivery: postcode zones

A restaurant lists the postcodes it delivers to. **Each postcode carries its own
delivery fee and its own minimum order value.** The customer's address is
validated against the list before payment; an out-of-range address is offered
collection instead. No radius, no map drawing, no driver app, no live tracking.

> **Built: 8b (2026-10-09, pushed and deployed to dev; delivery is off for every
> restaurant until it switches it on).**
> - **The postcode is asked at checkout, once the diner chooses Delivery** (changed
>   2026-11-28; the original 8b slice of 2026-10-09 asked it the moment Delivery
>   was tapped on the menu, so fee and minimum showed while the basket was built).
>   The mode choice itself is also made at checkout now, and fee, minimum and
>   estimate show there; the menu shows none of it. Street and town also come at
>   checkout. A postcode not on the list offers collection instead.
> - **Postcodes are stored as text, normalised:** spaces removed, upper-cased;
>   in Germany exactly 5 digits with any leading zero kept (`01067`).
> - **The diner's typed postcode is format-checked before the zone lookup (decided
>   2026-11-28).** A postcode that doesn't match the shape for the shop's country
>   (Germany: not exactly 5 digits) shows "Please enter a 5-digit postcode." /
>   "Bitte geben Sie eine 5-stellige Postleitzahl ein." — not the "we don't deliver
>   here" message, which is reserved for a well-formed postcode that is genuinely
>   outside the zone list. The format is looked up by the shop's `countryCode` in one
>   place in the storefront (`src/utils/delivery.ts`); a country with no format
>   defined skips the check. Only Germany has a format defined today.
> - **The postcode's minimum compares the dishes only, without the fee, and
>   replaces the shop-wide minimum** for delivery orders. Collection and table
>   orders keep the shop-wide minimum.
> - **Each dish can be marked "Not offered for" a mode** (a draught beer: not for
>   delivery). It is hidden from the menu only when unavailable in every offered non-table
>   mode (see "The customer picks the mode at checkout"), and the server refuses it.
> - **A zero delivery fee shows "Kostenlose Lieferung" / "Free delivery" in place of the
>   amount** everywhere the fee line appears to a guest (the postcode summary and both checkout
>   summary steps) — never a literal "0,00 €". Decided
>   2026-11-28.
> - **A zero minimum order is left out of those same guest-facing lines entirely** — no
>   "Mindestbestellwert 0,00 €" placeholder. A minimum above 0 is always shown. Invoices are
>   unaffected by either rule.
> - Built: the shop's delivery-zone activity log entry lists each postcode with its fee and minimum order, not just the postcode, since those are the amounts diners pay.
> - **The owner's "Add postcode" editor (Settings > Orders > Delivery) validates inline,
>   decided 2026-11-29.** A new row starts neutral; an error ("Enter a 5-digit postcode." /
>   duplicate postcode / fee or minimum order above the server's cap — €100.00 fee, €1,000.00
>   minimum) shows directly under the field once it's blurred invalid or Save is pressed
>   (the cap errors show as soon as the amount is too high), with a red border and
>   `aria-invalid`/`aria-describedby`. Save itself is never disabled — pressing it with errors
>   present saves nothing, reveals every error, and focuses the first invalid field (or the
>   "Add postcode" button when "Offer delivery" is on with zero postcodes, where the existing
>   notice turns red).
> - Why: [[delivery-zones-and-fees]].

### Dine-in: pay now, table attached

Table ordering is **collection with a table number** — the customer checks out
and pays immediately, exactly like collection. There are no running tabs, no
paying at the till afterwards, no bill-splitting. This keeps the platform out
of German cash-register law (the certified security element and its
record-keeping duties).

**Table numbers are plain text in the link** (built in slice 5, 2026-10-07).
The QR on each table opens `<storefront>/shops/<slug>?t=<table>`, where the
table is free text: 1–10 letters, digits, spaces or dashes ("7", "Terrasse 3").
There is **no table list** — admin's "Tables & QR codes" page turns whatever the
manager types into QR PNGs and printable A6 cards, and **saves nothing**. "7"
and "07" are simply different tables. A scan binds the table to that browser
tab for **2 hours**, tidies `?t=` out of the address bar and skips the mode
question; a badly formed link shows a notice and the pickup menu. The menu
page itself looks the same as for any guest: the "Not at table {n}? Collect
instead" / "Nicht an Tisch {n}? Zur Abholung" link lives only on **checkout**, as
a quiet small grey underlined line at the bottom of the Basket card, on the same
row as "Add more dishes" (right-aligned on desktop, on its own line below it on
a phone), and switches back to collection. It stays reachable when the basket
has no items to add more of: the empty Basket card and the empty-basket page
both show it too. Table orders are **paid online like
every order** (§8) and still need name, email and phone.

**Table sign badge** (replaces the plain "Ordering for table N" line). A guest
on a table session sees a square-ish badge in the restaurant's accent colour
(on-accent text colour), with a small "TABLE" / "TISCH" kicker above the large
table name. It is the badge only: no separate caption or surrounding card. Its
accessible name is still the translated "Ordering for table N" string
(`role="img"`). It appears on checkout and the diner's
order page only. It no longer appears on the storefront menu, and not in the
cart dropdown's compact mode line either. It widens for
labels up to 10 characters. On **checkout** specifically, the badge is a
smaller variant (about 52x52px, with about 24px table-number text) placed
**inline** on the same row as the "Your order" heading, right after it and
vertically centred, rather than on its own row (the "not at this table" link is no
longer beside it; see above); the diner's order page keeps the original larger badge on its own line. At narrow widths, a
long table name may wrap the badge onto its own line below the heading instead
of clipping. No backend or phone-field change came with it (the
"no phone for table orders" idea was cancelled).

**One "Dine in" switch per restaurant, off by default.** While it is off, table
links open the normal pickup shop and the server refuses dine-in orders. Secret
per-table codes and a "scan for menu" table picker were deferred (Manish,
2026-10-03/05) — every order is prepaid, so a prank order costs the prankster.
Revisit if prank orders appear; random codes can share the same `?t=` link and
orders keep their own copy of the table, so the swap is cheap. A generic QR
for the restaurant's plain menu link (no table) exists in admin Settings.

### ASAP or scheduled

Both. A scheduled order is placed **ahead in 15-minute slots**, for **collection
and delivery only** —
a table order is always "now". The card is reserved at once and charged on
acceptance like any order. It counts against that slot's capacity (§4), sits in
a silent "Upcoming" list under the order board (no alarm, email or
auto-decline), and moves into the live queue one ready time before it is due,
where auto-accept, the alarm and the decline timer start. Staff can decline it
any time but not accept it early. Scheduling is allowed while the restaurant is
closed. It is priced for the booked time (dish windows, offer prices, VAT). The
invoice is dated, and the order counted against the limit, on the day it is
accepted. A scheduled order is cancellable by the customer until accepted —
which for a Saturday order placed on Wednesday means days. That is accepted for
simplicity.

**How far ahead is a platform setting** (2026-11-26): `scheduleHorizonDays`, a
whole number of days from **1 to 6, default 4** (was a fixed 4 days / 96 hours),
set by a superadmin through `PATCH /platform/config` (§11). The window runs to
the end of its last shop-local calendar day. The storefront reads the current
value as `scheduleHorizonDays` on the basket quote, and shop admins read it (read-only) as
`scheduleHorizonDays` on `GET /shops/{shopId}`. **Lowering the limit never
cancels or breaks an order already booked** — it only stops *new* bookings
beyond the new, shorter window; an existing booking whose slot now falls
outside the window still ships, is still charged/held, and still shows normally
on the order board (nothing re-checks an existing order's `scheduledFor`
against the horizon). The maximum is 6 because a Stripe card hold on a payment
method generally lasts about 7 days and the hold runs from order until just
before the booked time, so the horizon (which runs to the end of its last
calendar day) must stay inside that window; see
https://docs.stripe.com/payments/place-a-hold-on-a-payment-method.

**`POST /orders/quote` also accepts an empty basket** (2026-11-26): `items: []` is
valid and returns `scheduleHorizonDays`, `slots` and `openNow` with `lines: []`
and every money field at zero — a way to read what can be booked at a shop
before the diner has added anything (used by the storefront's "Other times"
day/time picker to populate itself for a shop whose entire menu is
schedule-restricted, instead of quoting a stand-in dish). `POST /orders/checkout`
is unaffected and still refuses `items: []`.

**Each restaurant switches it on itself** ("Accept orders for later", off by
default), so no kitchen gets booked orders it wasn't told about.

**Timed categories and booking ahead** (2026-10-15). Categories outside their
hours right now sit under an **"Other times"** pill on the menu (shown only when
something is closed); their dishes can be added. Checkout then offers only times
when every dish in the basket is served, and "as soon as possible" only if all
of it is served now. A dish in a timed and a normal category counts as available
whenever any of them is open. Re-submitting checkout frees the diner's own
earlier unpaid slot hold. Why: [[timed-categories-other-times-pill]].

**Dishes with their own schedule** (2026-11-26). A dish or combo whose own
`schedule` is not active right now is no longer silently dropped from the
catalog: `GET /shops/{shopId}/catalog` lists it separately as `otherTimeDishes`
(`id`, `name`, normal `price`, and its `schedule`: dates, days, times) so the
storefront can show it under "Other times" without making it orderable now. It
is display data only and never appears in `categories`. Only on-menu dishes in
a switched-on category are listed, and a dish whose `schedule.endDate` has
passed is hidden entirely, as always. The list is always judged from the real
current time, whatever `at` says.

**Catalog at a chosen moment** (2026-11-26). `GET /shops/{shopId}/catalog`
takes an optional `at` query parameter: an ISO instant on a quarter hour that
must be strictly in the future and within the configured booking horizon, or
the endpoint returns 400 (`INVALID_INPUT`). When given, every category, dish,
combo, offer price and label (`availableNow`, `offerPrice`, `offerLabel`, combo
choices) is computed as of that moment instead of now — the same rules an order
for that time would be priced with. Omitting it behaves exactly as before.

> **Built: 8c (2026-10-09; pushed, deployed to dev and browser-checked).** Why:
> [[scheduled-orders]].

---

## 4. Opening hours and capacity

- **A weekly pattern with several windows per day** (11:00–14:30, 17:00–22:00),
  **defined separately per fulfilment mode** — collection can run later than
  delivery. *Built for delivery only (8b): Settings → Delivery can set its own
  hours; collection and table orders use the opening hours.*
- **Dated exceptions** override the weekly pattern: holidays, a private event.
- **Last orders close one prep-time before the window ends**, configurable per
  restaurant, so a kitchen is not handed a pizza at 21:59.
- **Per-slot capacity caps:** a kitchen can limit itself to N orders per
  15-minute window (1–50, empty = no limit; set under Orders for later, so only
  while that is on). Scheduled orders occupy their slot from the payment step
  (held 20 minutes, then kept once the card is reserved); a full slot is not
  offered. **Orders for now take a place once accepted but are never refused
  for capacity** — busy mode stays their brake. A declined or cancelled order
  frees its place. *Built 8c-2 (2026-10-09, code-tested and pushed; browser
  checks pending). Why: [[slot-capacity-caps]].*
- **Busy mode:** one tap adds a configurable number of minutes to every
  estimate. While auto-accept is on (§5) this is the only live control a
  restaurant has, so it sits somewhere unmissable.

> **Built: 8a (2026-10-08; pushed and deployed to dev the same day).**
> - **Busy mode** is one amber button on the order board ("Busy? Add 20 min"),
>   switchable by anyone who sees the board (owner, manager, staff; not a
>   superadmin). It adds the restaurant's busy minutes (default 20) to every new
>   estimate (the checkout's "as soon as possible (about … min)", the delivery
>   postcode line and the ready time once accepted), and
>   **switches itself off at 04:00 restaurant time**, so a forgotten tap never
>   lasts into the next day's service. It does not bring last orders forward.
> - **No mode line under the banner for a one-mode shop** (Manish, 2026-10-10):
>   the "Collection · ready in about 20 min" pill was removed. With nothing to
>   choose it was noise, and he wanted no info there. Shops with several modes
>   still get the choice buttons, without minutes.
> - **Last orders** = the restaurant's own setting (0–120 min before closing), or
>   one ready time before closing if it hasn't set one.
> - **A 24-hour restaurant no longer refuses orders near midnight:** a window that
>   ends at 00:00 and carries straight on into the next day has no last-orders
>   cut-off at midnight.
> - Capacity caps per slot were built later, in slice 8c-2 (see above).
> - **Confirmation with a typed kitchen delay (Manish, 2026-11-30):** switching busy
>   mode ON now asks staff to confirm first — "Switch busy mode on?", a Kitchen
>   delay field prefilled with the Settings default, and a live line showing the
>   promised times this will give each way of ordering the shop offers. The typed
>   number is this busy period's delay only: it replaces any earlier value and
>   never changes the Settings default. The button then reads "Busy · +<N> min".
>   Switching OFF stays a single press, no confirmation. Changing the delay while
>   already busy is off-then-on with the new number. Still ends at 04:00
>   restaurant time. Old clients that send no number keep using the Settings
>   default. `PUT /shops/{shopId}/busy-mode` accepts an optional `minutes` (same
>   5-120 range as Settings' busyExtraMinutes, validated server-side). The dialog
>   itself is admin-UI work (rs-admin), tracked separately.
>
> - **Public shop list exposes the effective last-orders lead (Manish, 2026-12-02):**
>   `GET` the public shop summary (diner home page's restaurant list) now returns
>   `lastOrdersMinutes` — minutes before closing after which that shop no longer
>   takes orders. Since the list isn't fulfilment-mode-specific but last orders is
>   per mode, it is the SMALLEST lead across the modes the shop currently offers
>   (collection, delivery, dine-in) — the latest moment any mode still takes
>   orders, so the storefront never shows "still open" copy once every mode has
>   stopped taking orders. No other order settings are exposed publicly.
>
> - **Shop page exposes the effective last-orders lead too (Manish, 2026-12-02):**
>   the shop's own page (`GET /shops/{slug}`) now returns the same `lastOrdersMinutes`
>   in `fulfilment`, for the shop page's own open-pill countdown. It is computed
>   identically to the public list: the smallest last-orders lead across the modes
>   the shop currently offers.

---

## 5. Taking an order in the restaurant

This is the operational heart of the product. A missed order is a furious
customer and a cancelled subscription.

### The order screen

A web page in the admin app, run on a tablet in the kitchen. No native app in
v1 (React Native later, against the same API). It provides:

1. **New orders appear by polling.** The admin polls the order queue every
   10 seconds; push notifications (item 3, Web Push) are **built**.
2. **A looping alarm sound.** Browsers refuse audio until the page has been
   interacted with, so the screen asks for one "enable sound" tap at the start
   of each shift, then rings freely.
3. **Push notifications** for restaurants that install the page to the home
   screen (works on Android and desktop; on iPad only when installed — a plain
   Safari tab gets nothing).
4. **A screen wake-lock** so the tablet does not sleep on that page.
5. **A visible "connected — waiting for orders" indicator**, shown while push
   notifications (item 3) are active.

### Accept, reject, ready

**Staff press two buttons per order: Accept and Ready.** Every other state is
derived from timestamps, because a kitchen will not sustain five taps per order
on a Friday. On Accept, staff may adjust the ready-time from the default.
**Accepting is what takes the diner's money** — it was only reserved at
checkout (§8). Reject records a reason and releases the reservation, so the
diner is never charged.

Accepting and declining are audited (`order.accept` / `order.decline`, area
`orders`; see Audit log). The actor is the staff, owner or superadmin person for
a manual action and System for every automatic path: auto-accept, the timer's
accept retry, the timeout decline, a failed capture, and a platform takedown
declining waiting orders. The entry carries only the order ref — no guest data.

**Fixed 2026-11-29 (Manish).** Admin Orders, frontend only. The order detail
panel now closes the instant Accept succeeds; if Accept fails it stays open and
shows the error. Because Accept and the next step reuse the same spot on screen,
the next-step button ("Fertig"/Ready, "Unterwegs", "Übergeben"/"Serviert") no
longer sends on the first tap: the first tap opens a 5-second window in which the
same button reads "Rückgängig"/"Undo", and tapping it cancels — nothing is sent,
no state change, no guest message. Untouched, the request fires exactly as
before. The window belongs to one order, so several orders can be pending
independently. Leaving the Orders page, hiding/minimising the tab or closing it
sends the action immediately rather than losing it. If another device changed
the order meanwhile, the pending action is dropped silently (no request, no
error) and the screen shows the order's actual state. Nothing about the request,
its guest-facing effect or the audit trail changed — only when, within a few
seconds, it may fire. No new backend state or endpoint.

**Fixed 2026-11-29 (Manish).** Admin Orders, frontend only, presentation of the
same 5-second window — not when the request fires, not the undo semantics, no
backend state. The window no longer shows the literal "Rückgängig"/"Undo" text
with a shrinking number (3, 2, 1…); it is a single button whose background fills
left to right with colour over the 5 seconds, with no visible number. When it is
full the request is sent exactly as before, and a brief "sent" confirmation
flashes before the row or board cell moves on. Tapping the button while it fills
still undoes — nothing is sent, no state change, no guest message — except that
taps in the first 600 ms after the window opens are ignored, so an accidental
double-tap cannot undo (or re-send) right after the first tap. The label stays
readable over both the filled and unfilled parts (contrast-checked). Screen
readers get a static description that the action is pending and can be undone,
rather than a ticking announcement, since there is no number left to announce.
With prefers-reduced-motion the sweeping fill is replaced by a static or pulsing
pending indicator, so "this is pending" is still clear. Same places as before:
board, list, phone view and the order detail panel.

**Fixed 2026-11-29 (Manish).** Admin Orders, frontend only, a status line for the
same 5-second window — not when the request fires, not the undo semantics, no
backend state. While an action is pending, a short line says what is happening:
"Marking as ready…" / "Wird als fertig markiert…", with the out-for-delivery,
handed-over, served (dine-in) and delivered equivalents. It is shown on the card
(board and list), where it replaces the item summary line, and in the order
detail panel, as a line above the button — so nothing changes size and the button
does not move. It disappears on Undo or once the action is sent. It is folded
into the button's single accessible description, so screen readers hear it once
("Marking as ready… Action pending — tap to undo"); the visible copy is hidden
from assistive tech, so it is neither read separately nor duplicates the
"Action pending — tap to undo" hint.

**Fixed 2026-11-29 (Manish).** Admin Orders, frontend only, header of the order
detail panel — no backend or API change. The order number and the close button now
share one line at every width (the close button no longer drops to its own line on
narrow screens). Under it, a labelled list shows Status, Type ("Art"), Ordered
("Bestellt") and Accepted ("Angenommen"). Type is plain text for collection and a
highlighted badge for delivery and table orders. Accepted is omitted when the order
was never accepted (still waiting, rejected, timed out) and otherwise reads
"Automatically" or "Manually". The pre-order due time, slot-capacity and
outside-hours pills are unchanged and still shown below the list, followed by the
auto-reject / ready countdown. It is one shared component, so this applies
everywhere the panel is used: live, pre-orders, history and finished today.

**Fixed 2026-11-29 (Manish).** Admin Orders, frontend only — no backend or API change. The empty
"New" section no longer promises a sound that will not play. When sound is on, it still reads "No
new orders – you'll hear a sound as soon as one arrives." / "Keine neuen Bestellungen – Sie hören
einen Ton, sobald eine kommt." When sound is off — the default until a shift's first "enable
sound" tap, after a reload, or because the browser blocked audio — it instead reads "Sound is off.
You won't hear new orders." / "Der Ton ist aus. Sie hören neue Bestellungen nicht.", with a "Turn
sound on" / "Ton einschalten" button that is the same action and error handling as the always-
visible header sound control. Applies to the list view and the phone layout (same shared
component). The Board view already drops the New column entirely while it is empty (deliberate,
unchanged by this fix) — staff there still get the cue from the same always-visible header sound
indicator, which is unaffected by which view or page is open.

**Fixed 2026-11-29 (Manish).** Admin Discounts, frontend only — no backend or API change. On phone
widths both lists (discount codes and issued vouchers) used a plain table wrapped in horizontal
scroll, so the on/off switch, status, "Valid until" and "Order" columns were hidden off-screen and
reachable only by scrolling sideways. Below the `sm` breakpoint each row is now one stacked block
instead: a discount code shows the code and its labelled on/off switch together on top, then
Discount, Min. order, Valid, Uses, Per customer and Status as labelled rows underneath, in that
order; an issued voucher shows the code and its status together on top, then Value, Issued, Valid
until and Order underneath. Desktop and tablet (`sm` and up) keep the original tables unchanged.
Nothing needs horizontal scrolling at 320px. German strings are unaffected (same i18n keys, just
relaid out).

**Other admin pages with tables cut off on phones (surveyed, not fixed by this change):**
- **Activity** (`ActivityPage.tsx`) — the main activity-log table (`min-w-[820px]`) and the nested
  per-entry "changes" table (`min-w-[420px]`) both force horizontal scroll at 390px/320px; same
  defect shape as Discounts had. Needs the same stacked-block treatment.
- **Staff logins**, **Orders list view** — not tables; both already render as flex/card rows, so
  they are not cut off on phones.
- **Reports** (byRate table) and **Shop settings** (tax-rates-by-mode table) use plain `w-full`
  tables with no forced `min-w`, so they shrink instead of forcing a scrollbar — lower risk, worth a
  visual check but not a confirmed defect.
- **Products** has a table only inside the JSON bulk-import preview dialog, a desktop-oriented power
  feature — low priority.

**Fixed 2026-11-30 (Manish).** Admin Activity log, frontend only — no backend or API change. This
was the Activity item in the survey above. On phone widths the audit-log table (`min-w-[820px]`)
and its nested per-entry "changes" table (`min-w-[420px]`) forced horizontal scroll, so the item and
details columns were reachable only by scrolling sideways. Below the `sm` breakpoint each entry is
now one stacked block under the same day headings: who (avatar initial, name and role) with the time
on the right, then the area badge and action, then the item name, then the "N changes" button (or
"No details"). Expanding it shows the changes as stacked rows — field name, then "Before: …" and
"After: …" beneath it — instead of a table. Expanded state is shared with the desktop table, so
opening an entry in one layout shows it open in the other. Desktop and tablet (`sm` and up) keep the
original tables unchanged. Nothing needs horizontal scrolling at 320px. German strings are
unaffected (same i18n keys, just relaid out).

### Today's finished orders

An order leaves the live board the moment it is handed over
("Übergeben"/Completed) — until 2026-11-28 that made it disappear from the Today
screen entirely, including from search, with no way back to it on the same day
short of switching the day-range picker to a dated range. Worse, a *cancelled,
declined or timed-out* order never appeared on Today at all even that day,
because the live queue only ever held orders still in flight; a pre-order placed
on an earlier day and cancelled today (3WW-659) was invisible everywhere on
Today, including search. **Fixed 2026-11-28 (Manish).** The Today screen now
carries a section below the live board/list, headed "Heute abgeschlossen (n)" /
"Finished today (n)" (n = orders that reached a terminal state — handed over,
cancelled, declined/rejected or refunded — today, in the restaurant's own
timezone, judged by when they reached that state, not when they were placed or
were due), collapsed by default and hidden when n is 0. Newest-finished-first.
Each row carries its status pill (Completed in green; Cancelled/Rejected in red;
Refunded as elsewhere) exactly as in the dated (This week/custom range) list.
Opening one of its rows shows the same detail panel a History order gets —
invoice download, refund — not the live accept/ready controls. Order search on
the Today screen matches these orders too, and reveals them even while the
section stays collapsed. Works in both the Board and List view and on the phone
layout.
**Backend contract (3WW-659).** `GET /shops/{shopId}/orders` also accepts
`finishedFrom`/`finishedTo` (inclusive/exclusive ISO-8601 instants), mutually
exclusive with `from`/`to` (both modes together is a 400 `INVALID_INPUT`). They
filter by when the order reached its *current* terminal state (COMPLETED,
REJECTED, CANCELLED or REFUNDED) — the `at` of the history entry that moved it
there — not by `createdAt`, so a pre-order placed days earlier and finished today
is found. Results in this mode are sorted newest-finished-first.
**Fixed 2026-11-28 (Manish).** When a search's only match is a finished-today
order, the live New/In-progress/Ready columns/groups (Board, List and phone
layout) show nothing instead of "no order matches"; the match is visible in the
Finished-today section below.
Declined, cancelled and timed-out orders are now included in the Finished-today
section above (fixed 2026-11-28, 3WW-659) — they are no longer reachable only
through the day-range picker.

### Search all orders (no match in the current view)

The order search on the Orders screen only looks at what the current view holds
— the live board or list, the phone layout, pre-orders, Finished-today, or a
dated range. When it finds nothing anywhere in that view, the screen shows one
message (not one per column) with a button to search **all** of the shop's
orders. Clicking it calls `GET /shops/{shopId}/orders/search?q=…`, which ignores
any date range. Results are listed 20 per page, newest first, with a "load more"
for the next page; each row shows the order number, the date and the status, and
opening one shows the normal history detail panel for that order (loaded by id
from the existing order-detail endpoint). Only the order number, the customer
name and the customer phone are searched — never table labels, email addresses
or dish names — and a search needs at least 3 characters. A customer who has
been erased (GDPR) is no longer found by name or phone, because those fields
are blanked on the order.

The trade-off is cost: orders are partitioned by `/id` and there is no
secondary index (and no new container), so the endpoint reads every order the
shop has ever placed and matches app-side. RU cost grows with the shop's total
order count, unlike the date-windowed list. For that reason the frontend offers
the button only after an empty search, never as an always-visible link. Out of
scope: an always-visible search-all link, search by email or dish, and any
other date filters.
**Backend contract (t_77606979).** `GET /api/shops/{shopId}/orders/search`
(operationId `searchOrdersByShop`); same access as `GET /shops/{shopId}/orders`
(`view_orders`, platform read allowed; 404 for an unknown shop, 403 for a caller
outside the shop). Query: `q` (required, trimmed, at least 3 characters, else
400 `INVALID_INPUT` "q must be at least 3 characters"), `page` (default 1,
integer ≥ 1), `pageSize` (default 20, integer 1–100). Response:
`{ query, total, page, pageSize, orders: [{ id, orderRef, createdAt, state,
displayState }] }`, sorted by `createdAt` descending; no match is
`total: 0, orders: []`, not an error. A row matches if any of three rules
holds: (1) order number — the stored `orderRef` and `q` are each stripped of
every character outside `[A-Za-z0-9]` and upper-cased, then compared for exact
equality (`abc123`, `ABC-123`, `#ABC123` all find `ABC-123`); (2) customer name
— case-insensitive substring of the trimmed `q`; (3) customer phone — attempted
only when the digits of `q` number at least 3, then a substring match of those
digits in the stored phone's digits.

### Auto-accept: one switch per restaurant, on by default

**A simple on/off switch, on for every restaurant unless the owner turns it
off** (Manish, 2026-10-03 and 2026-10-04). With it on, an order is accepted —
and the money taken — the moment Stripe confirms the diner's payment is
reserved, with the default prep time (§4). It skips the "new" column and the
looping alarm and appears straight under "in progress", marked "accepted
automatically", with a single chime. Owners switch it off to accept each order
themselves. Restaurants that already existed when this shipped (slice 4b)
started with it on too.

**Per-day windows** (e.g. auto 09:00–18:00, manual 18:00–22:00) — **built in
8a (2026-10-08).** Settings → "Automatic acceptance" offers Always / Only at these
times (by hand otherwise) / Never. **The hours are judged at the moment the
restaurant received the order** (Stripe's confirmation reached the server), so
an order received at 17:59 under "automatic until 18:00" stays automatic even if
taking the money is retried at 18:01. Outside the hours, orders wait for staff
with the usual 3-minute alert and 10-minute decline.

**The mode is decided once and stored on the order** (2026-11-28, Manish; fix
`fix/order-acceptance-mode-locked`). At that same moment — `createdAt` for an
as-soon-as-possible order, the moment it enters the live queue (`queuedAt`) for
a booked one, which is before that still "Upcoming" with no decision — the
server writes `acceptanceMode: 'auto' | 'manual'` on the order and never
recomputes it from the shop's current settings. A later switch of the setting
(Always / hours / Never, either direction) does not change how an order already
waiting is handled: one that arrived manual stays manual and still declines on
its own timeout; one that arrived auto keeps retrying the capture every minute
until it succeeds or its own decline time passes (the decline time still wins),
even if the shop switches to manual meanwhile. This is the same mechanism as the
17:59 example above: decided once, retried against that decision. Orders from
before the field existed carry no mode and are still judged live.

**Always, whether or not anyone is watching** (Manish, 2026-10-17; built the
same day). Auto-accept takes the money as soon as a paid order arrives, even
with no Orders page open. The 2026-10-13 "only while someone can see it" rule,
its once-a-minute ping and the amber warning were removed. Accepted cost: an
unwatched auto-accept shop can charge for an order the kitchen never sees.
Decision: [[pause-durations-and-auto-pause]] (supersedes
[[auto-accept-only-while-watched]]).

### The ignored order

An order waiting for staff (auto-accept off) that nobody touches:

- **After 3 minutes** — escalation email to the owner (and an optional second
  address per restaurant).
- **After a configurable timeout, default 10 minutes** — auto-rejected: the
  card reservation is released, so nothing is charged, and the customer gets a
  plain message. An honest rejection beats a customer waiting an hour, and the
  automatic release keeps the platform out of the dispute.
- **If the order is waiting because the platform's own Stripe key is unusable**
  (expired, revoked, missing a permission — see §8), the escalation email says
  so: the card is only held, nothing is charged, the owner need do nothing.

### Ready-time estimate

A **per-restaurant default per fulfilment mode** (20 / 45 / 20 min for
collection / delivery / table unless the owner changes it; 5–120 min, set in
Settings → "Kitchen timing" since 8a), plus busy mode (its delay defaults to the Settings value but may be typed per busy period), plus staff adjustment at
Accept. Per-item preparation times are
captured on each dish but **do not yet drive the estimate** — that waits until
there is real data to check them against.

### Thermal printers

Later. Cloud printers (Star CloudPRNT, Epson server-direct) poll the platform
over HTTPS for anything to print — one endpoint, no on-site software. Not
built (§22).

---

## 6. The menu

### What a dish carries

**Required:** name (per offered language, §12), price, one or more categories,
allergens, additives, and an available flag. **Optional:** description (defaults
to empty, so a dish can be created as a name-only draft and filled in later; it
stays optional for the rest of the dish's life, so editing a dish never requires
filling one in either),
photo, dietary and spice tags, sizes, extras, availability window, preparation
time, per-mode availability, sort order. **The dish owns its own tax class**; a
category's class is only the suggestion for a new dish (§2).

### Category names are unique per shop

A shop cannot have two categories whose names differ only in capitalisation or
leading/trailing whitespace; the comparison trims and lowercases both sides.

- Enforced on both category create and rename/update (decided 2026-11-28, Manish,
  via TC-39); update previously did not check at all. Saving a category under its
  own current name (including a case or spacing change) is not a conflict.
- Scoped per shop: two different shops can each have their own "Drinks". Soft-deleted
  categories are ignored, so a deleted category's name is free to reuse.
- A conflicting create or update returns `CONFLICT`, naming the existing category.

Adding a dish uses the Add dish screen (below), the same screen as editing with a
required-items checklist; the old five-step wizard is gone.

The dish editor has no live preview: there is no embedded storefront and no
side-by-side preview of how a dish will look to customers while it is being edited.
Clicking a dish opens the editor in a right-hand drawer that slides in over the dish
list (a 1240 px panel on desktop, narrower windows get the full width; full screen on phones); the list stays visible and in place behind it. The drawer closes via its X
button, Escape, a click on the backdrop, clicking a different dish row (which instead
swaps the drawer to that dish), or browser back. Every close path goes through the
same unsaved-changes guard: if the editor has unsaved edits, closing prompts for
confirmation instead of discarding them silently.

Every API call any rs-admin control makes (editor, orders, lists, toggles, drag-and-drop
saves, uploads, downloads, sign-out) gives feedback: its trigger shows a spinner and is
disabled while the call is in flight, a success shows a specific toast, and a failure
shows the server's own error message (not a generic string) in a toast that stays up
longer than a success toast and can be dismissed early. A failed save or delete leaves
the drawer open with the user's edits intact so they can retry. The rs-admin test
`src/components/ui/pendingControls.test.ts` enforces the spinner automatically: it fails
if any source file calls a mutation without pending wiring.

For the Legal / Impressum form specifically, `PATCH /shops/{id}/legal` validation failures
also carry a stable `errorCode` (plus `field`/`max` where relevant: `IMPRESSUM_NOT_OBJECT`,
`IMPRESSUM_FIELD_TOO_LONG`, `IMPRESSUM_LEGAL_FORM_INVALID`, `IMPRESSUM_EMAIL_INVALID`,
`IMPRESSUM_VAT_ID_INVALID`, `INVOICE_EXTRAS_NOT_OBJECT`, `INVOICE_EXTRAS_FIELD_TOO_LONG`,
`INVOICE_EXTRAS_IBAN_INVALID`, `INVOICE_EXTRAS_BIC_INVALID`, `TAX_NUMBER_TOO_LONG`,
`LEGAL_TEXT_TOO_LONG`) alongside the English `error` string. rs-admin translates these into
the admin's language and names the on-screen field instead of showing the raw server sentence.

**Error responses carry a stable `errorCode` on every status, not only validation failures.**
Every error body from `mapResultToHttp` is `{ error, ... }` where `error` is the English
sentence (unchanged, and still what the storefront compares verbatim) and, only when the
rejection sets them, `errorCode` (SCREAMING_SNAKE_CASE, namespaced by domain, e.g.
`CATEGORY_NAME_EXISTS`, `DISCOUNT_CODE_EXISTS`, `SHOP_NAME_EXISTS`, `STAFF_LIMIT_REACHED`),
`field` (the request field the rejection is about, e.g. `name`), `max` (a limit, e.g. the
plan's staff cap), and `requestedCents` / `availableCents` (integer cents). This applies to
400, 401, 403, 404, 409, 422, 429 and 503 alike; branches that already return a `code`
(`OPEN_ORDERS`, `ORDERS_PAUSED`, `PRODUCT_IMAGE_REQUIRED`, ...) keep it, and `errorCode` is
added beside it. Responses for calls that set none of these fields are unchanged. rs-admin
translates by `errorCode` and falls back to `error` for a code it does not know. A refund
above what is still refundable is `400 INVALID_INPUT` with `errorCode:
"REFUND_EXCEEDS_UNREFUNDED"`, `requestedCents` and `availableCents`, decided from our own
figures before Stripe is called; any other Stripe refusal is `errorCode: "REFUND_FAILED"`
with Stripe's text kept in `error` and never parsed. Checkout's below-minimum rejection is
`400 INVALID_INPUT` with `errorCode: "BELOW_MINIMUM"` and `minimumCents` (the current
minimum, in integer cents); the shop-offline rejection (quote and checkout) is `errorCode:
"SHOP_OFFLINE"`, and checkout's shop-closed rejection for an ASAP order is `errorCode:
"SHOP_CLOSED"`.

### The edit-dish screen

The panel that opens from Admin → Dishes is one screen with a 72 px header, a
236 px section nav on the left, a scrolling main column (max 720 px) holding the
active section, and a 72 px footer. It is built as one shared dish-form component
(`mode: edit | add`) so the Add dish screen can reuse the same header, nav, sections
and footer; Add additionally gets a "Start from a similar dish" box above Basics
(see "The Add dish screen" below).

**Header.** A round close button (44 px), the dish name in the shop's original
language (truncated) as the title, and the subtitle "Edit dish · <categories>"
("No category" when none is chosen). On the right, when the
shop offers two menu languages, a language toggle. There is **no On the menu switch in
the panel** (and no "mark sold out" control anywhere): a dish is switched on or off the
menu (its existing `isAvailable` flag) only from its row in the Dishes list. The panel
only shows the current state, as plain text, in the Availability section's nav line. The toggle switches the Name and
Description fields between the languages; a small orange dot sits on the second
language's button while that language's description is empty.

**The four sections.**

1. **Basics.** Photo (176 px square, optional, "Replace photo"; the dish can only be on the menu with one, see "Photo rule" below), Name and
   Description for the language selected in the header (labelled "Name (German)" etc.;
   description capped at 160 characters with a live "n / 160" counter), Price and Tax
   class, and the categories as removable chips with "+ Add category". Below the price a
   line reads "Customers pay €X. That includes €Y VAT; net €Z.": X is the typed
   gross price, the rate comes from the dish's *effective* tax class (its own class, else
   the first chosen category's suggestion, §2), VAT is the portion extracted from the
   gross price and net is gross minus VAT. When the rates differ per way of ordering
   there is no single VAT figure, so only "Customers pay €X." is shown. In the
   second language, an empty description shows an orange border and "Missing
   translation"; the original text is displayed only as a grey placeholder and is never
   copied into the field, so saving an empty translation saves it empty. Beside the
   counter, a **"Use the German text"** button (the original language's name) appears
   while the extra-language description is empty: one click copies the original name
   and description into that language's fields. It is on both Edit and Add.
2. **Food info.** Allergens and additives, each a chip row with a status pill
   ("n selected", "None", or "Not confirmed") and a checkbox ("Contains none of the N
   allergens", "Contains no declarable additives"; N is the number of allergens in the
   shop's reference list, never a fixed number). `null` means not confirmed; the
   checkbox is the affirmative `[]`. Picking any chip clears the checkbox, ticking the
   checkbox clears all chips, and removing the last chip returns to `null`.
   Then dietary tags (a plain chip row) and spiciness (a single-select control: "Not
   spicy" is the unset state, `spiceLevel: null`, followed by the levels from the
   reference list). Every label, in both languages, comes from the reference data.
3. **Options and extras.** Two sections, **Variant** and **Extras**. Each group is
   shown as a card: group name, a badge ("Required · choose 1" for the variant; for
   extras "Optional · up to N" or "Required · choose …" from the group's own minimum and
   maximum), its options with their price deltas, and "Edit group". Groups are shared:
   editing one opens the library group editor and changes every dish that uses it.
   - *Variant* is a single slot holding at most one group; it is empty when none is
     attached. An empty slot offers "+ Attach existing group" (lists the library
     variant groups) and "Create new group" (creates one in the library and attaches
     it). Once filled, the action becomes **Replace**, which swaps the one variant
     group for a different library group; it never adds a second.
   - *Extras* holds any number of groups, drag-to-reorder: the order shown is the
     order customers see them in. It offers "+ Attach existing group" (library extras
     groups not yet attached), "Create new group" and, on each card, "Remove from
     dish", which only detaches the reference.
   - A dish that still carries groups saved on the dish itself (from before the
     library) shows them under "Only on this dish" and they stay editable there.
   - A legacy dish that already carries two or more variant groups shows the first one
     (the one the storefront uses) normally in the Variant slot. Any further ones
     appear in a read-only list marked **"Not shown to customers"**. They stay until
     the admin removes them (grandfathered), but no variant group can be attached
     while two or more already exist.
4. **Availability.** Switches for Collection, Delivery and Dine in (a switch is on
   when the way of ordering is *not* in the dish's `unavailableModes`), the
   Age-restricted (18+) switch (`ageRestricted`), and Preparation time in minutes
   (`prepMinutes`). Below them stays the schedule / special price card. **Delete dish** is not tied to this tab: it sits at the left of the footer and is reachable from every section (Basics included), even with unsaved edits. It is a soft delete (past orders keep the dish). Clicking it shows a confirm step with Cancel and a red confirm button; success shows a toast and closes the editor without the unsaved-changes prompt, and a failure shows a toast with the exact reason from the server and keeps the editor open.

**Section nav status lines.** Each nav item shows a label and a status line under it:

- *Basics* — "Complete", or, in orange, "English description missing" (the second
  menu language's name, e.g. "German description missing" in an English-original
  shop) when that language's description is empty, or, also in orange, "Incomplete"
  when the name or at least one category is still missing (independent of the
  description, which never blocks this). A shop with one menu language has
  no translation to miss, but can still show "Incomplete" when the name or a
  category is missing.
- *Food info* — "Complete" only when allergens **and** additives are each confirmed
  (something selected, or the "none" checkbox ticked); otherwise, in orange,
  "Confirm allergens".
- *Options and extras* — "<v> variant · <e> extras" (grey), v = 0 or 1 (whether a
  variant group is in the Variant slot) and e = the number of extras groups, e.g.
  "1 variant · 3 extras" or "0 variant · 2 extras". Groups saved on the dish itself
  count in the same way.
- *Availability* — "On the menu" (grey) or "Hidden from the menu" (orange). This is
  read-only status text showing the dish's current state, not a control.

**Footer: Discard and Save changes.** The footer shows a status dot and text —
"Unsaved changes" (orange) while the form differs from what was last saved or a new photo
is waiting, "All changes saved" (green) otherwise. **Discard** and **Save changes** are
both `disabled` (not merely faded) until there is an unsaved change. Discard reverts
every field, and a pending photo, to the last-saved dish. Save changes only checks the name (a missing
name jumps to Basics and says so); a missing price, category or photo never blocks it —
an edited dish can be saved as an incomplete draft the same way Add dish's "Save as draft"
already allows *(changed 2026-12-03, t_50946b86: it used to also require a category, which
silently refused the save with no message and dropped a pending photo upload)*, then calls
the existing dish update with every field above; a new photo is
uploaded after the update succeeds. A failed save leaves the panel open with the edits
intact. Leaving the page, or closing the panel, with unsaved changes still asks for
confirmation first. The footer's **Duplicate** button, next to Delete dish, starts a copy; see "Duplicate dish" below.

### The Add dish screen

Admin → Dishes → **Add dish** (the `?addProduct=1` query parameter) opens the same
1240 px right-hand drawer with the same shared dish form in `mode: add`. It differs
from Edit in these ways; everything else (sections, labels, languages, option groups)
is identical.

**Header.** Close button, the dish's name in the shop's original language typed so far (or "New dish") as the title,
the subtitle "Add dish · not on the menu yet", and — only when the shop has a second menu language — the language toggle, with the second language
marked "optional". There is **no On the menu switch**: a new dish has nothing to
toggle yet.

**Required list and "N required left".** Five things are required before a dish goes on
the menu: **Name, Price above 0, at least one Category, Allergens
confirmed, Additives confirmed** ("none" counts as confirmed, as in Edit). The checklist row and the inline error never name a language; only the field label does, and only when the shop has a second menu language. The **photo is
optional** (changed 2026-11-26): a dish can be added and saved without one, but is created
**off** and can only be turned on once it has a photo (Photo rule below). Under the nav
a "Before you add it" checklist shows the five rows (a round tick when done); each row is
a button that jumps to its section. Add mode's nav status lines are: Basics "N required
left" / "Complete"; Food info "Confirm allergens and additives" / "Complete"; Options
"Optional" / "N groups"; Availability "Available everywhere" / "Customised". Description
is **not** required when adding (it is in Edit). Labels carry "Required"/"optional"
badges only in Add.

The primary footer button is never disabled. While anything is open it reads "N required
left"; clicking it shows the inline errors ("Enter a name.", "Enter a price above €0.00.", "Choose at least one category.") and jumps to the
first open section (Basics before Food info). With all five done the primary button reads **Add to menu** when a photo is attached, and **Save dish** when no photo is attached yet. With a photo, it creates the dish **off the menu** (`createProduct` with `isAvailable: false`), uploads the photo, then switches the dish on through the availability endpoint. If the photo upload or the switch-on fails, the dish stays created and off, the panel stays open with a clear message, and the next press retries only the step that failed — it never creates a second dish. Without a photo, one press saves the dish **off the menu** (`createProduct` with `isAvailable: false`) and stops there: it never tries to switch the dish on, and it is never refused for lacking a photo.

**Save as draft.** Disabled only while the name is empty, never for any other
reason. It creates the dish with whatever has been entered, always with
`isAvailable: false`, so even a complete draft stays off the menu until "Add to menu".
Later saves update that same dish rather than creating another. The footer reads
"Draft · not on the menu yet", then "Draft saved" (green). Because the backend now accepts an empty
description (t_9c6b1042), a name-only draft succeeds; a backend older than that change
answers 400 "description is required".

**Start from a similar dish.** An optional select of the shop's own dishes. Choosing one
copies its **categories, tax class (the dish's effective class), option-group
references and any dish-only variant/addon groups**, and says "Copied category, tax
class and option groups from <dish>. Allergens and additives are not copied; please
confirm them yourself." It deliberately **does not copy allergens, additives, dietary
tags or the spice level**: those are declarations the owner must make for each dish.
It is shown only once the shop's dish list has loaded and contains at least one real dish to
copy from; with no dishes yet (or while that list is still loading) the box does not appear at
all — no empty picker, no flash. Once a first dish exists, it also appears for the next dish
opened via "Add another dish".

**After adding.** **With a photo**, a green banner at the top of the content reads "<dish>
was added to the menu." **Without a photo**, the banner reads a distinct message: "saved,
but not on the menu yet — add a photo to turn it on." (DE: "'<name>' wurde gespeichert, ist
aber noch nicht auf der Karte. Fügen Sie ein Foto hinzu, um es einzuschalten.") It must never
say the dish was added to the menu when it was not. In both cases the footer buttons become
**View in menu** (closes the drawer back to the list) and **Add another dish** (clears the
whole form and photo, back to Basics, stays open). Availability for a new dish reads "New
dishes are available everywhere. Turn off any way of ordering that does not suit this dish."

**Adding the photo after saving** (fixed 2026-12-02; previously a photo picked here was never
uploaded and was lost silently). From the "saved, off the menu" state there is no save button,
so picking and cropping a photo in the Basics section **uploads it to the dish immediately**,
with no extra click. Once the upload succeeds the footer gains a third button, **Put on the
menu** ("Auf die Karte setzen"), which calls the availability endpoint and flips the banner to
the normal "<dish> was added to the menu." wording; the button then disappears, leaving the
same two-button footer as the "with a photo" case. A failed upload shows an error toast and
leaves the photo pickable again for a retry. **Closing** the panel (the header's close button)
while a photo picked in this state has not finished uploading (in flight, or failed and not yet
retried) asks for confirmation first, with the generic "Nicht gespeicherte Änderungen"
unsaved-changes dialog used elsewhere in the admin, instead of discarding it silently.

### Duplicate dish (Dishes screen and dish editor)

**Where.** Everyone with manage_menu sees a "Duplicate <dish name>" icon button (Copy icon, 44px touch target) on every dish row, and a "Duplicate" button next to "Delete dish" in the dish editor's footer. The row button does not open the editor. The editor button closes the editor first. Both open the Add dish screen pre-filled from the chosen dish. Nothing is created until the owner presses "Save as draft" or "Add to menu"; Cancel discards everything, exactly like an unsaved new dish.

**What is copied.** Description, price, categories, name and description translations, prep time, the ways of ordering the dish is hidden for, age restriction, tax class, variant groups, add-on groups (dish-only groups and their options get new ids), references to shared option groups, and the availability schedule / special price.

**What is not copied.** The dish's id, created/updated timestamps, order history and statistics, its position in the category (the copy goes to the end, like any new dish), and its availability. Also not copied: allergens, additives, dietary tags and spice level. These start unconfirmed/empty, exactly like a brand-new dish, and the screen says: "Allergens and additives are not copied; please confirm them yourself." The owner must confirm allergens and additives before the dish can be added to the menu.

**Starts OFF.** The copy always starts off the menu (draft), even if the original is on. It goes on the menu only via "Add to menu" once the required items are done. If the copy's photo could not be copied, it behaves exactly like a dish with no photo: the primary button reads **Save dish**, one press saves it off the menu, and the screen shows the same "saved, but not on the menu yet" message.

**Name.** The name is pre-filled as "<original name> (copy)" ("<Name> (Kopie)" in German). The Name field is focused with its text selected, so the owner can overtype the suffix.

**Photo.** If the original has a photo, the admin downloads it and uploads it again as a new, independent image for the copy, so deleting either dish never affects the other. If the photo cannot be copied (for example the image host refuses the download), the copy is created without a photo: the photo field is highlighted, a message says "Could not copy the photo; add one and turn the dish on when you're ready.", and the dish stays OFF (it can be saved as a draft, but cannot be turned on without a photo).

**Backend.** No new endpoint. Duplicate uses the existing create-dish request; the new id is always generated by the server.

### Age-restricted dishes

A dish can carry **`ageRestricted: boolean`** (optional, defaults to
`false`) — set on alcoholic items (draught beer, house wine) so the
platform can treat them as 18+/Jugendschutz-relevant. It is settable
via the existing admin dish-editor update endpoint, included in the
storefront catalog response per dish/variant, and **snapshotted onto
the order line at order time** — like price and name — so a later
change to the dish's flag never retroactively changes what a past
order required. Existing dishes default to `false`. It now drives two
customer/staff-facing behaviors, described below.

**Checkout confirmation.** When the cart contains at least one
age-restricted dish — a plain dish, or a combo with an age-restricted
component — the storefront checkout shows a single confirmation checkbox
that the diner must tick before they can submit the order; the
place-order / continue-to-payment action stays disabled until it is
checked. The gate is enforced entirely client-side. The confirmation is
sent to the server as a timestamp (`ageConfirmedAt`) alongside the
checkout request and is stored on the placed Order as a compliance record
(not exposed on any admin order-read DTO).

**Handover reminder.** In the admin order board and order drawer, an
order containing one or more age-restricted items carries a clear visual
reminder (check ID on handover — the order contains alcohol), so staff
are prompted to verify age at pickup or delivery. It is driven by the
`ageRestricted` flag already snapshotted on the order lines, so it
reflects what the order required when it was placed.

### Sizes and extras

A dish has **at most one** size (variant group): the storefront only ever shows the
first, and the cart and the order line each hold a single size choice. Extras
(add-on groups) are unlimited in number. A dish saved before this rule with two or
more variant groups keeps the extra ones; nothing is silently deleted or migrated.
Only a save that *adds* another variant group where one already exists (inline or by
attaching a library group) is rejected, with `INVALID_INPUT`; a save that leaves the
count the same or reduces it still succeeds.

- **Sizes** (variant groups): named options each with a price difference
  (26cm +€0, 32cm +€3.50) and its own availability.
- The storefront dish popup labels a variant group's badge "Choose 1" / "1 wählen"
  (not "Optional"): exactly one option is always selected and cannot be deselected,
  matching the admin's own "Required · choose 1" wording for variants. Only extras
  keep the "Optional" badge (fixed 2026-12-02; `rs-storefront` `ProductModal.tsx`).
- **Extras** (add-on groups): one or more groups ("Choose a base", "Toppings"),
  each with a minimum and maximum number of picks, options with price
  differences and their own availability. An extra can also carry an optional
**category** (text, up to 40 characters: "Cheese", "Protein"). The storefront
groups the extras on a dish under these headings, in the order they first
appear, and puts extras without one under the add-on group's own name. It is
plain text, not translated per language. Set it in the dish editor or the
option-group library; it flows through library groups unchanged.

In the admin dish editor and the option-group library, a price difference cannot be
negative: a typed minus is kept visible (not silently dropped), and the form refuses to
save until it is fixed. The error "Prices cannot be negative" / "Preise können nicht
negativ sein" appears directly under the specific offending row (not just below the
last one), that row's price box gets a red border, and the error is linked to the input
with `aria-describedby` / `aria-invalid`. Save moves focus to the first offending row.
The server already rejects an out-of-range `priceDelta` (must be 0..100000 cents); this
is purely a client-side UX fix for the same constraint.

The price field is labelled "Extra charge (€)" / "Aufpreis (€)" everywhere it appears
(option-group dialog rows and the dish form's own dish-only-group rows), not "Price
delta". It is always an amount added on top of the dish price, for sizes and extras
alike. The option-group dialog's per-row inputs show visible "Name", "Category
(optional)" and "Extra charge (€)" labels (previously placeholder-only), and the option
name placeholder is option-level ("e.g. Large" for sizes, "e.g. Extra cheese" for
extras) rather than the group-name example.

These already exist in the code and are the one thing that cannot be bolted on
later, because every historic order references them.

**Shop-level option-group library.** A group ("Choose a drink") can be defined
once per shop (`option_groups` container; `GET/POST/PUT/DELETE
/shops/{shopId}/option-groups`, plus `PATCH .../options/{optionId}` for the one
availability switch) and a dish reuses it through `optionGroupRefs`. On every
read that matters (storefront catalog, quote and checkout pricing) the referenced
groups are materialised alongside the dish's own inline groups, so everything
downstream is unchanged, and an option switched off in the library ("out of
Coke") disappears from every dish that uses it. Unknown or deleted refs are
skipped on read. Inline variant/add-on groups remain supported. Extras reach the
storefront catalog, the quote and checkout in the order the admin set them on the
dish, that is the order of the dish's own `optionGroupRefs` array, not any other
ordering (alphabetical, creation date, etc.).

A newly created shop starts with two library groups, seeded by `executeCreateShop`
through the same validation and repository code the manual create path uses: a
**Size** variant group (Small, Medium, Large; min 1 / max 1, as all variant groups
are) and an **Extras** add-on group (Extra cheese, Extra sauce, Extra portion;
min 0 / max 3). Every seeded price is a neutral `priceDelta` of 0 cents, since the
owner has not set real prices yet. Names are stored in the shop's original menu
language, with translations for the other supported menu language(s). Both are
ordinary option groups: the owner can rename, reprice, add or remove options, or
delete them. Nothing is locked, and deleting one does not bring it back. If seeding
fails, the shop is still created. Shops created before this change are not
backfilled, and restoring a wound-down shop does not seed again (it only flips
`isDeleted`).

The admin library page filters the groups by kind with **Variants** and **Extras** tabs (no "All" tab); Variants is the default tab when the URL has no `?kind=` (an invalid or stale `?kind=all` falls back to Variants, `?kind=addon` selects Extras). The Variants and Extras tabs show their group counts, and the active tab is kept in the URL. Each group's option list is a collapsible accordion that starts collapsed on load regardless of its option count, with an "N unavailable" badge in the header. Expand-all / collapse-all controls and the per-group toggle remain, and a user's explicit open/closed choice in the session overrides the default. A free option (price delta of 0) reads "No extra charge" / "Ohne Aufpreis" in the option list, never a bare "–", and each option's availability switch carries a visible "Available" / "Unavailable" ("Verfügbar" / "Nicht verfügbar") label next to it, on both the Variants and Extras tabs, while the switch's accessible name stays tied to the option's own name.

### Allergens and additives are mandatory

**Platform-owned fixed lists per country** (§13), ticked per dish. Germany
ships with the EU's 14 allergen groups and the German numbered additive
declarations. **A dish cannot be published without addressing both.** "Addressed" means each list is either filled in or explicitly ticked "contains none" — an empty list alone counts as undeclared (slice 2). Because
the lists are platform-owned, their labels are translated in every interface
language for free — an English menu never lacks allergen declarations because
the owner only typed English dish names.

Free text is not offered: it is unsearchable, untranslatable, and gives a
customer no way to filter "no nuts".

**Sizes and extras can carry their own allergens and additives** (built
2026-10-13). The dish popup lists the dish's plus those of the chosen options and
updates as the diner picks; a combo adds the extras picked inside it. An option
with nothing ticked adds nothing — the dish's own declaration is still what gates
the menu. Decision: [[option-allergens-undeclared-adds-nothing]].

### Dish order within a category

The owner sets the order of the dishes inside each category. It is stored on the dish, **per category**
(`categoryOrder: { [categoryId]: position }`), so a dish that lives in two categories has an independent
position in each. A category never reordered sorts by name; a dish without a position in a category (newly
added to it, or never ordered) sorts **after** every ordered dish, by name — adding a dish to a category does
not assign it a position, so it lands last. Removing a dish from a category, or soft-deleting it, needs no
cleanup: the menu filters by `categoryIds` first, and gaps in the numbering are fine because only the
relative value matters. The public catalog (`GET /shops/{id}/catalog`) applies the order
(`sortByCategoryOrder`, `domain/product/Product.ts`); the admin dish list stays one shop-wide list and
carries each dish's `categoryOrder` so the client sorts per category tab. Combos are not part of the
dish-order set (dish-order neither accepts nor requires them); they have their own order, below.

`PUT /shops/{shopId}/categories/{categoryId}/dish-order` with `{ "productIds": [...] }` (permission
`manage_menu`) saves the order. The body must be **exactly** the category's current dishes — no fewer, no
more, no duplicates, none from another shop or category — in the intended order, otherwise `INVALID_INPUT`
naming the offending ids; an empty list is valid only for a category with no dishes. Position is the 0-based
array index. It is idempotent: a dish whose position is already right is not written (its `updatedAt` is not
touched), so resubmitting the same order writes nothing. The response is the saved order (`{ id, name }[]`).
It is **not transactional** across the dishes: two admins reordering at once is last-write-wins per dish, and
a failure partway can leave a mixed order (no rollback; the owner just saves again). Audited as
`category.dishOrder.update`.

**Combo order.** Combos within a category are ordered the same way, through
`PUT /shops/{shopId}/categories/{categoryId}/combo-order` with `{ "productIds": [...] }`: same contract,
permission (`manage_menu`), idempotence and 0-based position stored in `categoryOrder[categoryId]`, with
validation and write logic shared with dish-order (`executeSetCategoryOrder`); the body must be exactly the
category's current combos (a dish id is rejected, as a combo id is by dish-order). Audited as
`category.comboOrder.update`. **In the storefront catalog a category's dishes always sort before its
combos** (`sortCategoryProducts`, `domain/product/Product.ts`): a combo's own order only ranks it among other
combos, never ahead of or interleaved with a dish, and unordered combos trail ordered ones by name. This
changed behaviour for a category that was never reordered: previously its dishes and combos were mixed
together by name; now the dishes come first by name, then the combos by name.

In the admin (`rs-admin`) Dishes list each dish row inside a category group has a drag handle; one drag
reorders one category. There is no cross-category drag — moving a dish to another category is done in the dish
editor. The new order shows at once and is saved with the endpoint above; if the save fails the list reverts
and an error message is shown. Mouse, touch and keyboard dragging are supported.

Reordering a filtered subset is ambiguous, so while a filter chip other than "All" or a search query is active
the handles stay visible but greyed out, with a tooltip saying to clear the filter and search. The
"uncategorized" group has no handle at all, since there is no category to order within.

### Availability

- **Availability switch** per dish (on/off, permanent — there is no
  sold-out-until-a-time concept), and independently per size or extra option.
  The switch is read through `GET /products/by-shop` and toggled through
  `PATCH /products/{productId}/availability`, which needs the `manage_stock` or
  `manage_menu` staff permission. By default (since 2026-11-29) only Manager
  and Owner hold either permission; Staff holds neither unless a platform
  operator grants it in rs-superadmin → Role permissions. The route was never imported in `src/index.ts`
  until 2026-11-25 (every PATCH returned a bare 404); `src/index.test.ts` now
  fails if any `src/functions/**/index.ts` is left unregistered.
- **Removed 2026-11-25:** the dish-level sold-out-until-a-time control
  (`unavailableUntil`, `isSoldOut`/`isAvailableNow`, the catalog `soldOut`
  field, the admin "Sold out today" button). A dish's availability is now
  decided by `isAvailable` alone; any `unavailableUntil` previously stored in
  the database is no longer read. The availability PATCH route silently ignores
  an `unavailableUntil` field in its body rather than rejecting it, so a stale
  client does not start getting errors.
- **Time-limited availability:** date range, days of week, daily time window
  (a lunch menu 11:00–15:00), with an optional offer price and label for that
  window. Already exists. **The offer price is now actually charged** — before
  2026-10-08 neither the server nor the storefront applied it. Fixed
  2026-10-08, pushed and deployed to dev 2026-10-09 (backend merge `7b8e4ee`,
  storefront merge `082fe93`).
- **Per fulfilment mode** (§3).
- **Per category** *(built 2026-10-12)*: each category has an on/off switch
  (Admin → Categories, a switch on each row; saves at once) and optional weekly
  times (Admin → Categories → edit → Visibility: days plus from/until, in the
  shop's time zone, no overnight windows). An off or out-of-hours category is
  left off the storefront, its dishes can't be ordered, and combos stop
  offering them. **A dish in two categories stays orderable while either is
  live** (confirmed by Manish 2026-10-13) — see [[category-switch-and-times]].
  Category times are **deliberately one window per day, no overnight window, and
  23:59 as an end time is never live**; widen only when a shop needs a
  late-night-only or split-lunch section (reuse the opening-hours format).
- **Offer labels** (a dish window's "Angebot des Tages") are translated like the
  other menu text: the shop stores one per menu language and a diner of another
  language sees it. A one-language shop shows the original string, as does any
  language the shop has not translated (§12).

### Combos

"Any pizza + drink for €12" — a fixed price for a bundle of choices. Tax is
computed from the components (§2).

**Combos list.** The Combos page lists every combo of the shop in full width, grouped under the category it is shown in, in menu order. Combos whose category is gone appear last under "Uncategorized". A search box filters by name, and four chips filter by state: All, On the menu, Switched off and Photo missing (combos with no photo). Each chip shows a live count. Each category header shows the number of combos and the column labels "Price" and "On menu". A row shows the photo (or "No photo"), the name, an on/off badge, a "Photo missing" badge when there is no photo, a "BMF 30 %" badge when the combo uses the BMF simplification, a summary of its choices with dish counts, the price, and an on-menu switch. The switch saves immediately. Turning it on for a combo without a photo is refused with a toast and an inline hint. Rows have no delete button. Clicking a row opens the editor; "New combo" opens it empty. The editor is a wide slide-over panel like the dish editor, and `?combo=<id>` or `?combo=new` in the address keeps it open across a reload. Loading, error, "no combos yet", "no match" and "access denied" (needs `manage_menu`) states are unchanged.

**Combo order.** Combos within a category can be put in their own order the same way dishes can (see "Dish order within a category": `PUT /shops/{shopId}/categories/{categoryId}/combo-order`); in the storefront catalog they always follow the category's dishes. On the Combos page, each combo row in a category has a drag handle; dragging reorders combos within that category only — never between categories, and the uncategorised group is not draggable. The new order shows at once, is saved in the background with a spinner on the handle, and reverts with the server's error message if the save fails. Dragging is disabled (handle inert, with a hint) while a search or a filter other than "All" is active, since reordering only makes sense on the complete, unfiltered list — the client always sends the category's whole combo list, never just the visible rows. Supports mouse, touch and keyboard. `GET /shops/{shopId}/combos` returns each combo's `categoryOrder`, used to show combos positioned-first-then-by-name.

**Combo editor.** The panel has a header, a section list on the left, the active section, and a footer. The header has a close button, the combo name, the category name as a subtitle and, only when the shop has a second menu language, an inline language toggle. In the second language the name, the description and the name of every choice are edited directly. A dot on the language pill shows when any filled text lacks a translation, and "Use the <original language> text" (the original language's name, as on Edit) copies the original into an empty field. The sections are Basics (photo, name, description, price, category), Choices, Tax and Availability. Each shows a status line: photo missing or complete, how many choices have a dish (or "Add a choice"), BMF or split by dish prices, on the menu or "Off" (read-only text, not a control). The editor has **no On the menu switch**: a combo is switched on or off the menu only from its row in the Combos list, where a combo without a photo cannot be switched on (toast and inline hint). The photo is optional, but a combo cannot be on the menu without one; the server's `COMBO_IMAGE_REQUIRED_TO_ENABLE` refusal is explained the same way. The footer has "Delete combo" (edit mode only), a saved/unsaved indicator, Discard and Save changes. Discard and Save are disabled until something changed. **Save** saves in one press, with or without a photo. Creating a combo, including the photo and switching it on, is described under "The Add combo screen" below. Delete asks for inline confirmation ("Delete the combo "X"? Past orders keep it.") and is the only place a combo can be deleted. Closing the panel, navigating away or reloading with unsaved changes asks for confirmation. A successful save and a successful delete skip that warning. **New combo** opens a separate screen instead of this one — see "The Add combo screen" below.

**Choices and tax.** A combo has 1 to 5 choices. Each choice has a name and 1 to 50 dishes. Choices are shown as numbered cards with the dish count and the selected dishes as removable chips. "Add dishes" opens a picker listing dishes by category with prices. Dishes can be ticked one by one, or a whole category can be ticked at once. Ticking a whole category only ticks the dishes the category has at that moment. Dishes added to the category later do not join the choice. A choice whose category is fully ticked shows as "All current <category> dishes". "Remove this choice" is hidden when only one choice is left. With more than one choice, a grip handle lets them be reordered by dragging or with the keyboard. The order on screen is the order saved. By default the VAT is split over the chosen dishes by their own prices. In Germany only (`countryCode` DE) the BMF simplification (30 % of the price counts as drinks) can be chosen instead. For other countries the Tax section only describes the split by dish prices.

### The Add combo screen

Admin → Combos → **New combo** opens its own panel, modelled on the Add dish screen
above. The combo editor above is now Edit-only. Everything not listed here (sections,
Choices and tax, languages) is the same as in Edit.

**No "On the menu" switch.** Neither the header nor Availability has one: a combo that
does not exist yet cannot be on the menu. Once created it starts off, and is switched on
or off from its row on the Combos list, exactly like a newly added dish.

**Status lines and required items.** The status lines are truthful and never disabled.
Basics and Choices each show "N required left" (grey while untried, orange once the owner
has pressed the primary button and something is still missing) or "Complete".
Availability shows "Off · add a photo to switch on" while no photo is attached, or "Will
switch on once created" once one is. Tax is unchanged (split by dish prices, or BMF 30 %
drinks). Four things are required: **Name, Price above €0.00, at least one Category, and
at least one valid choice** — a choice with a name and 1–50 dishes (the combo-specific
item with no dish equivalent). The photo stays optional, with its existing note "optional,
needed to switch on".

**Primary button.** "Create combo" is never disabled. While any required item is missing
it reads "N required left"; pressing it jumps to the first section that still has
something missing and shows inline errors there: "Enter a name.", "Enter a price above
€0.00.", "Choose at least one category.", "Add at least one dish to a choice." Once all four are
satisfied, pressing it creates the combo with the same rule as Add dish. **With a photo**,
it is created off the menu, the photo is uploaded, then it is switched on through the
availability endpoint. **Without a photo**, it is created and saved off the menu, and the
save is never refused for lacking one. If the upload or the switch-on fails, the combo
stays created (off), the panel stays open with a message, and the next press retries only
the step that failed — never a second combo.

**Footer and badges.** There is no "All changes saved" / "Unsaved changes" text, because
nothing has been saved yet; the footer is just Cancel and the primary button. Leaving
mid-fill by a real navigation still asks for confirmation (the usual unsaved-changes
guard). The Name, Price and Category labels carry a "Required" badge; Description says
"(optional)" in its own label.

- The owner builds and edits a combo on the **Combos** page (see the paragraphs above): name, price, category, and 1–5 choices, each a list of 1–50 dishes. The diner picks one dish per choice; sizes and extras that cost extra still cost extra.
- **Each dish of a combo becomes its own order and invoice line** at its share
  and its own VAT rate ("1 × Pasta-Menü: Pomodoro 9,00 € 7 %", "1 × Pasta-Menü:
  Coca-Cola 3,00 € 19 %"), so invoices, discounts and correction invoices need
  no special handling. The basket and menu show one line at the combo price.
- **An item refund always takes the whole combo** (§7).
- A combo vanishes from the menu when any choice has nothing orderable left.
  Its allergens are the union of every dish it offers.
- **A combo has one optional photo** (4:3, same crop and size check as a dish). It can be saved without one, but only while it is off; see "Photo rule" in §6 (`COMBO_IMAGE_REQUIRED_TO_ENABLE`). **Its name, description and choice names can be translated** into the second menu language, using the editor's language toggle. *(Built 2026-10-11.)*
- Not yet: time windows, offer prices or per-mode switches for combos. All three
  are **later, not v1** (decided 2026-11-16, §22): a combo is a fixed offer at a
  fixed price with no per-mode variant.

*Built 8e (2026-10-09, code-tested and pushed; browser checks pending). Why:
[[combo-pricing-and-refunds]].*

### Also in the core design

**Dietary tags are built:** vegan, vegetarian, halal, gluten-free and
lactose-free. **Spice level is built too**, as its own per-dish field
(`spiceLevel`: mild / medium / hot), not as a dietary tag. Customer notes on a
line ("no onions") and per-item preparation time are built. **Checkout upsell
("add a drink?") is parked — see §22.**

### Photos

**Photo rule (changed 2026-11-26; replaces "a dish/combo cannot be saved without a photo").**
A dish or combo can be created, edited and saved **without a photo, and its last photo
can be removed, but only while it is off** (`isAvailable: false`). A write that would
leave it **on with no photo is refused with 409 `{ error, code }` and changes nothing**
(the one exception is creating one already switched on: nothing exists yet to conflict
with, so that refusal is **400**, with the same body);
the server never switches an item off on its own. Exact mapping:

| Situation | Code | Message |
|---|---|---|
| Dish: create with `isAvailable: true` (**400**) | `PRODUCT_IMAGE_REQUIRED_TO_ENABLE` | "A dish can't be turned on without a photo. Add a photo first, then turn it on." |
| Dish: update or `PATCH .../availability` with `isAvailable: true`, no photo (409) | `PRODUCT_IMAGE_REQUIRED_TO_ENABLE` | "A dish can't be turned on without a photo. Add a photo first, then turn it on." |
| Dish: the write would leave it on with no photo without asking to turn it on (remove the last photo while it stays on; any edit of a legacy on-dish that has none) | `PRODUCT_IMAGE_REQUIRED` | "This update was refused because it would leave an available dish with no photo. Turn the dish off first, or keep a photo." |
| Combo: create with `isAvailable: true` (**400**) | `COMBO_IMAGE_REQUIRED_TO_ENABLE` | "A combo can't be turned on without a photo. Add a photo first, then turn it on." |
| Combo: turned on with no photo by `PUT` or availability (409) | `COMBO_IMAGE_REQUIRED_TO_ENABLE` | "A combo can't be turned on without a photo. Add a photo first, then turn it on." |
| Combo: left on with no photo (last photo removed while on, or `PUT` of a legacy on-combo with none) | `COMBO_IMAGE_REQUIRED_TO_ENABLE` | "This update was refused because it would leave an available combo with no photo. Turn the combo off first, or keep a photo." |

"After the write" means the photos the request sends (else the stored ones) and the
`isAvailable` it sends (else the stored one). Removing the last photo and sending
`isAvailable: false` in the same request is allowed. Turning off is always allowed. The
photo check runs before the "needs a category" check; either can refuse. A combo removed
of its photo through the generic dish update (`PATCH /products/{id}`, `images: []`) gets the
combo code, picked by `combo` being set on the row.

**Create-time defaults.** A brand-new dish or combo can never have a photo yet (photos
are uploaded after create), so creation never produces an item that is on: an explicit
`isAvailable: true` is refused with **400** (the "create" rows above), and leaving `isAvailable` out
creates it **off** (it used to default to on when the dish had a category). A combo `PUT` that
leaves `isAvailable` out keeps the stored value (it used to mean "on").

**Bulk and automatic paths (checked 2026-11-26).** Nothing else can turn an item on:
the only writers of a product's `isAvailable` are create, update, availability and the
combo create/update above. The admin's JSON dish import calls `createProduct` per row,
so imported dishes arrive off. Order, category, option-group (ref clean-up), tax-class
bulk-apply, shop restore and wind-down writes copy the product unchanged or delete it;
option-level `setOptionAvailability` switches an option, not a dish. A product `schedule`
is only an offer price and times; it never touches `isAvailable`. **Existing data:** rows
saved before this rule may be on with no photo; they stay as they are (the storefront
shows what is stored), but any edit that would keep them on is refused until a photo is
added or the item is turned off.

One per dish, one per option, a logo and a cover per restaurant. **Accept
anything up to 10 MB; auto-orient, resize and re-encode on upload**, with an
in-browser crop to a fixed ratio the owner can adjust. Storage is not gated by
tier. Owners will not produce correctly-sized images and should not have to.

**The server normalises every cover and dish upload** (built 2026-11-13): it
decodes by the file's real content (JPEG, PNG, WebP, GIF, TIFF, AVIF; HEIC/HEIF,
SVG and anything undecodable are refused), applies the EXIF orientation,
centre-crops to the exact stored size (§16), re-encodes in the declared format
and drops all metadata, including GPS. The minimum source size is judged after
orientation. The upload link still issues only JPG, PNG and WebP; accepting
other declared types is a product decision, not made. **The logo** (built
2026-11-15) gets the same 10 MB cap, JPG/PNG/WebP type check and decode, EXIF
orientation and metadata drop, but is never cropped: it is shrunk to fit inside
640 x 96 px (2x its §16 display box), never upscaled, with no minimum size.

**Uploads go browser → blob storage directly.** Dish photos, shop logos and shop
cover images are uploaded straight from the browser to Azure Blob Storage with a
short-lived SAS link the backend generates; the backend never proxies the image
bytes. Two things follow, and a missing one blocks uploads in the browser:

1. The storage account's CORS rules must list every front-end origin that
   uploads: the three deployed static apps, plus `http://localhost:5174` (admin)
   and `http://localhost:5175` (superadmin) in **dev only** (declared in
   `infra/main.bicep`, `env == 'dev'`). Production has no localhost origin in
   storage CORS, ever.
2. Every uploading front-end's CSP `connect-src` must include the storage blob
   host (`https://*.blob.core.windows.net`).

The fixed local dev port map is: storefront **5173**, admin **5174**,
superadmin **5175**, backend (Azure Functions) **7071**; port 5176 is retired.
Admin and superadmin must therefore run on exactly 5174 and 5175 (Vite
`strictPort`): those are the only local origins allowlisted for direct blob
uploads in the dev storage CORS rule. The storefront (5173) does no direct blob
uploads, so `http://localhost:5173` is deliberately not in that list.

#### Security headers (CSP) — Stripe

Each of the three front-ends (rs-admin, rs-storefront, rs-superadmin) ships a
strict CSP through its `staticwebapp.config.json`: a `script-src 'self'`
baseline, no wildcards, and no `'unsafe-inline'` or `'unsafe-eval'` on
`script-src`. Stripe's browser-side code needs explicit allowances, and only the
apps that load it carry them (directive requirements per
<https://docs.stripe.com/security/guide#content-security-policy> and
<https://docs.stripe.com/connect/get-started-connect-embedded-components?platform=web#csp-and-http-header-requirements>):

- **rs-admin** (Connect embedded onboarding/management): `script-src` and
  `frame-src` include `https://connect-js.stripe.com` and `https://js.stripe.com`.
- **rs-storefront** (Stripe.js / Elements / Payment Element at checkout):
  `script-src` and `frame-src` include `https://js.stripe.com` and
  `https://*.js.stripe.com`; `frame-src` also includes `https://hooks.stripe.com`
  (3D Secure / redirect flows); `connect-src` includes `https://api.stripe.com`.
- **rs-superadmin**: no browser-side Stripe usage (verified by reading its
  source; it only makes server-proxied REST calls to the backend's
  `/webhooks/stripe*` and `/shops/{id}/stripe/*` endpoints). Its CSP is
  unchanged and needs no Stripe hosts.

**rs-storefront's managed-Function HTML responses did not carry these headers at all.**
`staticwebapp.config.json`'s `globalHeaders` is applied by Azure SWA to static files only — it is never
applied to the SWA-managed Function in `api/` (`api/src/functions/shopShell.js` → `api/src/lib/shell.js`),
which serves every storefront HTML page (`/`, `/shops/*`, `/legal/*`). So the customer-facing storefront
(card payments, personal data) shipped NO CSP, NO clickjacking protection, NO nosniff and NO referrer policy
on its HTML, even though `staticwebapp.config.json` declared all four. Fixed: `api/src/lib/securityHeaders.js`
is the single hand-written copy of the four header values; `shell.js` imports it directly and spreads it into
every HTML response the shell Function returns, and `scripts/generate-staticwebapp-config.mjs` regenerates
`staticwebapp.config.json`'s `globalHeaders` from the same module (`npm run check:swa-config` fails the build
if the two ever diverge) — so the CSP string is written by hand exactly once. Unit tests
(`api/test/securityHeaders.test.js`) assert every shell return path carries all four headers and that the CSP
equals `staticwebapp.config.json`'s `globalHeaders`. Deployed-site verification (the storefront HTML on the
dev site actually carrying these headers) is pending: `main` has not been pushed as of this writing.

The deployed admin's CSP previously omitted the Connect hosts, which blocked
embedded onboarding on the deployed site while it worked locally (no CSP there);
see `infra/PROD-RUNBOOK.md` §11 row 15 for the deployed-site check.

### Where a dish lives

A product belongs to exactly one shop — never to a user — and carries its own
variants, extras, media, tags and allergen data. There is no separate
shop-to-product mapping: availability, price and ordering are edited on the dish
itself. Categories are per shop and flat (no nesting). Every stored document shares
one base contract (optional tenant marker, tags, metadata, version, soft
deletion via `archivedAt`/`isDeleted`), so backups, analytics and compliance
exports work the same across containers. Records are soft-deleted, never
destroyed. A soft-deleted dish is **not found** to every write — update,
availability and delete each answer `NOT_FOUND` rather than silently editing or
re-flagging it — while `findProductById` itself stays unfiltered so the combo
and pricing paths can still tell a missing dish from a deleted one.

### Menu content is typed by hand, or bulk-imported from JSON

No import from photos or competitor exports in v1; the model must not preclude
one.

The admin has one bulk path: Products page → "Import Products" → upload a JSON
array of `{ name, description, price }`. `name` and `description` are strings
(`description` may be empty); `price` is a plain number in the shop's major
currency unit (`12.5`) and is converted to cents on create. Photos are never
imported: any `image_url` is ignored and the photo is added afterwards in the
dish editor.

The modal offers a downloadable example file (`dishes-import-example.json`) so
a user starts from a working template.

Clicking the dimmed backdrop outside the dialog or pressing Escape closes the
modal, same as the close button. Both are ignored while an import is running.
On the preview step (parsed rows not yet imported) they ask for confirmation
before discarding.

---

## 7. Orders

### Lifecycle

```
PLACED       → ACCEPTED, REJECTED, CANCELLED
ACCEPTED     → IN_PREPARATION, CANCELLED
IN_PREPARATION → READY, OUT_FOR_DELIVERY
READY        → COMPLETED
OUT_FOR_DELIVERY → COMPLETED
ACCEPTED/READY/OUT_FOR_DELIVERY → REFUNDED (full refund, see §8)
COMPLETED    → (end)
REJECTED     → (end)
CANCELLED    → (end)
```

`ACCEPTED` carries a ready-time. `REJECTED` and `CANCELLED` carry a reason and a
timestamp. `IN_PREPARATION` is derived (accepted and within prep time), not
pressed. `READY` only for collection and dine-in; `OUT_FOR_DELIVERY` only for
delivery. An uncollected `READY` order auto-completes by age — **4 hours after
its promised time**, not at end of day.

Every transition is appended to the order's history with who and when.

A staff "Cancel order" action (same permission as a refund) exists for the three
in-play states: it does a full refund with a decline-style reason that the guest
is shown. Detail under Refunds in §8.

**The existing code's lifecycle is payment-only** (`pending_payment | paid |
failed | cancelled | refunded`). Payment state becomes a separate field; the
lifecycle above is the workflow. This is the largest reshape in the backend
and the first thing built (§17).

### Two identifiers

- **`orderRef`** — short, human, spoken aloud (`AB3-K7P`). Shown everywhere:
  storefront, kitchen screen, emails, bag labels. Not sequential, so it leaks
  nothing about volume.
- **Invoice number** — sequential, per restaurant, in the fixed format
  `R-YYYY-NNNNN` (§10). Appears only on the invoice PDF, labelled
  "Rechnungsnummer".

### What the customer can do after ordering

- **Cancel, self-service, until the restaurant accepts** — on the diner's order
  page, reached by a secret link shown right after ordering and sent in the
  confirmation email. Cancelling takes a button press plus a confirm, so an
  email link-scanner opening the link can never cancel. The card reservation
  is released, so nothing is charged. After acceptance the kitchen has
  committed ingredients; the customer phones the restaurant.
- **Edit — never.** Recalculating totals, adjusting payment and re-issuing a
  receipt for a wrong pizza is a phone call.
- **See status — yes, on that same order page** (changed in slice 4a,
  2026-10-02: the cancel link needed somewhere to land, and showing the status
  there cost nothing extra). It refreshes itself; no live push.

### Refunds

**A refund only exists once money has been taken**, which means after
acceptance. Before that, declining or cancelling simply releases the card
reservation (§8) — nothing to refund.

**Owners and Managers can refund, full or partial, with a reason recorded**
(internal, never shown to the diner). Staff can only if Manish gives their role
the "Refund orders" permission in superadmin. **Superadmin cannot refund on a
restaurant's behalf** — the platform can see, and contact the restaurant.

**Two ways to refund** (Manish, 2026-10-05), never mixed in one refund — do two
refunds instead:

- **Tick items.** Staff choose which order lines, and how many of each, to
  refund. Each item is refunded at **its own VAT rate**, so a missing cola is
  corrected entirely at 19 %. This follows §17 UStG: tax is corrected at the
  rate of what was actually refunded.
- **Combos:** ticking any dish of a combo ticks the whole combo; one part of
  a combo can't be refunded on its own by item (use a free amount instead).
  *Built 8e.*
- **Discounts:** a ticked item gives back what was actually paid for it after
  the discount, shown on the correction invoice as the item plus an
  "Anteiliger Rabatt" line. *Built 8d.*
- **Free amount.** For goodwill not tied to an item. The amount is split across
  VAT rates **in proportion to what is still unrefunded at each rate**, counting
  earlier item refunds. This proportional split is the accepted practice only
  for lump sums not tied to items. An item whose rate a free amount has already
  used up can then only be refunded as an amount.

**Every refund automatically creates a correction invoice** (§10), emailed with
the refund email. The money goes back to the diner's card from the restaurant's
own Stripe account; Stripe's original fee is not returned. Refunds made directly
in the restaurant's Stripe dashboard are picked up by the Connect webhook
(`charge.refunded`), recorded as a free-amount refund, and get their correction
invoice from the order timer within a minute. Refunds our app makes are tagged
`metadata.source = ordering-app` at Stripe so the webhook never counts them twice.

**Edge cases (Manish, 2026-10-17; built the same day).** A **full refund of an
order still in play** (accepted, preparing, ready, out for delivery) ends it:
new final state "Erstattet" (`REFUNDED`), off the live board, no ready/done
buttons, diner page "Order refunded — this order is closed". The backend
state stays `REFUNDED`, but rs-admin's order-state chip for it reads
"Cancelled" ("Storniert"), not "Refunded"/"Erstattet"; the separate
payment/money chip still reads "Refunded"/"Erstattet" (Manish, 2026-11-29:
admin orders avoid a doubled "Refunded" chip). Partial refunds
leave it active. A refund Stripe later **fails or cancels** (`refund.failed`,
`refund.updated`, `charge.refund.updated`) is reversed, never deleted: the
payment drops back, a reversing Rechnungskorrektur is issued, only the
restaurant is emailed, no automatic retry. A **declined/cancelled order partly
refunded in the dashboard** still gets the rest back automatically, worked out
from Stripe's own refund list. Decision: [[full-refund-ends-order]].

**Cancel order (Manish, 2026-11-28).** An accepted, preparing, ready or
out-for-delivery order gets a dedicated "Cancel order" action (same
`refund_orders` permission). It is a full refund of everything still unrefunded
that takes one of the decline reasons (`too_busy`, `item_unavailable`,
`closing_soon`, `other`) instead of a free-text internal reason. It reuses the
full-refund path (correction invoice, failure handling, ends the order exactly as
any full refund does), but the reason **is** shown to the guest — in the refund
email and on the order page, worded like the decline reasons, in de and en —
unlike an ordinary refund's free-text reason, which stays internal. Exception:
reason `other` shows no guest-facing sentence at all here (just the "cancelled
by the restaurant" status/email line with no reason detail), because the decline
sentence for `other` ("the restaurant could not take your order") is only true
for an order that was never accepted, and this action by definition cancels one
that was (decided 2026-12-02, t_0e340757). The activity log records it under its
own `order.cancel` action.

### Idempotency

Every submission carries a client-generated key so a double-click, a retry or a
re-delivered webhook returns the existing order rather than creating a second.

### When Stripe's webhook is lost (built 2026-10-13)

A paid checkout no longer depends on the webhook alone. While the diner's order
page is open, each poll asks Stripe directly once the card has been reserved for
15 s with no order yet, and builds the order through the same code the webhook
uses (order id = checkout id, so a second build is refused). A timer every
2 minutes does the same for checkouts 2–60 minutes old. After 45 minutes it gives
up: card released, time slot freed, checkout deleted; the page says nothing was
charged. After 2 minutes of waiting the page adds "taking longer than usual".
Unfinished checkouts expire after 1 hour (Cosmos TTL on `checkout_sessions`).

---

## 8. Payment

### Every order is paid online

**Every order is paid online through Stripe before it reaches the kitchen**
(Manish, 2026-10-03) — collection and table orders alike, and every order needs
an email. The diner pays by **card, Apple Pay or Google Pay**. **No PayPal for
now:** Stripe doesn't offer it to platforms whose businesses take payments
directly (Connect direct charges; the restaurant is the merchant) without a
manual approval these platforms don't get. Later options: ask Stripe anyway, or
a separate PayPal integration — a second payment provider, so more work. **There is no pay in person** — the earlier
cash / "pay on collection" option was deleted from the code, not hidden; old
slice-4a orders read as "not paid online". This reverses the 2026-10-01 rule
that a restaurant could go live without Stripe: connecting Stripe is now a
go-live requirement (§16). Why: [[every-order-paid-online]].

### Stripe onboarding follows the admin's language

The embedded Stripe Connect onboarding and management screens in the admin app
**follow the admin's selected UI language** — German shows `de-DE`, English
shows `en-GB`. If the admin switches language while the screen is open, it
changes live without restarting the onboarding flow. Any **separate Stripe-hosted
popup window** Stripe may open (e.g. for sign-in or verification) is Stripe's own
page, outside this app's control, and follows the browser's language instead.

### Stripe onboarding status has three states

A shop's `stripe.connectOnboardingStatus` is `not_started` (nothing submitted
yet — also what a freshly created account is stored as), `pending` (details
submitted, Stripe still verifying) or `complete` (charges enabled). It is synced
from the live Stripe account on every `createStripeAccountSession` and
`getGoLiveStatus` call and by the `account.updated` webhook. **`complete` is
sticky** — a later sync never downgrades it — while `not_started` and `pending`
always follow the live account. Before this, a new account was stored as
`pending` and could never step back down, so an owner who abandoned onboarding
saw "verification pending" forever; stale shops correct themselves on the next
sync.

### Stripe business profile is prefilled at account creation

When a restaurant's Connect account is first created, `business_profile.url`
(the shop's storefront link, `<STOREFRONT_BASE_URL>/shops/<slug>`) and
`business_profile.product_description` ("Online food ordering for <name>") are
prefilled, so Stripe's "Business website" question doesn't block onboarding for
restaurants with no site of their own.

- The url is only sent when `STOREFRONT_BASE_URL` is a real public domain (not
  local dev or unset) — it reuses `storefrontDomainName()`. The description is
  always sent.
- This happens **once, at `accounts.create`**, so it can never overwrite a
  website the owner enters in Stripe's onboarding.
- **Known, accepted, non-blocking risk:** Stripe verifies the url
  asynchronously after submission
  (docs.stripe.com/connect/handling-api-verification). While onboarding, the
  shop's page may show the "offline" placeholder, which could later surface as an
  `invalid_url_website_incomplete_under_construction` requirement. That does not
  block onboarding completion and is visible through the existing onboarding-status sync.
- Slug renames: the url given to Stripe keeps resolving, because retired slugs
  redirect to the live slug (§16).
- **Out of scope / unverified:** backfilling `business_profile` on accounts that
  already exist and are mid-onboarding. That needs `stripe.accounts.update`, a
  restricted-key permission check, and a check that doesn't clobber an
  owner-entered url — left for a follow-up if wanted.

### Stripe account creation is idempotent per shop

`accounts.create` is sent with the idempotency key `connect-account:<shopId>:<generation>`
(`stripeAccountCreateIdempotencyKey`), so concurrent onboarding-session requests
for a shop with no account yet (double-click, retry) get the same Stripe account
back instead of creating two and orphaning one. Before this, the check-then-create
raced; two test accounts were seen for one shop.

- `shop.stripe.connectAccountGeneration` (absent = 0) exists for a future
  "disconnect" feature: it must increment it when clearing `connectAccountId`, so
  reconnecting gets a fresh key and a genuinely new account rather than Stripe
  replaying the old one within its 24h idempotency window. No disconnect exists yet.
- Stripe rejects a reused key with *different* params inside 24h, so a shop rename
  between two creates in that window errors instead of creating a second account.

### Reserved at checkout, taken on accept

**The diner's card is only reserved at checkout; the money is taken when the
order is accepted** (Manish, 2026-10-03):

1. At checkout Stripe reserves the amount. The order exists only once Stripe
   confirms the reservation.
2. Accepting — by staff, or by auto-accept (§5) — takes the money. If Stripe
   refuses, the order is declined and everyone is told; an order is never left
   accepted but unpaid.
3. Decline, diner cancel and timeout release the reservation. Releasing costs
   nothing, while a refund keeps Stripe's fee, so the restaurant pays nothing
   for orders it never makes. The diner's bank may still show the released
   amount as "pending" for a few days; the decline and cancel texts say so.
4. A failed release is retried every 15 minutes, the restaurant is emailed
   once, and order history shows it in red.

**Checkout copy says "charged if your order goes ahead", not "charged when
the restaurant accepts" (decided 2026-11-28, Manish):** under auto-accept the
money is taken the instant payment is confirmed, before any accept step the
guest ever sees, so the checkout summary and payment-step notes no longer
promise a reserve-then-accept sequence to the guest. Same text for every
restaurant. The order-waiting page, cancel hints and emails are unchanged —
they correctly describe "reserved, then charged on accept" for the window
while an order is still waiting for the restaurant.

A reservation lasts about 7 days, far longer than any order waits. Why:
[[card-reserved-until-accepted]].

### When the platform's own Stripe key is unusable

One platform key serves every restaurant's captures. If it is expired, revoked
or missing a permission, taking the money fails for everybody — a fault of the
platform, not of the diner's card. **Such an order is held, not rejected:** it
stays `PLACED` with a marker, the capture is retried every minute (auto-accept
shops) or staff can press Accept, and the first successful accept clears the
marker. The wait is bounded by the shop's own decline timeout (§5): at that time
the order is rejected with the reason `payment_unavailable`, the reservation is
released, the diner gets a non-blaming email, and the rejection is **not**
counted as a missed order, so no restaurant is auto-paused by a platform fault.
An order past that time cannot be accepted; the diner must re-order. **A real
card decline is unaffected** — it still rejects at once with `payment_failed`.
The diner's order page carries a "payment held" flag only while the order is
still `PLACED` and marked. The failure raises a platform alert (a log line every
time, and an email to the platform alert address at most once per 15 minutes per
process), and every failed Stripe call on a money path logs whether it was a
permission/config fault, a card decline or a transient outage. Only a restricted
live key (`rk_live_…`) is ever used on the platform account, never the account's
secret key. Because Stripe refuses payment-method-domain registration to
restricted keys, **Apple Pay / Google Pay domains are not registered
automatically** in production: registration is best-effort, fails harmlessly,
and wallets need the domain registered per connected account in the Stripe
dashboard (a product decision, not yet taken).

### The restricted key's permission list

The platform account is driven by one **restricted** live key (`rk_live_…`), created in the Stripe
dashboard with exactly the permissions below and nothing more. The list is derived from the project's
own Stripe SDK calls (Stripe's documented way: map each call to a Dashboard permission). The Connect
resources must have their **connected-accounts** permission enabled, because the payment, refund and
account calls run with the restaurant's account (`Stripe-Account`).

| What the code does | Stripe call | Permission in the Dashboard |
|---|---|---|
| Reserve the money at checkout (direct charge on the restaurant's account) | `paymentIntents.create` with `Stripe-Account` | Payment Intents: Write (for connected accounts) |
| Read a payment (reconcile, verify a capture) | `paymentIntents.retrieve` | Payment Intents: Read (for connected accounts) |
| Read the charge behind a payment (`expand: ['latest_charge']`) | `charges` via expand | Charges: Read (for connected accounts) |
| Take the money on accept | `paymentIntents.capture` | Payment Intents: Write (for connected accounts) |
| Release the hold on reject | `paymentIntents.cancel` | Payment Intents: Write (for connected accounts) |
| Refund an order | `refunds.create` with `Stripe-Account` | Charges: Write (for connected accounts) |
| List a payment's refunds | `refunds.list` with `Stripe-Account` | Charges: Read (for connected accounts) |
| Create a restaurant's connected account during onboarding | `accounts.create` | Connected Accounts: Write |
| Read a connected account's status | `accounts.retrieve` | Connected Accounts: Read |
| Embedded onboarding session | `accountSessions.create` | Account Sessions: Write |
| Start a subscription checkout | `checkout.sessions.create` | Checkout Sessions: Write |
| Read a checkout session (confirm the subscription) | `checkout.sessions.retrieve` | Checkout Sessions: Read |
| Read a subscription (current period, price) | `subscriptions.retrieve` | Subscriptions: Read |
| Change, cancel, resume or schedule a subscription | `subscriptions.update`, `subscriptions.cancel` | Subscriptions: Write |
| Pay an open invoice (retry a failed payment) | `invoices.pay` | Invoices: Write |
| Open the billing portal | `billingPortal.sessions.create` | Customer portal: Write |
| **Not granted —** register the wallet domain | `paymentMethodDomains.list` / `.create` | none. Stripe refuses this endpoint to restricted keys by design, so it is deliberately omitted; the code skips it for restricted keys. |
| **Not needed —** verify a webhook signature | `webhooks.constructEvent` | none. It uses the endpoint signing secret, not the API key. |

Every call above is issued on the **platform account**, but the Connect ones are scoped to the
restaurant's connected account, so enable the connected-accounts permission for Payment Intents, Charges,
Connected Accounts and Account Sessions. When the key is created, cross-check this list against the key's
**request log** in the Dashboard (Developers → API keys → the key → View request logs): a `403` on any
call means a permission is missing, and never-used permissions can be removed.

### Direct charges, zero fee

Stripe Connect direct charges into the restaurant's own connected account. The
existing code already has embedded onboarding, an account-session flow, and
both the platform and the Connect webhooks. Each restaurant's Stripe account
is created in the restaurant's own country — a German restaurant gets a German
account in euros — whatever country the platform itself is registered in.

### No tips

Removed from scope outright (§22): a tip taken at checkout lands in the
restaurant's account as business income, and getting it to staff means payroll.

---

## 9. Subscription and limits

> **Built: 7a (2026-10-07, merged to `dev`).** Accepted orders are counted per
> calendar month in the restaurant's time zone. Admin banner at 80/90/95 % and
> red at 100 %, shown to every role, Upgrade only for owners; owner email when
> each threshold is crossed (plus one at 100 %). **The hard stop is at checkout
> only** — orders already paid and waiting can still be accepted, so a month can
> end a few over. The paused storefront page has **no** upgrade link (diners
> can't upgrade; the one-click upgrade is the admin banner). Superadmin can
> override any limit per restaurant (reason + optional expiry); staff logins
> beyond the cap can't sign in (newest first; nothing deleted); decline watch in
> superadmin. A missing plan record means no limits (fail open). **Capability
> keys are not built yet** — they arrive with the first add-on module, since
> nothing in v1 is gated by capability. Billing behaviour below is 7b; owner
> test orders count like any other (7c dropped 2026-10-07). Why: [[order-limit-design]].

### Tiers

| | **Basic** | **Pro** | **Max** |
|---|---|---|---|
| Monthly | free | €29 | €59 |
| Yearly | free | €290 | €590 |
| Orders / month | 30 | 300 | unlimited |
| Staff logins | 5 | 5 | 5 |
| Menu items | unlimited | unlimited | unlimited |

**Orders per month is the only gate.** Staff logins are capped at five on every
tier. Menu items are unlimited. Everything else — card payments, delivery,
tables, the embed when it exists — is available to every tier. The tiers are a
pure volume ladder; upgrade pressure comes from success.

**Every number above is configuration**, set per plan in superadmin, with a
per-restaurant override. No trial: Basic *is* the trial. A trial or a plan
change can be granted by hand from superadmin with a reason and an expiry (the
existing `superadmin_override` mechanism).

> Decided 2026-11-30 (amended same day, t_73393cd5: this page is now the **Subscription section of the Shops
> side panel**, with no page heading of its own; `/shops/:id/subscription` redirects to the panel; the content
> below is unchanged): the superadmin Subscription page opens on one compact
> summary card, not two always-open forms. The card shows the plan in force with plain-English status
> ("Free plan", "Active subscription", "Payment past due") and source ("this is the plan's default", "this
> was manually overridden"), plus any active plan or limit override (who, why, until when) in the same card;
> nothing is shown for an override that does not exist. Operators visit mostly to check status, so the
> override forms sit behind **+ Override plan** and **+ Override limit** buttons, each form with a Cancel.
> Read-only operators see no buttons and no forms; removing an existing limit override is unchanged (write
> access only). In the limit form, unlimited is an **Unlimited** checkbox, not a typed `-1`; the number field
> accepts 0 or higher. The API contract is unchanged: unlimited is still `-1` on the wire.
> Superadmin subscription reads also carry `overriddenByLabel` and `limitOverride.setByLabel` (t_d7faa72c): the
> operator's display name, or email if they have no name, so the card can show who set an override rather than
> a raw id. Both are resolved at read time from the cached platform-operator record, never persisted, and are
> `null` when the operator record is missing or deleted.

### Plan card copy (rs-admin)

> Decided 2026-11-29: plan cards list only things the product actually does, and only real
> differences between plans. The static feature checklist (online ordering, catalog, dashboard,
> email notifications, basic analytics, custom branding) is now **identical on every plan card**
> — none of it is plan-gated, so showing it as a paid-only "extra" was false. The only things
> that differ between plan cards are the dynamic numeric limits (orders/month; staff accounts,
> currently 5 on every tier so it reads the same everywhere today). "Priority support" was
> removed outright: it is a business promise, not something the code can verify or enforce.
>
> The card text is hardcoded in `rs-admin` (`src/pages/SubscriptionPage.tsx` +
> `public/locales/{en,de}/common.json`) — there is no superadmin-editable "plan document" or
> database field for plan feature copy (`Plan` only carries `name`/`limits`/pricing/sortOrder).
> A future prod update to this copy means shipping a new `rs-admin` deploy, same as any other
> UI text — there is no separate manual data-fix step in superadmin.
>
> Decided 2026-11-29, joint walkthrough: plan cards are compact and show only the plan name, the
> "Current Plan" mark, one short description line, the price, orders per month (shown prominently,
> since it is the real per-plan difference) and the button. The static checklist no longer repeats
> on every card: it is shown **once** below the cards under "Every plan includes:" /
> "In jedem Tarif enthalten:", together with a staff-accounts line when every visible plan has
> the same `STAFF_ACCOUNTS` limit. That line is derived from the live plan data each render
> (`uniformLimitValue` in `rs-admin`), never hardcoded. If plans ever diverge on that limit (or one
> lacks it), the shared block drops the line and each card shows its own staff-accounts limit
> next to orders per month. `ORDERS_PER_MONTH` always stays on the card.

### Entitlements are data, never plan names

Each plan is a row: numeric limits plus a list of capability keys. Every gated
action asks "is this restaurant entitled to X?" — never "is this restaurant on
Pro?". **No plan name ever appears in a condition anywhere in the code.** A
future module (invoicing, reservations) is a data change, not a deploy, and can
be switched on for one restaurant.

### Billing

Monthly or yearly, yearly cheaper. **Upgrades take effect instantly.**
**Downgrades take effect at the end of the paid period** and are **blocked
until the restaurant is already under the target tier's limits** — a shop with
more staff than the lower tier allows must remove them first.

> Decided 2026-12-02: the rs-admin Subscription page (`src/pages/SubscriptionPage.tsx`) now shows
> a "Manage invoices & payment method" link in the Current Plan section as soon as the shop has a
> Stripe billing customer (`subscription.billingCustomerId` present), i.e. it has been on a paid
> plan at some point — not only after a card payment has failed. It opens Stripe's customer portal
> through the existing `/shops/{shopId}/subscription/portal` endpoint, the same one the
> failed-payment banner's "Update card" button uses. A shop that has always been on the free plan
> has no billing customer, so the link is hidden there (the backend would answer
> `BILLING_ACCOUNT_MISSING`).
>
> Decided 2026-12-02: downgrading to a lower paid tier, or switching to the free plan, now opens a
> confirm dialog first; it used to fire the mutation on click. The dialog states the date the
> current plan stays active until (`currentPeriodEnd`) and the order limit that applies afterwards
> (e.g. "Your current plan stays active until 2.1.2027. After that you switch to Basic (30 orders
> per month)."). Only confirming calls the existing cancel/downgrade mutation; Escape, a backdrop
> click or Cancel close it with no API call. The scheduled-cancellation banner and its keep-plan
> button are unchanged.
>
> Decided 2026-12-02: once a downgrade or cancel-to-free is scheduled (confirm dialog accepted), the
> **target** plan's card on the rs-admin Subscription page (`src/pages/SubscriptionPage.tsx`) shows a
> "Geplant"/"Scheduled" badge in its header and its CTA becomes a disabled "Ab {date}"/"From {date}" button
> (the date is `subscription.currentPeriodEnd`, the same field the confirm dialog already shows), instead of
> an empty footer or a live downgrade button. This applies both to a whole-subscription cancellation
> (`cancelAtPeriodEnd`, target = the free/default plan) and to a scheduled downgrade between two paid plans
> (`scheduledChange`, target = `scheduledChange.planId`). The card never gets a second "keep current plan"
> button — the scheduled-change banner's "Plan behalten"/"Keep Plan" button stays the only way to resume;
> clicking it (`cancelScheduledChange`) clears the schedule and the card returns to its normal state once the
> subscription query refetches.
>
> **Fixed 2026-12-02.** Subscribing to a paid plan for the first time — a brand-new Stripe Checkout
> Session, before the shop has any `billingSubscriptionId` — applied the plan but wrote no Activity row:
> `executeHandleCheckoutSessionCompleted` never called `logAudit`. It now logs `subscription.upgrade`
> (area `subscription`) once the Checkout Session actually attaches a new `billingSubscriptionId`; the
> actor is the owner/staff who returned to confirm the checkout, or `system`/`stripeWebhook` if only the
> raw Stripe webhook landed. Because both the webhook and the owner's confirm call can fire for the same
> checkout, the handler only logs when the stored `billingSubscriptionId` actually changes, so whichever
> call runs second stays silent instead of writing a duplicate row. An in-place upgrade/interval switch
> (`subscription.upgrade`), a scheduled downgrade (`subscription.change_scheduled`), cancelling a scheduled
> downgrade (`subscription.change_cancelled`), scheduling the whole subscription's cancellation
> (`subscription.cancelScheduled`), resuming it — "Plan behalten" (`subscription.cancelResumed`), and a
> superadmin manual plan assignment or removal (`subscription.override` / `subscription.override_removed` /
> `subscription.override_expired`) were already logged correctly and needed no change.
>
> **Decided 2026-12-03:** the "Manage invoices & payment method" link stays visible in every
> subscription status that has a billing customer (active, past_due, canceled, expired). This was
> already the behaviour and is now confirmed, not changed.
>
> **Decided 2026-12-03:** the link now opens Stripe's customer portal in a new browser tab instead
> of redirecting the whole admin page; the admin's Subscription page stays open in its own tab. It
> is implemented by opening a blank tab synchronously on click, then pointing it at the portal URL
> once the backend session request resolves; on failure the tab is closed and the existing error
> message shows. No backend change: the portal's return URL still points back to the admin's own
> Subscription page (`adminSubscriptionUrl` in
> `src/application/subscription/_shared/billingAccess.ts`, unchanged).
>
> Known, out of scope, tracked separately: Stripe Checkout and the portal open in English
> regardless of the admin's own language (this applies to the new-tab portal link too), and the shop
> owner's email field can be empty. Neither is touched by this change.

### Warnings and the hard stop

- **80%, 90%, 95%** of the monthly order limit: a persistent banner in admin
  that cannot be dismissed, and an email to the owner each time.
- **100%: hard stop on every tier**, free and paid. The storefront shows
  "ordering paused" with a one-click upgrade. Because upgrades are instant, a
  restaurant that hits the wall mid-service is trading again in seconds.

  ⚠️ The hard stop on *paid* tiers was flagged as a retention risk and chosen
  anyway; it stands.

### What counts as an order

**Only accepted orders.** Rejected, cancelled and failed-payment orders do not
count. **Owners' own test orders count like any other** (Manish 2026-10-07:
every order is a real card sale with a real invoice number, so there is no such
thing as a free test order). **Once accepted, cancelling does not
return the slot, and neither does a full or partial refund** — a refunded order
still counts toward the monthly limit. The admin Subscription page says this next
to the monthly order count (`subscription.ordersRefundNote`, 7a). The only way to dodge the counter is to reject before
accepting, which sends the customer an unambiguous rejection — and rejection
rates are tracked on a rolling window and surfaced in superadmin, so a
restaurant rejecting more than a threshold, or spiking near its limit, is
visible. Detection, not prevention.

### Failed payment

After a card fails: **7 days grace with three warning emails, then drop to
Basic with the excess preserved but suspended.** The storefront keeps taking
Basic's 30 orders; staff beyond the cap cannot log in until seats free up;
nothing is deleted. Everything is restored the instant they pay. Deleting a
restaurant's data because a card expired is unforgivable; hiding it is not.

### Multiple restaurants

One owner account can hold several restaurants with a multi-location
dashboard (the owner **Overview**, built 8f). **Each restaurant carries its own
subscription**, paid separately, possibly on different tiers — one subscription
per restaurant, not one combined bill (default 27; the old "billed together"
wording is retired). **Limits never pool**: the overview shows each
restaurant's limit on its own and never adds them up.

### Shops per owner

> **Built:** the shop-count limit is enforced when a shop is created.

Every owner account may own up to a number of shops. The default is **3**.

**Effective limit** = the owner's own `maxShops` if it is set (not null), else
the global `maxShopsDefault` (stored in system config, default 3).

- **Per-owner override:** superadmin `PATCH /platform/users/{userId}/limits`
  with body `{ "maxShops": <integer >= -1> | null }`. `-1` means unlimited (the
  shop-count check is skipped); `null` means follow the global default. Any
  other value (non-integer, below -1, not a number) is rejected with
  `INVALID_INPUT` and nothing changes.
- **Global default:** `maxShopsDefault`, changed by superadmin
  `PATCH /platform/config`. It must be an integer **>= 1**. `-1` is **not**
  accepted globally; unlimited exists per owner only.

**What counts.** The rule is the same when creating a shop and in
`GET /platform/owners` (both use `findOwnedShopIds`): a shop counts if it is
not deleted (`isDeleted = false`) **and** the owner has an active
(`isActive = true`) membership with role `owner` on it. Shop status does not
matter: live, paused, auto-paused and superadmin-suspended shops all count.
Deleted shops never count.

Platform staff (superadmin) are exempt from the check. If the system-config
read fails during shop creation, the check fails open to a default of 3.

**Lowering a limit never deletes, pauses or disables any existing shop.** It
only blocks creating new shops until the owner's count is under the limit.

This shop-count limit is separate from the monthly order limit earlier in this
section: "Superadmin can override any limit per restaurant" refers to order
limits, not shop count.

---

## 10. Invoices and receipts

### Every accepted order gets one complete invoice

Issued on acceptance, once the money is taken; emailed as a PDF with the
"accepted" email, and downloadable by the diner from their order page and by
staff from order history. Declined, cancelled and timed-out orders get none.
Invoices print names in any Latin, Greek, Cyrillic, Chinese, Japanese or Korean
letters (embedded Noto Sans fonts, 2026-10-13); characters outside those print
as "?".

**Every order gets the same complete invoice under §14 UStG** (Manish,
2026-10-04) — no separate small-amount layout: the seller from the restaurant's
Impressum with its tax number (Steuernummer) or VAT ID; a running number; issue
date; supply date (Leistungsdatum — the acceptance date); items and quantities;
net amount, rate and tax per VAT rate; the gross total; and the buyer's name.
Email and phone never appear.

**The diner's billing address is optional, and required above €250** (a gross
total strictly over 250,00 €) — the point where the small-invoice exemption of
§33 UStDV stops applying. When given, it is printed.

**A delivery fee is printed as its own line at its own rate** ("1 × Liefergebühr
2,50 € 7 %", after the dishes) and counts in the per-rate totals and the gross
total; the €250 rule is judged on the total including the fee. **The delivery
address is never on the invoice** — only the optional billing address (built
8b, 2026-10-09; checked on invoice R-2026-00019).

**The platform generates these invoices itself, not through Stripe Invoicing.**
Why: [[own-invoices-not-stripe-invoicing]]. Electronic invoice formats
(XRechnung, ZUGFeRD) are not needed for invoices to consumers.

### Numbering is fixed: `R-YYYY-NNNNN` per restaurant

Every restaurant uses the same format, `R-<year>-<5 digits>` (e.g.
`R-2026-00001`), with **its own sequence that restarts each calendar year in the
restaurant's time zone**. Separate yearly number ranges are allowed as long as
each number is used once (UStAE 14.5 Abs. 10). Restaurants no longer choose
their own prefix and counter (replaced 2026-10-04): one less thing to set up
before going live.

Guardrails: **a number is consumed when the invoice is issued** (on
acceptance), not when the order is placed, so rejected orders and abandoned
baskets leave no gaps; two simultaneous orders can never take the same number;
correction invoices draw from the same sequence.

### Every refund creates a correction invoice

**"Stornorechnung"** when the first refund covers the whole order (all items
ticked in full, or the full amount entered); **"Rechnungskorrektur"** otherwise;
**never "Gutschrift"** (Manish, 2026-10-04). It references the original
invoice and shows negative amounts per VAT rate — refunded items listed by name
at their own rate, or one partial-refund line per rate for a free amount (§7).
It is emailed with the refund email and listed for download next to the
original. Releasing a reservation before acceptance needs none, since no
invoice existed yet. A German tax adviser checks the layout once.

### No tax number, no invoices

Owners enter a **tax number on the Legal page**; it is printed only on invoices,
never in the public Impressum. An invoice needs either it or the VAT ID. A
restaurant cannot go live without one (§16); one already live without either
keeps taking orders, but gets no invoices until one is filled in.

### Stored as an immutable snapshot, rendered on demand

The PDF is **not** stored. At issue, every fact the receipt shows — the
restaurant's legal details as they were that day, each line's name, quantity,
price and rate, totals, invoice number, date, the buyer's name and address,
the Stripe payment-intent id, and the **template version** — is copied into
one record that never changes. The PDF is rendered from it whenever asked.
Old template versions stay in the code so a 2026 receipt re-rendered in 2028
looks like a 2026 receipt.

Advantages over storing files: tiny, re-renderable in any language,
exportable as CSV for an accountant, searchable.

### Invoice language (reversed 2026-11-20)

- The snapshot's `language` is the **diner's page language at issue time**
  (`order.language`). An order with none (older orders) falls back to the
  shop's original menu language. This **reverses** the original design, where
  the shop's language decided; see §12.
- A **correction or cancellation always keeps the original invoice's
  language**. It is never re-evaluated from the order's current page language,
  so re-rendering an old document (monthly ZIP export, diner or staff
  download) is never affected by a later language change.
- **English invoices still print recognisable German legal terms**, for a
  German tax audit: "Steuernummer / Tax ID" and "USt-IdNr. / VAT ID" (always
  shown when set), and an English correction or cancellation is headed
  "Rechnungskorrektur / Invoice correction" or "Stornorechnung / Cancellation
  invoice" (German term first) — never "Gutschrift". A plain English invoice
  is headed "Invoice". Cross-references to other documents stay
  single-language. The footer is three columns wide, so the tax ids get their
  own column only while there is room, otherwise they are listed under the
  shortest existing column.
- **Money and dates are German-formatted on every `invoice-2026-11`
  document**, whatever the language: `29,80 €`, `20.11.2026`. Only the words
  are translated. (The frozen `receipt-2026-10` renderer is unchanged.)
- The `invoice-2026-11` renderer's labels live in per-language translation
  files (`src/domain/invoice/translations/`), so a third language there is a
  new translation file, not a code rewrite. The frozen `receipt-2026-10`
  renderer is untouched and keeps its text inline; it will not gain a language.

### Template versions: `receipt-2026-10` and `invoice-2026-11`

**Every new invoice and correction is stamped with the current template
version**, `invoice-2026-11` (the "Restaurant Ordering" design, built
2026-11-20) — a full redesign of the table, settlement and footer, not a
tweak:

- **Table:** columns are Pos. / Beschreibung / Menge / Einzelpreis / MwSt. /
  Betrag. Identical order-item rows (same dish, same modifiers, same rate,
  same unit price) are merged into one row with the quantity summed; the
  delivery-fee line and each dish of a combo are never merged.
- **Settlement:** one net line, one VAT line per rate, then a dark
  Gesamtbetrag/Korrekturbetrag bar, with a Bezahlt/Erstattet badge and the
  paid/refunded note (see below).
- **Footer:** three columns — managing director, commercial register, bank
  details — each omitted when empty, so a shop with none of the new legal
  extras (below) prints no fourth column at all.
- **Pagination:** a repeating header, a running "Seite X von Y" line, and the
  Einzelpreis column is dropped beyond 2 pages.
- The previous version, `receipt-2026-10`, keeps rendering unchanged — same
  code path, same layout — for every invoice snapshot already stamped with
  it. **Old template versions are never deleted from the code**: re-rendering
  an existing snapshot must reproduce the receipt exactly as issued, so a
  change to printed text or layout is always a new template version, never an
  edit to an old one (see below).

### The Stripe transaction id, on every invoice

**The Stripe payment-intent id is copied into the invoice snapshot at issue
time** (`payment.stripePaymentIntentId`) and printed inside the settlement
note — "Bezahlt am … per Online-Zahlung (Stripe, Transaktion pi_…)." on a
normal invoice, "Erstattet am … auf die ursprüngliche Zahlungsart (Stripe,
Transaktion pi_…)." on a correction — so the restaurant's own records and
Stripe's dashboard can be matched straight from the PDF, without opening
admin.

### Optional legal extras: Geschäftsführer, Amtsgericht/HRB, IBAN, BIC

Four further fields can be set on the Legal page, **independent of the
Impressum**: **Geschäftsführer** (managing director), **Amtsgericht + HRB
number** (an invoice-only register pair, separate from the Impressum's own
register fields), **IBAN** and **BIC**. All four are free text, optional, and
printed on the invoice only when set — an empty one adds nothing: no blank
label, no empty footer column. They print in the `invoice-2026-11` footer
only (the three-column layout above); `receipt-2026-10` ignores them, since a
re-rendered old snapshot predates their existence.

**They have no go-live effect.** They are not part of Impressum completeness,
the go-live checklist, or any §16 gate — a shop can go live, stay live, and
issue invoices with all four blank forever. They exist purely so a restaurant
that wants them on its invoice (bank details for a bank-transfer-minded
customer, a Geschäftsführer line some trade customers expect) can add them
without the Impressum's own fields having to carry invoice-only information.

**Kept for eight years** — the retention German tax law imposes on invoices
since 1 January 2025 (it was ten). The archive outlives the restaurant's account
and any customer anonymisation (§15): an invoice is a tax record the restaurant
is legally required to hold. Owners can download any invoice from admin, and a
month's invoices and correction invoices in one download: a ZIP of the PDFs
(`invoices-YYYY-MM.zip`, owner only) rendered from the snapshots, grouped by the
date each document was issued in the restaurant's local month, so a November
correction for an October order is in November's batch. The ZIP of the documents
was chosen over a CSV of the data: it replaces fetching the same single PDFs one
by one, and the receipt is the record to keep. Invoices and corrections are also
inside the owner's data export.

**Backup is not archive.** The database's 30-day point-in-time restore (§20)
does not satisfy the eight-year duty. Orders and invoice snapshots are
therefore also exported to a write-once archive store and verified against
checksums: a daily `archiveTimer` Function in the backend (02:17 UTC) writes a
timestamped JSONL + manifest archive of `orders` and `invoices` to the private
`records-archive` blob container, each run under its own prefix so no blob is
ever overwritten, then downloads it again and checks it against the manifest's
SHA-256 checksums and counts. The deployment identity carries Cosmos data read
(Built-in Data Reader on the app database) and blob write (Storage Blob Data
Owner), both from `infra/main.bicep`. The container's 2922-day (eight-year)
retention policy is still **unlocked**: the period is to be confirmed with a
tax adviser before that policy is locked, because locking is irreversible. Re-rendering an old invoice must not change its content: a change
to the invoice's printed text requires a new template version.

**Business buyers and e-invoices — parked (Manish, 2026-10-13).** Every buyer is
a private customer; there is no company-name / VAT-ID field and no XRechnung or
ZUGFeRD output. Revisit before the German B2B e-invoice duty (2027 for sellers
over €800k prior-year turnover, 2028 for all) or when a shop asks for
catering/office orders. Invoices of €250 or less are exempt (§27(38) UStG, §33
UStDV), which covers almost every takeaway order.

---

## 11. Accounts, roles and people

### Owners sign in with Entra; everyone else is local

- **Owners** register and sign in through **Microsoft Entra External ID**
  (self-service sign-up; the existing MSAL integration). Registration comes
  first; creating a restaurant is a separate step afterwards, which is what
  makes one identity holding several restaurants natural. **A restaurant has
  exactly one owner**, the person who created it (Manish, 2026-10-13): no
  co-owner invite and no superadmin "add owner"; helpers get a staff login with
  a role, so billing, Stripe and legal stay with one clear person.
- **Managers and staff are local accounts** the owner creates by hand:
  **username and password, no email, no self-registration.** Usernames are
  unique per restaurant, not globally, so every restaurant can have a
  `kitchen`. Staff sign in at a restaurant-specific address
  (`/<slug>/staff`) the owner bookmarks on the tablet. No self-service
  password reset — the owner resets from the staff list. Passwords hashed,
  attempts rate-limited, lockout after repeated failures.
  **Staff page feedback (rs-admin, UI only):** deleting a login opens the app's own
  confirm dialog naming the person ("Delete {{name}}'s access?" / "They won't be able
  to sign in anymore.") with the red destructive confirm button, like every other
  delete in admin — not a native browser confirm. Each action shows its own toast:
  "Access created", "Password changed", "Access deactivated", "Access activated",
  "Access deleted" (German: "Zugang angelegt", "Passwort geändert", "Zugang
  deaktiviert", "Zugang aktiviert", "Zugang gelöscht"). A newly created login appears
  in the list the moment its toast shows, with no wait for a background refetch.
- **Customers have no accounts. Ever.** Guest checkout always; an optional
  "remember my details on this device" tickbox stored in the browser only.

The existing invitation subsystem (staff invited as Entra users by email) is
removed.

ℹ️ Entra will not put a user's email on the sign-in token unless each app
registration lists `email` as an optional claim — requesting the scope does
nothing — and self-service sign-ups store their address where it is not a
claim source. Solve at tenant setup; copyshop lost a debugging session to it.

### Three fixed roles

**Owner** (everything, including billing), **Manager** (menu, prices, orders,
staff, refunds, and **reports by default** via "View reports and takings",
which Manish can untick in superadmin — not billing), **Staff** (see orders and
work the kitchen: accept, decline, mark ready, dispatch/hand over, complete, and
switch busy mode; and **see full customer details on every
order** — name, email, phone, notes, billing and delivery address, on
collection, dine-in and delivery orders alike, so staff can call or hand off
correctly; still no prices, never reports, no refunds, and cannot switch a
dish's availability — that is a Manager/Owner job). This was decided
2026-11-21: staff always saw this in practice, so the restriction was corrected
in the spec, not the code. **Decided 2026-11-29:** staff's default permission
set drops `manage_stock` (`DEFAULT_ROLE_PERMISSIONS.staff` is now
`['view_orders']` only); only Manager and Owner switch dish availability by
default, and the switch is permanent, not "for today". Changing the code
default does not retroactively edit a `role_permissions` document already
persisted in Cosmos — if one exists with the old staff grant, a platform
operator must open rs-superadmin → Role permissions → Staff row, untick the
stock/availability permission (`manage_stock`) and Save; there is no other way
to fix an already-persisted doc, and it must never be done by writing to Cosmos
directly. Multiple people in each.
`listStaff` also returns `rolePermissions: { manager, staff }` — the live
role→permission map (read-only here; only the superadmin role-permissions
editor, `platform/role-permissions`, can change it). Lets the shop-owner
"+ New login" UI show real role capabilities without needing platform access. **Manish defines what each role can do, globally, from
superadmin; owners cannot change it in v1.** The existing per-shop custom role
CRUD is removed. No Driver role until own-driver delivery has real users.

### Interface language is per person

Each account carries its own language (`'de' | 'en'`), stored on the account and used on every
device/sign-in — not a per-browser or per-device choice. A German owner and an English-speaking
manager work on the same restaurant in their own languages.

- **First sign-in** (no language stored yet): default to the browser's language if it's `de` or
  `en`; otherwise **fall back to the restaurant's language** (never a hard-coded `'en'`), derived
  from the shop's country the same way as the legal page (§15): `de` for `DE`/`AT`/`CH`, `en`
  otherwise. The chosen language is persisted back to the account immediately so it sticks for
  every later sign-in. If there is **no restaurant yet** and the browser's language isn't `de`/`en`,
  show English for that session but **do not persist it**: the account's language stays unset, so
  the restaurant-language fallback above applies (and is persisted) as soon as a restaurant exists —
  including immediately after the first restaurant is created, without requiring a reload.
- **Every later sign-in**: the stored language wins outright; the browser's language is never
  consulted again.
- **Staff on a shared tablet**: logging in always applies that staff member's own language (by
  the same first-sign-in-then-persisted rule above), overriding whatever the previous person on
  that device left active.
- **Changing it**: either account can change its own language at any time from account settings;
  the change is saved immediately. The account-settings window closes itself once the save succeeds.
  If the save fails, the UI reverts to the previously stored language, an error is shown, and the
  window stays open, so the displayed language and the saved language never disagree.

API shape, implemented end to end:
- **Owner** (`GET /users/me`, `PATCH /users/me/language`): `language?: 'de' | 'en'` (absent until
  chosen); `GET /users/me` additionally returns `restaurantLanguage?: 'de' | 'en'` — the language
  of the earliest shop this owner belongs to, absent for platform operators and for an owner with
  no shop yet. The frontend uses `restaurantLanguage` as the first-sign-in fallback.
- **Staff** (`GET /staff/me`, `PATCH /staff/me/language`, and the `POST /staff/login` result):
  `language: 'de' | 'en' | null` (null until chosen) plus `shopLanguage: 'de' | 'en'` — the
  shop's language, always present since a staff account always belongs to exactly one shop. The
  frontend uses `shopLanguage` as the first-sign-in fallback.
- Only two codes exist platform-wide (the same `MenuLanguage` type menus already use) — there is
  no separate "supported languages" list to keep in sync.

### Superadmin

Only Manish at first, with the full set: see everything, change subscriptions,
suspend a restaurant, edit a restaurant's content — **every use written to the
audit log and visible to that restaurant.** A superadmin permission model exists
from the start, everyone defaulting to full access, so an invited helper can be
restricted later without a rewrite. **Impersonating an owner is not offered**
(parked, §22). A per-owner `maxShops` override set here is durable: it survives the owner's own sign-ins and audited actions, not just the moment it was set.

- **Superadmin look and navigation (decided 2026-11-30):** the console uses rs-admin's
  design language: self-hosted Roboto, flat white bordered cards (no glass/blur), pill
  buttons, bordered inputs, an eyebrow + title + one-line description on every page, and
  the same compact sidebar rows. Colours stay superadmin's own: a flat pale-blue page
  (`#f0f4ff`), dark-indigo text, indigo accent. Never rs-admin's warm neutrals or black
  buttons. The sidebar is grouped: **Dashboard** (top, no label); **Restaurants** (Shops,
  Owners, Orders, Change Requests); **Watch** (Decline watch, Content reports);
  **Platform** (Plans, Roles, Food & tax lists, Legal, Cover images); **Settings** on its
  own line after the groups; then, at the bottom, **Account** and **Sign out**. Orders
  stays disabled until a shop is open. Routes and permissions are unchanged. **Account**
  is a read-only row showing who is signed in (the signed-in email); there is no account
  editing.
- **Superadmin status chips and button touches (decided 2026-12-02):** every status
  chip/tag in the console (shop status, legal "Due"/"Overdue"/"Not accepted",
  content-report status, subscription state, plan flags, activity-log entity type,
  decline-watch flags, dashboard counts) renders through one shared `Badge` component
  (`rs-superadmin/src/components/ui/Badge.tsx`), never a hand-written class string. A
  badge is a full pill (`rounded-full`), 2px/10px padding, 12px/weight-600 text, with an
  optional 6px dot in the label's own colour before the text; the dot is decorative
  only, the label always states the status in words. Six soft-tint variants, each
  >= 4.5:1 text/background contrast: `success` (bg `#dcfce7` / text `#166534`),
  `warning` (`#fef3c7` / `#92400e`), `attention` (`#ffedd5` / `#9a3412`; the in-between
  state, worse than warning, not yet danger), `danger` (`#fee2e2` / `#991b1b`), `info`
  (`#dbeafe` / `#1e40af`), `neutral` (`#f1f5f9` / `#334155`). A badge stays on one
  line; if its label is too long for a narrow screen the whole pill wraps to its own
  line, never mid-label. Buttons keep rs-admin's pill shape (unchanged) through the
  shared `MyButton` component: primary adds a subtle shadow
  (`0 1px 2px rgba(49,46,129,.25)`) on top of its existing weight-600 label; secondary
  is a white pill with an indigo border; danger is a white pill with a red border and
  red text; confirm dialogs keep their solid red confirm button as-is. Small secondary
  text keeps using the existing `--color-muted` token; no new greys. Not a redesign:
  layout, copy and behaviour are unchanged, this only unifies how existing chips and
  buttons are painted.
- **Superadmin "soft action button" (decided 2026-12-02):** every in-row/in-card
  action that used to be a plain indigo text link with a trailing arrow (e.g. Dashboard
  "Open"/"Review"/"Usage"/"View all", the shop panel's "+ Assign plan"/"+ Override
  limit"/"View orders"/"Open owner", content reports' "Go to Storefront") now renders
  through a shared `ActionButton` component
  (`rs-superadmin/src/components/ui/ActionButton.tsx`) instead of a hand-written link
  class. It is a pale-indigo pill: fill `#e0e7ff`, text `#312e81`, 600 weight, 13px,
  `rounded-full`, padding `5px 14px`, hover fill `#c7d2fe`, a visible 2px focus ring,
  and a minimum tap height of 44px on phone / 32px on desktop. It works
  polymorphically as a `<Link>`/`<a>` or a `<button>`; disabled renders a real
  disabled `<button>` with a grey fill and no hover. A long label wraps inside the
  pill rather than truncating or forcing a second line of pills. Destructive actions
  are excluded (danger stays `MyButton`'s red outline, unchanged). Plain prose/body-copy
  links (e.g. "Open in Shops" inside a sentence, external URLs) are unaffected — they
  stay ordinary links.
- **Owners API (built):** `GET /platform/owners` (read level; any platform
  role) lists restaurant owners, paginated (`page` default 1, `pageSize` default
  20, max 100) and searchable by email or name. Owners with zero shops are
  included. Each row: `userId`, `email`, `name`, `maxShops` (null = follows the
  global default), `effectiveLimit`, `shopCount`.
- **Owners page in superadmin (built):** route `owners`, reachable from the
  sidebar nav. Server-paginated, debounced-search table of owners (email/name),
  showing one merged "Shop limit" column (`"<limit> (default)"` or
  `"<limit> (custom)"`, derived from `maxShops`/`effectiveLimit`; the API still
  returns both fields, only the display is merged), `shopCount`, and an "At
  limit" badge when `shopCount >= effectiveLimit` (never shown when `effectiveLimit` is
  unlimited). The owner's raw `userId` is not shown in the row; a "Copy ID"
  action exposes it on demand. A compact "Default max shops" control sits above the table and reads and writes the
  global default (integer ≥ 1; -1/unlimited is not offered for the global
  default). Per-row "Edit shop limit" dialog offers **Use global default**
  (clears the override, i.e. sends `maxShops: null`), **Unlimited** (`-1`), or
  **Custom** (integer ≥ 1); it shows the current global default inline and, if
  the chosen limit is below the owner's current `shopCount`, a note that this
  never deletes or disables existing shops — it only blocks new ones. Invalid
  values are rejected client-side before any request is sent.
- **Audit entries (built):** every change writes an audit entry with shopId
  `platform` and actorType `superadmin`. A per-owner change is action
  `user.limits.update`, entityType `user`, change field `maxShops` (from/to). A
  global default change is action `config.maxShopsDefault.update`, entityType
  `systemConfig`, entityId `global`.
- **Platform email switch (built):** the platform config also holds `emailEnabled`
  (default **off**; §17). `GET platform/config` returns `maxShopsDefault`,
  `emailEnabled` and the read-only `emailTransportConfigured` (true when the
  email transport is fully configured, independent of the switch).
  `PATCH platform/config` accepts `maxShopsDefault`, `emailEnabled`, or both; a
  patch changes only the fields it names and an empty one is rejected. Each
  change is audited per field — action `config.emailEnabled.update` (or
  `config.maxShopsDefault.update`), actor type superadmin, shop `platform`,
  entityType `systemConfig`, entityId `global` — and a field sent with an
  unchanged value writes no entry.
- **Booking-ahead limit (built, 2026-11-26):** the platform config also holds
  `scheduleHorizonDays` — whole days a diner may book ahead, **1 to 6, default
  4** (§4 "ASAP or scheduled"). `GET platform/config` returns it (an old
  document without it, or with an out-of-range value, reads as 4);
  `PATCH platform/config` accepts it alone or with the other settings, rejects
  anything that is not an integer from 1 to 6, and leaves untouched whatever
  settings it does not name. A change is audited per field — action
  `config.scheduleHorizonDays.update`, actor type superadmin, shop `platform`,
  entityType `systemConfig`, entityId `global`, change field
  `scheduleHorizonDays` (from/to) — and an unchanged value writes no entry.
- **Activity log retention (built, 2026-11-28):** the platform config also holds
  `auditLogRetentionDays` — how many days an activity (audit) log entry is kept,
  platform-wide, superadmin only. **Default 1825 days (5 years) when never
  saved.** That default is a decision dated 2026-11-28 that replaced an earlier
  "default unlimited" decision, also dated 2026-11-28 and superseded the same
  day; unlimited is no longer the default. `GET platform/config` returns it (an
  old document without it, or with an unreadable value, reads as 1825);
  `PATCH platform/config` accepts it alone or with the other settings, and
  leaves untouched whatever settings it does not name. **A finite value must be
  an integer of at least 90; `-1` means unlimited and is always allowed and
  deletes nothing.** Anything else is rejected as `INVALID_INPUT` and the stored
  value is left unchanged. Changing it is itself audited — action
  `config.auditLogRetentionDays.update`, actor type superadmin, shop `platform`,
  entityType `systemConfig`, entityId `global`, entityName "Activity log
  retention", change field `auditLogRetentionDays` (from/to) — and an unchanged
  value writes no entry.
  - *Preview before saving:* `GET platform/config/audit-log-retention-preview?days={n}`
    (platform read level) takes `days` as the literal `unlimited` (or `-1`) or an
    integer of at least 90 (otherwise `INVALID_INPUT`) and answers
    `{ wouldDeleteCount }` — how many entries the sweep would delete right now
    at that value. `unlimited` answers 0 without querying. A finite value counts,
    partition by partition, the entries strictly older than `now − days`, across
    every shop (deleted shops included) and the `platform` partition.
  - *Daily sweep:* the `auditLogRetention` timer runs at 04:15 UTC and deletes
    activity-log entries only (container `audit_logs_v2`), across every shop
    partition and the `platform` partition. It never touches orders, invoices or
    any other container. The boundary is **strictly older than the cutoff**
    (`timestamp < now − days`), not "at or older": an entry exactly at the cutoff
    survives that day and goes the next. Unlimited issues no query and no delete.
    Each entry is deleted on its own, so one failure is counted and logged
    (`[retention] action=auditLog.delete.failed shopId=… id=…`, no personal data)
    and never stops the rest or widens what is deleted; the next day's run retries
    it. A delete that finds the entry already gone is not a failure. One summary
    line is logged per run. Where `ENABLE_TEST_CLOCK_ROUTES` is `true` (dev),
    `POST platform/test-clock/retention/audit-logs` (superadmin, body `now` and
    optional `onlyPartitionKeys`) runs the sweep as of a chosen date; it is not in
    the OpenAPI spec.
  - *Superadmin UI:* Platform Settings offers Unlimited or a number of days
    (minimum 90). Saving a value calls the preview endpoint first; if it reports
    any entries would be deleted, the UI asks for confirmation, states the
    deletion is permanent and shows the exact count, before sending the `PATCH`.
    A value that deletes nothing saves immediately. English only — superadmin has
    no UI language switcher.
- **Cover image library (built, 2026-11-26):** superadmin keeps a platform-wide
  library of pre-made shop cover images, **at most 50**. Superadmin-only write
  (`POST platform/cover-images/upload-url`, `POST platform/cover-images`,
  `PATCH` and `DELETE platform/cover-images/{imageId}`); `GET platform/cover-images`
  is read level, so Platform.ReadOnly sees it too. It is stored in the existing
  system-config container as its own singleton document (id `cover_image_library`),
  not folded into the `global` config doc, and the files live under
  `platform/cover-library/`, never under a shop. Images are held to the shop-cover
  rules (1920 × 384, card 960 × 192). Every change is audited — actions
  `platform.cover_image.register`, `.rename` and `.delete`, actor type superadmin,
  shop `platform`, entityType `coverImageLibrary`; an unchanged rename writes no entry.
- **Cover image upload limit and retry (built, 2026-11-30):** the superadmin
  upload (get upload URL, then the file to storage, then register) has a 60-second
  client-side time limit. On a timeout or network failure the crop dialog and the
  picked image stay open with the message "The upload did not finish. Check your
  connection and try again." and a Try again action. Try again reuses the same
  cropped image, and if the file was already stored it does not upload it again —
  it only retries adding it to the library. Wrong-size and library-full failures
  also keep the dialog open now, with their existing messages unchanged. Cancelling
  an in-flight upload aborts it and discards the picture. rs-admin's own shop
  cover-image upload (`src/features/shops/coverImage.ts`, used from
  `ShopSettingsPage.tsx`) has the same no-timeout, discard-on-failure behaviour and
  was not changed here (separate ticket if wanted).
- **In-page confirmations in the superadmin panels (2026-12-02, rs-superadmin):**
  the leave-with-unsaved-changes warnings in the shop, plan, owner and cover-image
  panels and the delete-cover-image confirmation now use the app's own in-page
  dialogs (`UnsavedChangesDialog` / `ConfirmChangesDialog`) instead of the browser's
  native `confirm()`. What counts as unsaved and when delete is blocked is
  unchanged, and the delete wording is the same (shops that already picked the
  image keep their own copy). In the shop panel the offline-modal confirm button
  for "Take offline" and "Block from going online" is now danger-red instead of
  indigo; "Bring back online" and "Restore shop" stay indigo.
- **Platform default cover (built, 2026-11-29):** superadmin picks one library
  image as the platform default (`POST platform/cover-images/{imageId}/default`,
  same superadmin-only write permission as the rest of the library). It is stored
  as `defaultImageId` on the same singleton document; register, rename and delete
  writes preserve it. Audited as `platform.cover_image.set_default`; choosing the
  image that is already the default writes nothing. The current default cannot be
  deleted — `DELETE` returns 409 (`DEFAULT_COVER_IMAGE_IN_USE`) until another image
  is chosen. `GET platform/cover-images` (and the shop-side list) report
  `defaultImageId` (`null` when none). A default whose image no longer exists is
  treated as no default.
- Lowering a limit below the owner's current shop count never deletes or
  disables shops (§9).

**Settings page (`/settings`).** Platform-wide switches and limits that are not owner-specific live on their own page, reached from the superadmin sidebar (last item). The Owners page (`/owners`) holds only the owner list and the default shop limit. Settings currently holds:
- **Order emails** — on/off switch for all diner and restaurant transactional email (order confirmations, invoices, order-waiting alerts, vouchers, warnings). Turning it off requires confirmation. Shows a "not configured" note when the environment has no email transport configured (`emailTransportConfigured` is false).
- **Order ahead limit** — the furthest number of days ahead a diner can place a collection or delivery order (1 to 6, default 4). Payment cards are only held, not charged, until the order is due, which bounds the limit at 6 days (card holds last about 7 days). Changing it does not affect orders already booked.
- **Support email** (2026-11-29) — the contact address shown to restaurant owners and staff for support. Superadmin-only write via `PATCH platform/config` (`supportEmail`, must be a valid email or empty to clear; stored trimmed). Read back via `GET platform/config` (superadmin) and `GET platform/support-email` (any signed-in restaurant user, owner or staff; storefront customers never hold an account so are excluded by construction), which returns `{ supportEmail }` (empty string when unset). Stored on the existing `global` system-config singleton document, no new container. Every change is audited (`config.supportEmail.update`).

Settings read and write the same `GET` / `PATCH platform/config` endpoints as before; only their page moved. Settings are read-only for superadmin users without write permission.

**Settings and Roles & Permissions share the Legal page's content width** (decided 2026-11-30, superadmin walkthrough). On wide screens the Settings card and the Roles & Permissions table (with its Save button) are capped at the same max width as the Legal page's content column (720px), left-aligned under the page heading instead of stretching across the window. Phone widths are unchanged. List pages (Shops, Owners, Plans, etc.) are unaffected and stay full width.

**Who counts as platform staff is decided by where the identity comes from.**
The API trusts two token issuers and they mean different things: the **customer
tenant** (Entra External ID) signs in restaurant owners and grants normal
product access; a separate **workforce tenant** signs in the platform's own
operators and is the only route to the superadmin console. Every token is
checked for signature, issuer, audience and expiry; the workforce issuer is
optional per environment (an environment without it simply accepts customer
tokens). The API accepts only v2.0 access tokens, deliberately — accepting
the v1.0 form too would mean trusting every tenant's `sts.windows.net` URL. A
customer-tenant token can never buy platform access by claiming a platform
role, and there is no database flag that makes anyone a platform operator (the
old `systemRole: 'superadmin'` route for customer tokens was removed
2026-11-10). **Granting and revoking is an Entra app-role assignment** — never a
row in our database — so it is auditable and takes effect on the operator's next
token refresh. Each environment (dev, prod) has its own pair of app
registrations, so a dev operator's token is not valid against prod.

| Role | Level | Reaches |
|---|---|---|
| `Platform.Owner`, `Platform.Support` | write | every platform endpoint |
| `Platform.ReadOnly` | read | only handlers that opt in to read access |
| none, other, or a customer-tenant token | — | nothing |

**Write is the default.** Anything that may change something refuses ReadOnly
until someone deliberately opts it in; a handler opts in only if it changes
nothing, whoever the caller is — a covered read must never lazily create,
back-fill or sync a record. Read-level: the platform lists (shops, plans, plan
pricing, usage, rejection watch, system config, role permissions, platform legal
identity, "me") and shop-scoped reads of a single shop (shop, products,
categories, orders, queue, order documents, order limit, subscription, audit
entries, sales report, staff list, shop legal, promotions, combos). Any caller
reading a shop's subscription gets the derived default plan without it being
stored. **Deliberately not read-level:** the go-live status check (it syncs
Stripe and patches the shop) and the owner data export (it exports customer
personal data and writes an audit entry). The API returns the operator's level
so a console can hide write controls; the API enforces it regardless.

### Who may call what

Every HTTP operation checks authorisation itself — the host gates nothing. Each
operation has an authorizer or a stated reason for having none.

- **Public on purpose:** the public shop list and shop-by-slug, the legal pages
  (shop, platform, DPA), the diner catalogue (refuses deleted or offline shops),
  reference lists by country, price quote, diner checkout, staff login
  (credentials), and the two Stripe webhooks (signature-verified before any
  work). The three diner order-page routes are authorised by the order's secret
  access token.
- **Closed, because the data is not public:** a payment-intent lookup requires
  `view_orders` on the order's shop (a PaymentIntent id is not a secret and the
  response carries the diner's name; the route is kept only so the published
  contract does not change); a shop's product list requires `manage_menu`; a
  single product and a shop's categories require membership of that shop (owner
  or its own active staff) or a platform operator — plain staff keep access
  because the order screens need dish names.
- **Kitchen writes are gated by `view_orders`:** accept, reject, ready,
  dispatch, complete and busy mode. There is deliberately no `manage_orders`
  permission: the plain staff role's default is exactly `view_orders`, running
  the kitchen is the job of the role that sees the orders, and a separate write
  permission would either lock plain staff out or be granted to every role that
  already has `view_orders`. Money movement is separate (`refund_orders`).
  Revisit only if a role should see orders but not act on them.

### Audit log

**Append-only, permanent, no edit or delete path in any app.** Present in admin
(the restaurant's own history) and superadmin (everything). Records who, what,
which restaurant, when. **Entries hold identifiers and actions, never personal
content** — "user a7f3 refunded order 1042", not names or addresses. The one
exception a reader sees is a deleted staff login: Activity shows
"<name> (deleted)" ("<name> (gelöscht)" in the German console) instead of the
raw id, because losing the name made entries unreadable in practice ("Deleted
staff account" told nobody who acted). The name itself is not in the entry — it
lives on the soft-deleted `staff_accounts` document in a dedicated `deletedName`
field, captured once at delete time (displayName, else username), and the
admin/superadmin read path resolves it per request; the API returns a
`deleted` flag beside the name so each console adds its own suffix. Deleting the
row (shop wind-down, "Retention and erasure") erases it along with the rest of
the account; nothing else ever reads or returns it (not the staff list, not any
API besides audit).

**An individual erasure request for a deleted staff login's kept name** (the
person asks the restaurant, or the restaurant asks the platform, to stop showing
their name even in the internal log): there is no self-service control for this
— it is a manual step. An operator clears that one account's `deletedName` field
to `null` (a single-document Cosmos patch; the audit entries and every other
account field are untouched), after which Activity falls back to "Deleted staff
account" for that login's history, exactly as it does for a login deleted before
this feature existed. Record who asked and when outside the system (ticket or
email thread) since the audit log cannot describe changes to itself.

⚠️ **Open item for Manish:** the privacy notice and the Article 30 record of
processing ("Processor duties and hosting duties, designed in") need a line
covering this — the activity log now retains a staff member's name for as long as
the entries about them are retained (the log is permanent, above), not just for
the account's active lifetime. Neither document currently says that.

The existing entry's TTL (self-deleting) and `actorEmail`/`actorName` fields
are removed.

The admin Activity page can filter the log by **area** and by **who** (actor),
server-side. The superadmin per-shop Activity Log (now the **Activity section of the Shops side panel**, t_73393cd5;
`/shops/:id/activity` redirects to it) filters by **area** the same
way (`GET /shops/{shopId}/audit?area=...`); it has no actor filter yet. Filters
combine, `total` and pagination reflect the filtered set, and with no filter the result is identical to before. The area is derived from
the action rather than stored on the entry, so it cannot drift from the entries
it labels: `menu`, `orders`, `shop`, `discounts`, `staff`, `subscription`. Every
action the backend writes is mapped to exactly one of them in
`src/domain/audit/auditAreas.ts` (the source of truth; a test fails when a new
action is left unmapped). The actor filter accepts `actorType:actorId` for one
specific person, or a bare `actorType` for Platform/System. The "Who" dropdown is
served from a cheap `DISTINCT` projection over `actorType`/`actorId`, not by
reading every log entry, to keep Cosmos RU cost down.

The container is `audit_logs_v2`, partitioned by `/shopId` (platform-level
entries use shopId `'platform'`), so every per-shop Activity query (count, page,
DISTINCT actor) hits a single partition instead of scanning the whole platform.
It replaced the old `auditLogs` container (partitioned by `/id`, which could not
be changed in place). The old container's dev data was discarded as test data; no
migration ran because no production existed yet.

Manual step remaining: the old `auditLogs` container is **not** deleted by any
deployment (Bicep incremental mode never deletes a resource dropped from the
template) — it is simply orphaned in the dev Cosmos account. If the owner wants to
reclaim the (negligible, serverless) storage, delete it by hand, e.g.:
`az cosmosdb sql container delete --account-name <cosmos-account> --database-name <db> --name auditLogs --resource-group <rg> --yes`.
This is optional and has zero functional effect either way; nothing in the app or
infra references the old container anymore.

Order accept and decline are audited (`order.accept`, `order.decline`, area
`orders`): the actor is the staff, owner or superadmin person for a manual action
and System for every automatic path, and the entry holds only the order ref, no
guest data.

**Fixed 2026-12-02 (Claude).** The superadmin per-shop Activity Log showed several
actions as raw backend keys because the frontend label table had no entry for
them; it now has plain-English labels for `shop.legal_takedown`,
`shop.platform_terms_accept`, `shop.privacy_notice_accept`,
`subscription.override_removed` and `promotion.code_delete`. A system-actor entry
(e.g. the nightly legal-takedown job) shows "System" in the main line and is now
expandable, revealing the raw actor id (e.g. `legalTakedown`) in the detail panel
so the specific job is still identifiable. Any audit action with no frontend label
renders as "performed `<action>`" rather than a raw key, so a newly added backend
action never looks broken before its label is written. Frontend-only: no backend or
API change. Maintenance reminder: rs-superadmin's `shop-activity-labels.test.ts`
keeps a hand-maintained `ALL_BACKEND_AUDIT_ACTIONS` list that must be kept in sync
with `src/domain/audit/auditAreas.ts` in this repo; the test there fails if any
action in that list has no label.

---

## 12. Languages

### Interface

Translated by Manish. **Only German and English are supported today.**
`MenuLanguage` / `SUPPORTED_MENU_LANGUAGES` in rs-backend
(`src/domain/reference/ReferenceLists.ts`) are a hard-coded `'de' | 'en'` union,
not a configurable list. rs-admin's own interface copy is genuinely a
translation file (`rs-admin/public/locales/{en,de}/common.json`, loaded
via i18next, with a test asserting both locales have identical keys); for
rs-admin itself, "new language = new file" is already true, and its remaining
feature-level choices are now list-based too (see the list below). rs-storefront's own
copy is now list-based the same way: one list (`SUPPORTED_PAGE_LANGUAGES` /
`FALLBACK_PAGE_LANGUAGE` in `rs-storefront/src/utils/languages.ts`) and one
shared `translationLookup` used by `siteCopy.ts`, `orderCopy.ts`,
`reportCopy.ts`, `legalCopy.ts` and `menuLabels.ts`, each of which builds a
`Record<PageLanguage, X>` table, so a new language there is a new table entry
plus widening one list. Everywhere else — rs-backend's legal texts (privacy
notice, Impressum), order emails, invoice PDFs and the platform-owned reference
lists — the language is still chosen with hard-coded `de`/`en` branches or TS
objects keyed by the `MenuLanguage` union, so adding a language is a code
change there, not a drop-in file. **German admin copy always addresses the owner formally ("Sie"/"Ihr"),
never "du"/"dein".**

What a third language would touch today (read from the code, not yet built):

- **rs-admin UI texts** — already file-based (`public/locales/<lang>/common.json`);
  add a new locale file and widen the language list.
- **rs-admin's other direct choices** (permission labels, delivery VAT line,
  food-info label/tax-rate selection, table-card PDF copy, locale
  default-country/VAT-suffix lookup) are now list-based too: one list
  (`SUPPORTED_ACCOUNT_LANGUAGES` / `FALLBACK_ACCOUNT_LANGUAGE` /
  `resolveAccountLanguage()` in `rs-admin/src/features/i18n/accountLanguage.ts`)
  that every one of those call sites routes through, plus a shared
  `formatVatLine()` in `rs-admin/src/utils/locale.ts` for the two VAT-line sites
  instead of each re-deriving `de-DE`/`en-GB` and "% MwSt."/"% VAT" separately.
  A third language there is now: widen the one list, add the new
  VAT-suffix/locale-tag entries in `locale.ts`, and fill in any
  `Record<AccountLanguage, ...>` table (e.g. `CARD_COPY`, `PERMISSION_LABELS`)
  that the compiler will now flag as missing a key.
- **rs-storefront UI texts** — list-based: a new `const <lang>` object in each
  of `siteCopy.ts`, `legalCopy.ts`, `reportCopy.ts`, `orderCopy.ts` and
  `menuLabels.ts`, a new entry in each file's `TRANSLATIONS` table, and widening
  `SUPPORTED_PAGE_LANGUAGES` in `utils/languages.ts` (one list). The
  backend-mirrored `MenuLanguage` / `LegalLanguage` unions are the separate
  rs-backend axis below.
- **rs-superadmin UI texts** — i18n exists today via react-i18next, under the
  `'legal'` namespace (`useTranslation('legal')`), but it is wired into only six
  files: `src/components/layout/Layout.tsx` (the EN/DE toggle itself),
  `src/pages/ShopsPage.tsx`, `src/features/shops/ShopPanel.tsx`,
  `src/features/shops/ShopLegalSection.tsx`,
  `src/features/shops/LegalBadgePill.tsx` and
  `src/pages/PlatformTermsSection.tsx`. The toggle is visible on every page, but
  the sidebar and every other page (Dashboard, Plans, Reference lists, Content
  reports, Role permissions, Platform legal page, Rejection watch, Cover images,
  Owners, Name-change requests, Settings, Login, …) stay English when DE is
  selected — a known gap. A third language there today means widening the locale
  resource file(s) behind those six files; translating the remaining pages is
  separate work, not covered by that change.
- **Order emails** (rs-backend `emailTemplates.ts`) — already file-based
  (`src/application/order/notifications/translations/{de,en}.ts`, indexed by
  `MenuLanguage` in `translations/index.ts`); add a new `translations/<lang>.ts`
  file and widen `SUPPORTED_MENU_LANGUAGES`. The `intlLocale` member there
  replaces the old `formatters()` locale map.
- **Invoices/PDFs** (rs-backend `invoicePdf.ts`) — code change: a new branch
  alongside each `inv.language === 'de'` check.
- **Platform legal texts, restaurant-facing** — the privacy notice is now file-based too
  (`src/domain/legal/translations/{de,en}.ts`, typed by one `PrivacyNoticeTexts` interface,
  same pattern as order emails and invoices); `impressum.ts`'s `LABELS` was already a keyed
  object. A new language still needs a new translations file/`LABELS` entry, plus widening
  `SUPPORTED_MENU_LANGUAGES`.
- **Platform documents (DPA, platform terms, sub-processors)** — already keyed by
  `LegalLanguage`/`MenuLanguage` (`PlatformDocument.sections`/`.title`,
  `PlatformTerms.draft`/`.text`, `SubProcessor.purpose`/`.location` are all
  `Record<LegalLanguage, ...>`); a new language is a new key in each record plus widening the
  two lists, not a structural change (confirmed 2026-12-01, t_669879ab — no code change was
  needed here).
- **Platform-owned reference lists** (allergens, additives, tax classes, §13) —
  code change: a new key per `LocalizedLabel` entry, plus superadmin tooling to
  manage it (does not exist yet).
- **Menu translation** (dish/size/extra/option/category/combo `*Translations`
  maps) — no code change needed for storage (`TranslationMap` is already
  `Partial<Record<MenuLanguage,string>>`), but `MenuLanguage` /
  `SUPPORTED_MENU_LANGUAGES` must still be widened for it to accept a new key,
  and the admin product editor's language tabs are driven off the same list.

### Translation file convention (decided 2026-12-01)

- **One list of languages.** `SUPPORTED_MENU_LANGUAGES` / `MenuLanguage` in
  rs-backend `src/domain/reference/ReferenceLists.ts` is the single definition
  of which languages the platform offers. Every language-aware type and every
  per-write validation derives from it; `validateLabelledList` in
  `validateReferenceListsUpdate.ts` loops over it instead of naming `de`/`en`.
- **One fallback.** `FALLBACK_MENU_LANGUAGE` (`'en'`, same file) is the single
  definition of the fallback language. Code resolving an unsupported or missing
  language reads it rather than writing a literal `'en'`.
- **The rule, for every app** (rs-backend, rs-admin, rs-storefront,
  rs-superadmin): a new feature's user-facing text goes into that app's
  translation file(s) for every supported language, never a literal string or an
  inline `lang === 'de'` branch. Every new feature puts its texts in translation
  files, in every app.
- **What "translation file" means today.** rs-admin: `public/locales/<lang>/common.json`
  (i18next, already file-based). rs-backend's order emails are now
  genuinely file-based too (`src/application/order/notifications/translations/{de,en}.ts`,
  typed by one `EmailTexts` interface so a missing member does not compile; the order-limit and payment-grace warning emails follow the same pattern in
  `src/application/usage/translations/{de,en}.ts` and
  `src/application/subscription/timers/translations/{de,en}.ts`).
  Invoice/PDF wording (`src/domain/invoice/translations/{de,en}.ts`) and the privacy notice
  (`src/domain/legal/translations/{de,en}.ts`) are now file-based too, following the same
  per-language-file-plus-interface pattern. The DPA, platform terms and the platform-owned
  reference list labels (allergens, additives, tax classes) were already keyed objects
  (`Record<LegalLanguage/MenuLanguage, ...>`, `LocalizedLabel`) and needed no change for this.
  rs-storefront's own copy is now migrated
  (`utils/languages.ts` + `translationLookup`, see Interface above);
  rs-superadmin's platform-terms editor (`PlatformTermsSection`) and its Food &
  Tax Lists editor (`ReferenceListsPage`: Allergens / Additives / Tax classes)
  now follow the same one-box-plus-picker pattern (confirmed 2026-12-01,
  t_f75e48d2): a local `SUPPORTED_LANGUAGES` / `LANGUAGE_LABELS` list
  (`rs-superadmin/src/utils/languages.ts`, mirroring rs-storefront's) drives a
  `<select>` language picker in both places, replacing the two permanently
  side-by-side German/English boxes. Each picker option is marked
  (" • missing text") when that language lacks text somewhere in the relevant
  data. German remains the only language that must be non-empty to publish
  platform terms and English stays optional; that is still a rule specific to
  `de`, not generalized to "whichever language is first in the list". This is a
  **pure layout/editing-UI change**: the saved data shape is unchanged
  (platform terms `{ de, en }`, reference-list `labels: { de, en }`), and no
  legal wording or version constant was touched.
- **Completeness is checked.** Platform-owned reference list labels
  (`LocalizedLabel`) are validated on every write to carry non-empty text for
  every member of `SUPPORTED_MENU_LANGUAGES`, so a write missing a supported
  language is rejected, not saved with a gap. Because
  `LocalizedLabel = Record<MenuLanguage, string>`, a literal label table (e.g.
  `DIETARY_TAGS` / `SPICE_LEVELS` in `dietary.ts`) missing a supported language
  key is a compile error.

### Menu content

**Typed by the restaurant, per language.** No machine translation, offered by
nobody. **Each restaurant chooses which languages it offers.** When a restaurant enables a second
language it is expected to translate its dishes; anything left untranslated
**shows its original text**.
Nothing is ever hidden from a customer because of missing data entry.

**What carries translations, and in what shape.** Every restaurant-typed menu
text can be translated, and the translations are stored as a map of language
code → string: `nameTranslations` and `descriptionTranslations` on a dish,
`offerLabelTranslations` on a dish window's offer label, `nameTranslations` on a
size, extra, option or category, and both on a combo. Each translation is
capped: 120 characters for a dish, size, extra, option or category name, 2,000
for a dish or combo description, 60 for a combo's choice-step name, 50 for an
offer label. The map is read only where the shop's menu offers that language; a
field the shop has not translated returns the original text, as above.

Platform-owned lists (allergens, additives, tax classes) are translated
centrally; the storefront resolves their displayed names and headings by the
diner's **page** language (not the shop's menu language) — so an English diner
at a German-only shop sees English allergen/additive names around the German
dish names, matching the rest of the English page. A list entry missing a
translation for that language falls back to its other language, never blank
(allergen information must never disappear). (fixed 2026-11-30 — previously
these followed the shop's menu language like dish text, which broke for a
single-language menu; see rs-backend buildCatalog.ts and rs-storefront
menuLabels.ts/ProductModal.tsx/ComboModal.tsx)

### Page language is separate from menu language (built 2026-10-10)

The storefront's own text (buttons, checkout, order page, legal headings,
prices) is the **page language**; dish names and descriptions are the **menu
language**. They are chosen with one picker but resolved separately:

- **The picker always offers DE and EN**, plus any further menu language the
  shop has. A German-only shop like Ma Pasta shows DE and EN.
- **Page language** = the diner's choice if it's `de` or `en`, otherwise `en`.
  First visit: the browser language if `de`/`en`, otherwise `en`.
- **Allergen and additive names follow the page language**, not the menu
  language (fixed 2026-11-30), independent of which languages the shop's menu
  offers.
- **Menu language** = the diner's choice if the shop's menu has it, otherwise
  the shop's original language. So an English diner at a German-only shop sees
  an English page around German dish names. No "menu only in German" hint.
- **The order carries the page language** (`de`/`en`), so confirmation emails
  and the order page match what the diner used. Dish names stored on the order
  still come from the menu language.
- **Invoices and corrections are issued in the diner's page language**
  (Manish, 2026-11-20 — reverses the earlier "shop's original language" rule
  of 2026-10-10). The diner reads the invoice, and consumer platforms issue
  receipts in the customer's language. An order with no page language
  (older orders) falls back to the shop's original language. A correction
  always keeps the ORIGINAL invoice's language, even if the diner's page
  language changed since — it is the same document family (§10). German
  legal terms stay printed on English invoices too, for a German tax audit
  (§10).
- Restaurant-written legal texts (terms, withdrawal, Impressum lines) stay as
  written; only our headings and labels switch.

Why, and the options held back: [[storefront-page-language]].

### Owner's primary menu language and where translations are typed (built 2026-10-10)

- **The owner picks the primary menu language when the shop is created.** It is
  pre-filled from the owner's browser language, since most owners in Germany
  are German; an English-speaking owner can switch it. Today it is silently
  derived from the country instead.
- **One primary language, locked forever.** Every dish's main text is stored
  in it, so changing it would mean retyping the menu.
- **Extra languages are switched on in Settings** (already built). Switching
  one off hides its translations; it never deletes them (already built).
- **Translations are typed inside the product editor** (option A): a section
  that appears only once a second language is on. Not on a separate page.
- **The amber "texts are missing a translation" banner and the separate
  Translations page are removed.** Translations are optional (untranslated
  text shows the original), so a warning count only nags; and the page is
  replaced by the editor sections.

---

## 13. Platform-owned reference lists

Managed in superadmin, **per country**, translated centrally, referenced by id:

- **Allergens** — Germany: the EU's 14 groups.
- **Additives** — Germany: the numbered declarations (colouring, preservative,
  antioxidant, flavour enhancer, sulphured, blackened, waxed, phosphate,
  sweetener, phenylalanine source, caffeine, quinine, taurine).
- **Tax classes** and each country's class × fulfilment mode → rate table, every
  row carrying an effective-from date (§2). Germany has three classes — *Food*
  7%, *Beverage* 19% and *Delivery* 19% (the delivery fee's own class). Food and
  Beverage are identical across all three fulfilment modes; no beverage gets the
  reduced rate.

A legal change is one edit by Manish, never a thousand restaurants updating
their menus.

### English is the base language and the fallback (decided 2026-11-30)

The platform operators are Australia-based, so **English is the platform's base
language and its fallback**. Each country or operating region adds its own local
language on top (today: German for Germany); admins of a region may work in that
region's language. Further languages are future work and not part of this rule.

- **Platform-owned list labels always resolve** — allergens, additives, dietary
  tags and spice levels: requested language → English → whatever non-empty text
  exists → never empty. One helper (`pickPlatformLabel` in rs-backend
  `buildCatalog.ts`) does this for all four, so the guarantee does not depend on
  the data happening to be complete.
- **Germany still requires both English and German** text for every allergen,
  additive and tax-class entry (unchanged validation on every write), so
  allergen information is never missing for the one country with data today.
- **Column order is a superadmin UI concern.** Showing English first, then the
  local language, in the Food & Tax Lists editor needs no backend work: labels
  are stored as an unordered `{ de, en }` object.
- **Not affected:** a shop's own menu text (dish and category names) keeps its
  own rule — it falls back to the dish's original language (§12). Invoices and
  legal wording keep their existing language rules; invoice text is built from
  fixed bilingual strings keyed on the invoice's language, not from these
  reference-list labels.

### Country is a drop-down of supported countries (decided 2026-11-30)

The Country field on the superadmin Food & Tax Lists editor (`rs-superadmin`
`ReferenceListsPage.tsx`) was previously free text accepting any two letters
(default `DE`), which let an operator type something that reads like a language
code rather than a country (e.g. "EN") and save reference data under it by
mistake. It is now a labelled drop-down ("Country") showing country name + code,
e.g. "Germany (DE)", sourced from the same list of countries a restaurant can be
opened in that `rs-admin` uses when creating a restaurant (`rs-admin`'s
`OPENED_COUNTRIES`, today just Germany). `rs-superadmin` mirrors that list
locally as `SUPPORTED_COUNTRIES` (code + label only) since the two repos share
no package — the same pattern already used for `ORIGINAL_LANGUAGE_COUNTRIES`
across `rs-backend` and `rs-admin`. Default remains Germany; with a single entry
the control still renders as a drop-down, not a plain label. Switching country
with unsaved edits still prompts the existing unsaved-changes dialog.

**Audit finding (2026-11-30, dev Cosmos `system_config`, read-only):** the only
stored reference-list document is `reference_lists:DE` (`countryCode` `DE`). No
document exists under a country code outside DE, so no data was saved under a
non-country code such as "EN" before this fix. Nothing was deleted or modified.

---

## 14. Global readiness

Germany first; built to go elsewhere without rewriting history.

- **Currency and time zone are per restaurant**, woven through every record
  from day one. Already in the code.
- **Tax is a per-country table** (§13), Germany filled in.
- **Address formats are lookup data**, extended when a country needs it.
- **Delivery zones are postcode lists** until a country without postcodes
  turns up.
- **One neutral global domain**, used everywhere; country domains only if a
  market demands them. Not yet bought — see §16.
- Storefront language follows the restaurant (§12).
- **Opening a country deliberately includes a privacy check:** does that
  country's law require a local representative or registration? The EU
  representative (§15) covers the EU plus Norway, Iceland and Liechtenstein;
  the UK, Switzerland, Turkey and China have their own versions. The trigger is
  *choosing* to open the country — its tax classes, translation, currency or
  marketing — not a restaurant from there signing up on its own.

---

## 15. Legal, privacy and data

### The restaurant is the seller; the platform is the software

Everything a customer reads on the way to paying says who they are buying from:
the restaurant's identity dominates the storefront; a plain-language seller
statement at checkout ("This order is a contract between you and Ma Pasta.
[Platform] provides the ordering software."); the restaurant's terms are the
ones accepted at checkout; the confirmation and receipt carry the restaurant's
Impressum. The platform's entire presence on a storefront is one discreet
"ordering by [Platform]" footer line linking to the sales site.

### Legal pages every storefront needs

Required before the LIVE toggle (§16) can switch on:

- **Impressum** — structured fields the owner fills (company name, address,
  managing director, register number, VAT id); the platform generates the page
  in the legally fixed format.
- **Terms** and **withdrawal policy** — free text with guidance notes saying
  what belongs in each. The platform never supplies legal text: a defective
  template is defective across every restaurant at once.
- **Privacy notice** — generated, naming the restaurant as controller and the
  platform as processor, with the sub-processor list (Microsoft — Azure, Entra,
  Communication Services), and Stripe named separately as an **independent
  controller** for card payments, linking to Stripe's own privacy policy.
- **Accepted data processing agreement** — the current version, accepted by the
  owner (see below).

The public legal-pack endpoint (`GET /api/shops/slug/{slug}/legal`) returns
**200 for any shop that exists, even one with no legal data yet** — impressum,
terms, withdrawal and privacy notice are then `null`. 404 is reserved for an
unknown shop slug. A retired slug (§16's rename flow) resolves the legal pack
the same way it resolves the shop page: to the shop's current record, returning
its current slug.

- **Frontend:** a failed or empty legal-pack fetch never renders "restaurant
  not found" — that page is reserved for an unresolvable shop slug. A missing
  individual document shows "This restaurant has not published this page yet."
  The storefront footer's "Ordering by <platform>" line uses the platform-wide
  legal identity endpoint (`GET /api/legal/platform`), not the per-shop legal
  pack, so legal data is only fetched where it's actually needed (the legal
  pages and checkout).

**As built in slice 3 (2026-10-02; full defaults in
`plans/handoff-slice-3-legal.md`):**

- The **Impressum phone is the restaurant's public contact phone** — one field,
  also used for §16's "contact phone" minimum and the checkout allergy line.
- **Impressum form in the admin (UI only, no backend change):** required
  fields are marked per legal form, mirroring `missingImpressumFields` rules —
  always business name, address, country, phone and email; plus
  managing director(s)/owner(s) for GbR/OHG/KG/GmbH/UG; plus register court and
  number for e.K./OHG/KG/GmbH/UG. The marker is a visible `*` plus
  `aria-required`, never colour alone, and updates live as the legal form
  changes. VAT ID and supervisory authority stay optional. A permanent note says
  *one of* tax number or VAT ID is required for invoices. When nothing has been
  saved yet, the address is prefilled from the shop address with a "prefilled —
  please review and save" notice, and those prefilled fields are not listed as
  "still missing" in the UI; server completeness is unchanged and still based
  only on what is actually saved.
- **Sales site URL field (superadmin, UI only):** the field accepts an address
  typed without a scheme (`www.example.com` or `example.com`) and completes it
  with `https://` on blur and on Save, so the user never types the scheme;
  `HTTPS://` (any case) is recognised and not prefixed twice. Surrounding
  spaces are trimmed; empty stays empty (optional field). `http://...` is
  refused client-side with "The address must start with https://"; anything
  else that still isn't a valid https address shows "Enter a web address like
  www.example.com" under the box instead of the server's raw field-name error.
  Loading a saved value never marks the form dirty.
- **DPA:** owner-only, per restaurant, ticked when creating it (existing ones
  accept on the Legal page); every acceptance kept. A new version never takes a
  live restaurant offline — it must be accepted before the next switch-on once
  the 30-day grace from the new version's own date has passed (see "30 days'
  notice before a new legal version blocks switch-on" below).
  Checkout needs *some* accepted version.
- **Privacy notice agreement:** the generated notice is the restaurant's own
  document, so the owner must read and agree to it before it is used. Owner-only
  (`POST /api/shops/{shopId}/privacy-notice-acceptance`, body `{ version }`, which must
  equal the current `PRIVACY_TEMPLATE_VERSION` or it is refused with "The privacy
  notice wording has changed — reload and agree to the current version"). Stored on
  the shop as `privacyNoticeAcceptance` (`version`, `acceptedAt`, `acceptedByUserId`,
  `shopNameAtAcceptance`) plus every acceptance in `privacyNoticeAcceptanceHistory`,
  audited as `shop.privacy_notice_accept`; the Legal settings DTO carries
  `privacyNotice { currentVersion, currentIsDraft, accepted }`. Before agreeing,
  the owner (or any staff with `manage_shop`, or platform read) can read the full
  generated text in both languages from
  `GET /api/shops/{shopId}/legal/privacy-notice-preview`, which returns
  `available: false` with empty sections until the Impressum and platform identity
  are complete. The admin shows a warning box above the notice, exact wording:
  heading "Please check this before you use it."; body "We generated this privacy
  notice from your details and from how our software handles data. It is not legal
  advice. You are responsible for it: read it and add anything about your business
  that is missing."; checkbox "I have read it and agree to use it for my shop.";
  button "Agree and use" (disabled until the checkbox is ticked). After agreeing,
  the box is replaced by one line: "Agreed on <date> by <name>".
  **Storefront gate (`canPublishPrivacyNotice`):** a shop that is not live
  (`isPaused !== false`) publishes no privacy notice (`privacyNotice: null`) until the
  current version is agreed — unless that shop is still inside its own 30-day
  grace period (see "30 days' notice…" below), in which case it keeps publishing
  too; a shop that is already live keeps publishing
  regardless, and is asked to agree at its next switch-on — a new wording version
  never takes a live restaurant offline. Re-agreement is triggered only by
  `PRIVACY_TEMPLATE_VERSION` changing (a template or `SUB_PROCESSORS` change), never
  by the restaurant editing its own Impressum or privacy addition. The checkout
  gate is unchanged.
- **Platform terms and conditions for restaurants (t_620a290d, as built):** a
  platform↔restaurant agreement, separate from the restaurant's *own* terms to
  diners (`legal.terms` on the shop, untouched). **The platform ships no text** — a
  superadmin writes it from an empty box (German required, English optional).
  *Draft vs. publish:* `PUT /api/platform/terms/draft` (body `{ de, en? }`, trimmed,
  max 20,000 characters per language, no minimum — a partial draft always saves)
  only changes the draft; `POST /api/platform/terms/publish` snapshots the draft into
  a new immutable version (`crypto.randomUUID()`, `publishedAt`, `publishedBy`) and
  makes it current. Publishing needs the German text to be at least 50 characters
  (trimmed); English may stay empty. Both are superadmin-only and audited
  (`platform_terms.draft_save`, `platform_terms.publish`); `GET /api/platform/terms`
  returns draft, current and full history to the superadmin.
  Publishing (and the content-report decision flow) both cache the acting
  platform operator's display identity (name ?? email ?? id) in the same
  `system_config` operator cache keyed by Entra oid, so `GET /api/platform/terms`
  can resolve `publishedByLabel` for the current version and every entry in
  `history` at read time — never persisted on the version itself. A
  publish/decision whose cache write fails still succeeds; the label just falls
  back to "Platform operator" until any future publish or decision by that same
  operator populates the cache. Saving a draft does not cache the operator:
  nothing resolves a label for `updatedBy` today.
  **Until something is first published, nothing changes for any restaurant**
  (`current` is `null`; the go-live criterion counts as met). *Storage:* one more
  singleton document, id `platform_terms`, in the **existing** `system_config`
  container beside `global` and `platform_legal_identity` — **no new Cosmos container
  was created**. *Reading:* `GET /api/legal/platform-terms` is anonymous and returns
  the current version (a 200 with `null` when nothing is published) or one specific
  version via `?version=` (404 if unknown); it never exposes the draft.
  *Acceptance:* owner-only, same shape as the DPA —
  `POST /api/shops/{shopId}/platform-terms-acceptance`, body `{ version }`, which must
  equal the current published version or it is refused with "The platform terms and
  conditions have changed — reload and accept the current version" (including when
  nothing is published). Stored on the shop as `platformTermsAcceptance` plus every
  acceptance in `platformTermsAcceptanceHistory`, audited as
  `shop.platform_terms_accept`. The owner can also tick it when creating the shop
  (`acceptPlatformTermsVersion` on create; a stale or unpublished version is refused
  with `SHOP_PLATFORM_TERMS_VERSION_CHANGED`). **A new version never takes a live
  restaurant offline:** the new `platform_terms_accepted` go-live criterion (error
  code `GO_LIVE_PLATFORM_TERMS_REQUIRED`) gates only the paused-to-live switch, so an
  already-live shop that resends `isPaused: false` is never re-blocked, and it is
  asked to accept at its next switch-on — once the 30-day grace from the new
  version's `publishedAt` has passed, not before (see "30 days' notice…" below). The checkout gate (`isLegalPackComplete`)
  is unchanged. *Where it shows:* the go-live checklist (§16) and the admin Legal
  page — the Legal settings DTO carries `platformTerms { currentVersion, accepted }`
  and `completeness.platformTermsAccepted`.
- **Checkout has no "I accept" tickbox** — a "By ordering you accept the Terms…"
  line with links, plus the seller statement and an allergy line. (Lawyer list.)
- **Legal page language:** German for DE/AT/CH restaurants; English when the
  diner's menu language is English.
- **EU representative** appears on the platform's own page, not in each
  restaurant's diner privacy notice (the platform is only processor there).
  The superadmin fills in the platform identity; until then no privacy notice
  can be generated, so no restaurant can go live.
- Platform-written wording (DPA, privacy template, guidance): Manish removed the
  draft marking on 2026-11-30, ahead of lawyer sign-off; he will confirm the wording with his lawyer afterwards.
- Owner-only **export** (JSON + German-Excel CSVs, no order notes) and
  **erasure** (anonymise, keep amounts; refused while an order is open).

**As built in t_f66b62b5 (admin Legal page redesign):**

- The admin Legal page shows **no top-of-page summary card**. Instead, every
  side-menu entry that needs an owner action carries a small round red "!"
  badge right after its title, with an accessible name ("Needs action" /
  "Handlung erforderlich"), so it does not rely on colour alone. Rules:
  - **DPA**: never accepted, or a newer version needs accepting.
  - **Platform terms**: something is published and it is not accepted at the
    current version. Nothing published → no badge.
  - **Impressum / Terms / Withdrawal policy**: incomplete.
  - **Privacy notice**: impressum or platform identity incomplete (so the
    notice cannot be generated), or not agreed to at the current version.
  - No badge on complete/accepted entries, **Invoice details** (optional) or
    **Your data**.
- **Desktop menu look (t_343dfc8f).** On desktop the Legal menu is one white
  panel with a soft border and shadow, and a thin horizontal divider between its
  three groups (on phone it stays a scrolling chip row). Each row shows only the
  entry title, one line, with the selected row dark (ink background, white
  text). The status text no longer sits under the title: it surfaces in the
  section's own heading badge/body on the right, and stays on the nav row as a
  screen-reader-only description (read after the title and any "Needs action"
  badge).
- The page shows **one section at a time** via a left-hand nav (persisted in
  the URL as `?section=`), each item carrying a live status line (e.g.
  "Accepted 12 Jan 2026, version 2", "2 fields missing", "IBAN set"). Invoice
  details is optional and never shown as incomplete; required items and the
  go-live gating rule (§16) are unchanged.
- **Erasure confirmation** is typed, not a browser dialog: the owner must type
  the customer's email again in an inline panel before the anonymise button
  enables, replacing the old `window.confirm`.

**As built in t_0f96e7fb (superadmin Legal page redesign):**

- The superadmin Legal page (`/platform-legal`) now also shows **one section at
  a time** via a left-hand nav, persisted in the URL as `?section=`, mirroring
  the rs-admin pattern above (a separate component in a separate repo, not
  shared code). There are two groups: **"Your company"** (section `identity`,
  "Operator details" — the default, shown with no `?section=` or an
  unrecognised one) and **"For restaurants"** (section `terms`, "Platform
  terms"; section `data`, "Data processing agreement (DPA)").
- **Operator details** is the "Platform and operator" card and the "EU
  representative" card together, saved by one Save button. **Platform
  terms** is the existing draft / publish / published-versions UI for
  restaurants' platform terms. **Data processing agreement
  (DPA)** is the current data-processing-agreement version/draft badge plus the sub-processors table
  (desktop) / list (phone). Content is unchanged; each is now its own section.
- **Desktop menu look**: one bordered white panel with group headings and a
  divider between the two groups, the selected row styled like the main
  sidebar's own selected nav item. On phone the nav collapses to a
  horizontally scrolling row of pills with no group headings, as in the rs-admin
  equivalent. Postal/representative addresses stay free text and wrap onto
  multiple lines (never truncated).
- **Leaving a section with unsaved changes warns**, using the same dialog as
  leaving the page (identity form or terms draft dirty): switching sections is
  treated like navigating away. Publish's own confirmation step inside Platform
  terms is unchanged.
- A load failure in one section's data does not blank the other sections or
  the nav; each section's query/error state is scoped to that section.
- Out of scope / unchanged: wording and legal texts, what is saved, and all
  backend behaviour and endpoints.
- Renamed later (platform-terms rename): "Terms and conditions" -> "Platform
  terms" and "Data processing" -> "Data processing agreement (DPA)" on this
  page's nav/heading/publish dialog; added a one-line disambiguation note under
  the Platform terms heading; and scoped the operator-details intro text to the
  Operator details section only.

### 30 days' notice before a new legal version blocks switch-on (t_fa7af936, as built)

The platform terms (§17) promise at least 30 days' notice of a new version. So a
shop whose owner accepted an **earlier** version of an item (the DPA, the privacy
notice wording, the platform terms) is blocked from switching online by the new
version only from 30 days after it appeared. Dates are calendar days in
Europe/Berlin. "Appeared" means `publishedAt` for platform terms, and the
version's own date for the DPA and the privacy template
(`CURRENT_DPA.publishedAt` / `PRIVACY_TEMPLATE_VERSION`, both `'YYYY-MM-DD'`).
The day the item starts blocking is `appliesFrom`; on and after that Berlin date
it blocks.

- **Never accepted any version of the item** (a new shop, or the very first time
  that item is published): blocked at once, no grace — unchanged from before.
  There is nothing to grandfather from.
- **Two or more publishes inside one 30-day window:** the deadline is pinned to
  the **oldest** version the shop has not accepted (`legalItemGrace` in
  `legalGrace.ts` always anchors on the oldest unaccepted version, never the
  newest). A later republish therefore never pushes the deadline further out, and
  the deadline is never less than 30 days after that oldest version's own date,
  so the notice is never silently shortened. An accepted version the code does
  not recognise falls back to the oldest known version (never more generous than
  blocking at once).
- **The checklist vs the gate:** an item in grace counts as open
  (`needsAcceptance: true`, `met: false`) but is not blocking (`blocking: false`).
  `met` keeps its strict meaning ("accepted the current version" / "text
  complete or published"). The privacy-notice criterion also needs a complete
  Impressum and platform identity; with either missing the notice cannot be
  generated, so it blocks at once with no grace. Impressum, terms and withdrawal
  have no version notice: `blocking` equals `!met`.
- **A live shop is not taken offline by the switch-on gate** — unchanged. (For the
  DPA, the privacy notice and the platform terms only, a separate daily job does take
  an overdue running shop offline: see "Running shops: the legal-overdue takedown"
  below, which supersedes the old "never" for those three documents.)
- **The checkout gate (`isLegalPackComplete`) is unchanged.**
- **Storefront privacy notice:** `canPublishPrivacyNotice` treats "inside its
  grace period" like "already live": an offline shop still inside grace keeps its
  generated notice published, the same as a live shop would. A shop that never
  accepted anything is unaffected (still unpublished until agreed).

*What is exposed, and where:*

- `ShopLegalSettingsDto.dpa`, `.privacyNotice` and `.platformTerms` each carry
  `needsAcceptance`, `appliesFrom` (`'YYYY-MM-DD'` Europe/Berlin, or `null`) and
  `blocking` — for the admin Legal page and the owner-facing banner (card
  t_7b214fc9).
  *Corrected by t_4fb0a46f:* these three fields are the **takedown view**
  (`legalTakedownItems`, same source as the summary DTO), not the switch-on view; a
  running shop that never accepted a document shows `appliesFrom: '2026-12-31'`,
  `blocking: false`. `completeness` / `met` stays the strict switch-on view. The
  banner rationale below ("switching online will be blocked") should therefore be read
  as "what will happen on this date" (the shop goes offline), not "switch-on is blocked
  now", for a document still in the takedown grace; rs-admin's wording needs a
  follow-up look (frontend, out of scope here).
- **The owner banner (rs-admin):** `LegalAcceptanceBanner`
  (`rs-admin/src/components/layout/LegalAcceptanceBanner.tsx`) shows on every
  shop page, owner-only (gated on `ShopLegalSettingsDto.callerIsOwner`, so staff
  and managers never see it), and lists each of the DPA, privacy notice and
  platform terms that `needsAcceptance`. An item inside its grace says to accept
  by its `appliesFrom` date or switching the shop online will be blocked from then;
  an item that is `blocking` says switching online is blocked until it is
  accepted. Each links to the right section of the Legal page. It disappears once
  accepted (the item drops out of `needsAcceptance` via the existing cache
  invalidation) and sits stacked beside the order-limit banner. EN and DE.
  *Corrected by t_5a7d0e49:* the displayed document name is NOT this DTO's
  `name` field (always English, from `LEGAL_WARNING_DOCUMENT_NAMES`) — rs-admin
  maps `item.document` to its own translated title keys
  (`legal.dpaTitle`/`legal.privacyTitle`/`legal.platformTermsTitle`) so the
  banner reads correctly in both EN and DE. The DTO's `name` field is kept
  unchanged for other callers (e.g. superadmin, English only).
- `GetGoLiveStatusResultDto.criteria[]` (`GoLiveCriterion`) carries the same three
  fields per criterion (non-legal criteria: `blocking = needsAcceptance = !met`,
  `appliesFrom: null`). `allMet` is unchanged and still means "every criterion
  fully satisfied". **The go-live checklist and the switch-on button follow each
  criterion's `blocking` flag, not `met`:** an item can show as open while not
  disabling switch-on because it is still inside its grace window (frontend
  card t_7b214fc9, shipped — see §16, where the "button disabled while anything
  is open" rule is updated). The informational "N items open" counts (sidebar
  Checklist badge, checklist footer) deliberately stay on `met`.
- The real gate is `executeUpdateShop`'s go-live validation, which now refuses on
  the first legal criterion with `blocking` (previously the first with `!met`).
- `PlatformTermsAdminDto.nextAppliesFrom` — the Berlin date a publish made right
  now would apply from (today + 30 days), shown to the superadmin before they
  publish (card t_1f84a990). The superadmin publish dialog now surfaces it: a
  first-ever publish keeps the immediate wording, a republish states the
  accept-from date, and a missing date falls back to a date-free sentence, never
  a guessed one.

*Where the code is:* `src/domain/legal/legalGrace.ts` (`legalItemGrace`,
`dpaGrace`, `privacyNoticeGrace`, `platformTermsGrace`,
`nextPlatformTermsAppliesFrom`, `berlinDateOf`). `legalCriteria` and
`canPublishPrivacyNotice` in `legalReadiness.ts` each took an added optional
`now` parameter (default `new Date()`), so tests pin the clock.

*Out of scope, deliberately:* emails, legal wording changes, and the checkout
gate. **Flagged for the lawyer, not resolved here:** §17 also says the previous
version continues to apply until accepted, while the app still blocks switch-on
once the grace expires.

**As built in t_7cff48b4 (superadmin legal summary, 2026-12-01):**

- `ShopSummaryDto.legalSummary` (superadmin shop list, `GET /shops`) and
  `GetShopResultDto.legalSummary` (the shared shop-detail endpoint, `GET /shops/{id}`)
  expose, per shop, the state of the DPA, the privacy notice and the platform terms:
  `currentVersion`, `acceptedVersion`, `acceptedAt`, `needsAcceptance`, `appliesFrom`,
  `blocking` and `overdueSince` (`appliesFrom` once `blocking`; `null` otherwise —
  including a shop that never accepted anything, where no grace date exists).
  `privacyNotice` also carries `unavailable` (the Impressum or the platform legal
  identity is incomplete, so the notice cannot be generated yet — distinct from
  "generated but not yet agreed"). Two aggregates, `hasOpenItems` and
  `hasOverdueItems`, are true when any of the three needs acceptance / is blocking.
- It adds no acceptance or grace logic of its own (`toShopLegalSummaryDto` in
  `src/application/legal/`). *Superseded in part by t_4fb0a46f:* its
  `needsAcceptance` / `appliesFrom` / `blocking` / `overdueSince` are now derived from
  `legalTakedownItems` (the function the daily job and `toShopLegalWarningDto` use),
  not from `legalCriteria` directly, so they mean "what the takedown rule will do to
  this shop", not "would this block switch-on today" — see "As built in
  t_4fb0a46f" under "Running shops: the legal-overdue takedown".
- On the shared detail endpoint it is **superadmin-only**, like
  `offlineBySuperadminReason`: a shop's own owner and staff never receive it (they
  have `ShopLegalSettingsDto` via `GET /shops/{id}/legal`). Any platform operator
  sees it, **including Platform.ReadOnly**, the same access rule as the rest of the
  endpoint.
- The list endpoint reads the platform legal identity and platform terms **once**
  per request, not per shop.
- *Out of scope:* no enforcement, no emails, no legal wording changes — read-only
  reporting. It exists so the superadmin Shops UI (`rs-superadmin`, card t_c326ca44)
  need not fetch each shop's full legal settings separately.

**As built in t_0c79cce5 (shop list carries the takedown fields, 2026-12-02):**

- `ShopSummaryDto` (superadmin shop list, `GET /shops`) now also carries
  `offlineLegalOverdue` and `offlineLegalOverdueAt`, read straight off the shop record
  already loaded for the list (`offlineLegalOverdue === true`; no extra per-shop query) —
  the same fields `GetShopResultDto` already exposed on the by-id endpoint (§15
  "Running shops: the legal-overdue takedown"). Passed through as-is for deleted shops
  and alongside `offlineBySuperadmin`; precedence is a presentation matter.
- Why: the list omitted these fields, so the superadmin frontend inferred the reason a
  shop was offline instead of reading it, and mislabelled owner-paused shops as
  "Offline (documents overdue)".
- Frontend: `rs-superadmin`'s Shops list now reads `offlineLegalOverdue` directly (no more
  guessing) and clamps the platform-takedown reason to 2 lines (full text in a tooltip),
  fixes the search-icon visibility, hides the Created column and keeps the status pill on
  one line between the `md` and `lg` breakpoints, adds a visible "Legal" label on the
  document filter, and fixes "N shop(s) total" pluralization (tasks t_fe3a2b46 / t_8c94fd58).

**As built in t_d96270b1 (shop reads carry owner info, 2026-12-02):**

- `ShopSummaryDto` (superadmin shop list, `GET /shops`) now carries `ownerId`: the active owner
  member's `userId`, or `null` when the shop has no owner record. Read straight off the already-loaded
  `shop.members` (no extra query).
- `GetShopResultDto` (shared shop-detail endpoint, `GET /shops/{id}`) now carries `ownerName` and
  `ownerEmail` for superadmin callers only (including Platform.ReadOnly), resolved via one
  `findUserById` lookup — skipped entirely when the shop has no owner record. Both are `null` when
  the owner user document was deleted. Not returned at all to the shop's own owner or staff.
- Why: a superadmin looking at a shop with overdue documents had no way to find the person to
  contact, and the Owners panel showed only a shop count, not which shops.
- Out of scope: changing ownership (unchanged — read-only).

**Superadmin shop panel, Legal section: document rows (t_664c675f, 2026-12-02):**

Read-only, one row per document (DPA, privacy notice, platform terms), from `ShopLegalSummaryDto`:

- *Waiting* (needs acceptance, not yet blocking): "Waiting, due {date}". While the shop is online and the
  grace date is known, a second sentence follows: "The shop is taken offline on {date} if not accepted."
  That sentence is omitted when the shop is already offline for any reason (`offlineBySuperadmin` or
  `offlineLegalOverdue`) and when there is no grace date.
- *Overdue* (blocking): "Overdue since {date} - N day(s)", N being whole calendar days in the browser's
  time zone since `overdueSince`, never negative. Without a date: "Overdue". Shown regardless of the
  shop's offline state, since it states a fact about that document.
- *Accepted*: "Accepted version X on {date}" (date omitted if unknown).

Who accepted is intentionally not shown: `ShopLegalSummaryDto` carries no acceptor field.

**Superadmin Shops list, Legal column chip: responsive width (t_37151437, 2026-12-02):**

Between 640px and 1023px (the table's narrowest range) the chip shortens: "Overdue since {date}"
becomes "Overdue {date}", "Due {date}" stays as-is, both with the date rendered without a year
("1 Dec" not "1 Dec 2026"). Below 640px (card layout) and at 1024px+ (table with room) the full
wording and full date are shown. The chip's tooltip is always the full sentence. Purpose: at
768px the old always-full chip made the Shops table a few pixels wider than its card, causing
horizontal scroll; this fix removes that scroll from 640px up.

### Running shops: the legal-overdue takedown (decided by the product owner 2026-12-01)

Until now only the paused→live switch was gated by `legalCriteria`; a shop already
running was never touched by a new or overdue legal version. For **exactly three
documents — the DPA, the generated privacy notice and the platform terms**
(`dpa_accepted`, `privacy_notice`, `platform_terms_accepted`) — that changes: a
running shop whose document is past its deadline unaccepted is taken offline.
Impressum, terms and withdrawal, the legal wording and every version are untouched.
Dates are Europe/Berlin calendar days throughout (`berlinDateOf` / `addDays`, never UTC).

**The daily job** — `executeLegalTakedown` (`src/application/legal/legalTakedown/`),
timer `legalTakedown`, `0 0 3 * * *` (03:00 UTC), same shape as `shopWindDown`. It
reads the platform legal identity and platform terms once per run, then for every
shop that is not deleted and running (`isPaused === false`) asks `legalTakedownItems`
(`src/domain/legal/legalTakedown.ts`, a thin layer over `legalCriteria`) which of the
three is *blocking*. If any is, the job, per shop and inside its own try/catch (one
failure never stops the rest):

1. sets `isPaused: true` — the very field diners and the storefront already read, so
   `isShopOffline` needs no change — plus `offlineLegalOverdue: true` and
   `offlineLegalOverdueAt` (ISO) as the *why*. These are kept apart from
   `offlineBySuperadmin`/`offlineBySuperadminReason` and from `pausedMessage`;
2. writes audit `shop.legal_takedown` (`actorType: 'system'`, `actorId: 'legalTakedown'`,
   changes `isPaused` false→true and `offlineLegalOverdue` false→true);
3. declines the orders still waiting (`declineWaitingOrdersForShop`, as the superadmin
   takedown does) — **only `PLACED` orders**: an order already accepted (any state past
   `PLACED`) is untouched and carries on normally;
4. emails the owners (below).

A new checkout or a paid-but-unconfirmed checkout session is refused by the existing
`isPaused` checks (`isShopOffline` in checkout and quote, `shopRefusalForPaidCheckout`
when the Stripe confirmation arrives) — the same mechanism as a superadmin takedown or
an owner pause; there is no second one. The job is idempotent without a cursor of its own:
a shop taken offline is no longer running, so tomorrow's run skips it. A shop the
owner paused themselves is never touched and gets no flag. A deleted shop is skipped.

**The privacy notice while it is `unavailable`** (Impressum or platform legal identity
incomplete) is left out of the takedown, the emails and the shop-facing warning
altogether: the owner cannot accept their way out of it, so it can never take a
running shop down.

**Transition for shops running today (the grandfather clause).** For a running shop,
a document it has *never* accepted (`appliesFrom === null`, which for switch-on still
means "blocked at once" — that gate is unchanged) is not blocking for takedown until
`LEGAL_TAKEDOWN_RULE_STARTS_AT` (`2026-12-01`, frozen once set, like
`PRIVACY_TEMPLATE_VERSION`) **+ 30 days = 2026-12-31**. When `appliesFrom` is already a
date (the shop accepted an older version and is inside or past that version's own
notice), that date is used unchanged. `legalTakedownAppliesFrom` is the single
function for this, used by the job, the emails, the accept flows and the DTO so they
cannot disagree. A shop that is not running is unaffected — it stays blocked at once. A
shop this rule took down still counts as grandfathered for its *other* documents, so
the takedown does not erase their dates. Two versions inside one window, and
the three documents having different deadlines, work as before: each document's
deadline is its own (oldest unaccepted version); the shop goes down on the earliest.

**Back online.** The owner cannot switch the shop on while any of the three is still
blocking: `executeUpdateShop` refuses with `SHOP_LEGAL_OVERDUE` ("Overdue legal
documents must be accepted before you can switch this restaurant back on. Open the
Legal page."), recomputed from `legalCriteria`, never from the flag; it sits beside
the existing `SHOP_OFFLINE_BY_SUPERADMIN` guard. Accepting a document
(`acceptDpa`, `acceptPrivacyNotice`, `acceptPlatformTerms`) calls
`clearLegalOverdueIfResolved`: once none of the three is blocking, `offlineLegalOverdue`
and `offlineLegalOverdueAt` are removed in the same write as the acceptance and the
audit entry gets an `offlineLegalOverdue` true→false change row. **Only the reason is
lifted — `isPaused` stays `true`;** the owner still switches the shop on, through the
ordinary go-live gate. Accepting never touches `offlineBySuperadmin`: with both reasons
set the shop stays down until both are cleared, each by its own actor. Accepting while
another document is still blocking keeps the flag.

**Emails** (owners only, via `ownerRecipients`; English or German by the shop's first
menu language; texts in `legalTakedown/translations/{types,de,en,index}.ts`, built with
`render()`; each links to `${ADMIN_APP_URL}/shops/{shopId}/legal` and names the
document and the date). Per document and version, at most once each, tracked on the shop
in `legalOverdueNotices.{dpa,privacyNotice,platformTerms}` (`version`, `appeared`,
`day14`, `day3`; a different `version` re-arms all three):

| Moment | Tag | When |
|---|---|---|
| New version | `legal_overdue_appeared` | first run that sees the version needing acceptance with a deadline |
| 14 days before | `legal_overdue_14d` | first run with the deadline ≤ 14 Berlin days away |
| 3 days before | `legal_overdue_3d` | first run with the deadline ≤ 3 Berlin days away |
| Taken offline | `legal_overdue_takedown` | in the takedown itself, naming every blocking document and the date |

"Due so far", as in the payment-grace emails: a missed run still sends the warning once,
never twice. At most one warning goes out per document per run (the most urgent due
one); the flags of every due moment are set, so a skipped earlier moment is not sent
late. The flags are saved before the email, so a crash loses one email rather than
repeating it. A document already overdue sends no warning (the takedown email names
it). A shop this job took offline keeps being tracked for the documents that did not
cause it. A failing email is logged and never stops the run. The takedown email needs
no tracker: the `isPaused` cursor already makes it once.

**Shop-facing visibility.** `GetShopResultDto.legalWarning` (`GET /shops/{id}`) goes to
**every caller who resolves — owner, staff of any role, superadmin** — never to diners,
and carries nothing but what is needed: `offlineReason` (`'legal_overdue'` or `null`)
and `items[]` of `{ document: 'dpa' | 'privacy_notice' | 'platform_terms', name,
appliesFrom, blocking }` for each document still needing acceptance (the effective,
grandfathered deadline; `null` = overdue at once). No acceptance dates, versions or
legal text. The whole field is `null` when nothing is open and the shop is not offline
for this reason. `GetShopResultDto.offlineLegalOverdue` is the boolean flag
(`isOffline` already includes it through `isPaused`). `toShopLegalWarningDto`
(`src/application/legal/`) is derived from the same `legalTakedownItems`. The
superadmin-only `legalSummary` is unchanged. Admin and superadmin UIs are separate
tasks; this section is the contract.

*Out of scope:* legal text and versions, Impressum/terms/withdrawal rules, the
switch-on gate, any new Azure resource.

**As built in t_4fb0a46f (takedown view on the two legal DTOs).** Before this fix
`toShopLegalSummaryDto` and `toShopLegalSettingsDto` read `needsAcceptance` /
`appliesFrom` / `blocking` (and `overdueSince`) straight from `legalCriteria`, the
switch-on gate. For a RUNNING shop that never accepted a document that said "blocked
now" (`appliesFrom: null`, `blocking: true`), while the daily job grandfathers exactly
that case to `LEGAL_TAKEDOWN_RULE_STARTS_AT` + 30 days = `2026-12-31`. Now a shop
RUNNING when the takedown rule started and never accepted a document shows
`needsAcceptance: true`, `appliesFrom: '2026-12-31'`, `blocking: false` on both
`ShopLegalSummaryDto` and `ShopLegalSettingsDto` — matching the job, not immediate-block.
A PAUSED never-accepted shop still shows `blocking: true`, `appliesFrom: null`
(unchanged). The go-live gate (`GetGoLiveStatusResultDto`, `executeUpdateShop`'s
switch-on check) is unaffected: it still uses `legalCriteria` directly and still blocks
an offline never-accepted shop at once. No DTO field name or type changed (only values),
so `swagger.json` is untouched.

Changed: `src/application/legal/toShopLegalSummaryDto.ts` and
`toShopLegalSettingsDto.ts`, via the new pure helper `legalTakedownView(key, criterion,
items)` in `src/domain/legal/legalTakedown.ts`. It returns the `legalTakedownItems`
entry for the document, and falls back to the criterion's own fields in exactly two
cases: (1) the document is unpublished (`version === null`; both views say
`needsAcceptance: false, blocking: false`), and (2) the privacy notice is `unavailable`
(incomplete Impressum or platform identity) — `legalTakedownItems` skips it on purpose,
and the fallback keeps the immediate block (`appliesFrom: null`, `blocking: true`)
because the owner cannot accept their way out, so it is never grandfathered.

**As built in t_3d01d964 (admin banner: no-date fallback, non-running wording).**
`appliesFrom: null` on a `ShopLegalWarningDto` item is a valid, expected value — the
document blocks (or would block) switch-on at once and no future deadline exists — not
missing data. A UI must treat `null` as "no date", use date-free wording, and never
interpolate it into a "by {date}" sentence. The admin owner banner (`rs-admin`,
`LegalAcceptanceBanner.tsx`) also keys its heading on the shop's running state: while
running it warns of an upcoming takedown; while not running (offline or paused, for ANY
reason, including a prior legal takedown) it says what is needed to switch the shop back
on, since there is nothing left to take offline — the grandfather clause's "a shop that
is not running is unaffected" framing. Admin-only wording; no backend field changed.

### Manish is a processor, not a controller — except for owners

Manish is based in Australia with no EU establishment and wants no controller
status for diner data. So:

- **Restaurants are controllers of their customers' data; the platform
  processes it on their instructions.** Every owner accepts a **data processing
  agreement** (Auftragsverarbeitungsvertrag) at signup, before a single order.
- **No platform-wide customer account exists** — that would have made the
  platform a controller. Hence §11.
- **Owner accounts are the one thing Manish controls** — their name, email and
  billing details for his own subscription business. Small, unavoidable,
  covered by the platform's own privacy policy.

Two obligations follow from being outside the EU regardless of structure:
an **EU representative** under GDPR Article 27, and a **transfer mechanism** —
Australia has no adequacy decision, so everything is hosted in an EU Azure
region, the **Entra tenant is created in the EU** (its data location cannot be
changed afterwards), and Standard Contractual Clauses are folded into the DPA.

**Why the representative is needed at all.** Diner data alone would not
require one: a non-EU processor working for EU controllers is bound through the
DPA, not directly under Article 3(2). **Owner accounts** are what trigger it —
there the platform is a controller offering a service into the EU, and the
product's German-specific design (German VAT, euro pricing, German-law DPA,
Germany-first) reads as targeting the EU regardless of the site being reachable
worldwide. Terms and conditions cannot waive it: the duty is owed to regulators
and data subjects, not to the restaurant.

**Who: a friend in Germany first, a paid service later if needed.** Appointed
in the legal-pack week before the **platform** goes live (build-order slice 3)
— the trigger is the platform opening to restaurants, not any one restaurant.
Needs a signed written mandate, a "forward within 48 hours" arrangement, and a
copy of the record of processing. Their name and address go in the privacy
notice. ⚠️ The representative can be held answerable for *their own* duties —
receiving and forwarding regulator and data-subject mail, producing the record,
cooperating — so the friend must know this before agreeing. Switch to a paid
service (a few hundred euros a year, insured, handles regulator letters
routinely) when growth or a larger customer's data-protection officer calls
for it.

### Stripe is an independent controller, not a sub-processor

Card details go straight from the diner's browser to Stripe, never through the
platform. With Connect direct charges the **restaurant** is Stripe's customer,
so payment data sits between the restaurant and Stripe, with the platform
further from it than it might assume. Stripe acts on duties nobody gives it —
anti-money-laundering, fraud screening, card-scheme rules, sanctions, its own
retention — and the platform could neither stop that nor delete a payment
record on request. Listing it as a sub-processor would claim a control that
does not exist, make the platform answerable for a company whose compliance it
cannot inspect, and let a restaurant formally object to being paid. Microsoft
(Azure, Entra, Communication Services) genuinely is a sub-processor and stays
on the list.

### The data processing agreement

- **Drafted as a hybrid:** a reputable German model AVV adapted in-house, then
  **one lawyer review before the platform goes live**. Every restaurant signs
  the same document, so a defective clause replicates across the whole
  customer base at once.
- **Sub-processors use general authorisation with 30 days' notice and a right
  to object** — the German market norm. A public sub-processor list page that
  restaurants can subscribe to for changes. A restaurant with a genuine
  data-protection objection that cannot be accommodated may terminate. Specific
  per-provider consent was rejected: one non-responding restaurant would block
  an infrastructure change for everyone.

⚠️ This is the shape, not legal advice. An hour with a German data-protection
lawyer before launch, covering: this section as a whole; the AVV review;
whether a business-to-business service like this needs the EU representative at
all (if not, drop it at renewal); whether German civil judgments are
enforceable against the Australian company; the competitor warning-letter
(*Abmahnung*) exposure for GDPR breaches; and, for an accountant, the BMF 30%
combo rule (§2).

### There is no allergy field, deliberately

A customer's own allergy — "I am severely allergic to nuts" — is **health
information**, which GDPR treats as a special category under Article 9 with
stricter rules than ordinary data. The usual justification does not reach it:
"necessary to perform the contract" is a valid basis for ordinary data but is
**not** one of the Article 9 exceptions, which in practice leaves explicit
consent.

**The platform does not offer an allergy field**, and this is a safety decision
before it is a legal one. A field built for allergies creates *reliance*: the
customer believes the kitchen has been told, and if the ticket is missed on a
busy Friday someone is harmed — with the trail pointing at a form the platform
designed and labelled. A phone call has a human confirming. Lieferando and
Deliveroo reach the same conclusion and offer no such field.

What exists instead:

- **Per-dish allergen and additive data** (§6) does the real work — it is what a
  customer needs to choose safely, and it is mandatory.
- **An explicit line at checkout** directing allergy questions to the restaurant,
  with its phone number beside it.
- **The notes field stays a notes field**, labelled for what it is ("kitchen
  requests, e.g. no onions") and explicitly not for allergies.
- **Whatever arrives there anyway is handled properly regardless** — encrypted,
  access-controlled, excluded from analytics and exports. Some customers will
  type it; that is foreseeable, so the storage is designed for it even though it
  is never invited.

⚠️ This leaves the platform occasionally holding health data without a formal
consent record. That is unavoidable short of blocking free text entirely, which
no restaurant would accept. **Typing something is not explicit consent** — it is
not informed, not specific to a purpose, and not demonstrable under Article 7,
and a private checkout form is not data "manifestly made public". The realistic
exposure is not a regulator pursuing a small platform over "no nuts please"; it
is how this reads in litigation after a real harm. The mitigation is the
labelling plus the security, and the reasoning above is what the lawyer should
review rather than rediscover.

Keep two things separate: a **dish's** allergen list is information about food
and is the restaurant's own content. This section is only about what a
**customer** discloses about their own body.

### Retention and erasure

- **A cancelled restaurant:** data kept 90 days fully intact and reactivatable;
  then storefront and menu deleted, order records retained anonymised, invoice
  snapshots retained eight years (§10).
  - **What "storefront and menu deleted" covers** (wind-down completeness,
    2026-11-16): the **images go too** — every blob under `shops/{shopId}/` in
    the `product-media` container (product media, cover and logo), so storage
    stops billing and "menu deleted" is not a half-truth. The shop's **staff
    logins are hard-deleted** (`staff_accounts`): usernames and password hashes
    are the last shop-scoped personal data, so they are **erased, not
    anonymised** — and that includes the `deletedName` an earlier delete may have
    kept for the activity log: hard-deleting the row erases it along with
    everything else; deleting the row (not anonymising in place) is also what frees
    the `/username` unique key. **Commercial records are kept** — promotions,
    `shop_subscriptions` and `shop_usage` are not personal data and the
    wind-down does not touch them. `checkout_sessions` are left alone;
    unfinished checkouts self-clean on the container's 3600-second TTL. Shops
    soft-deleted before `deletedAt` existed are **not backfilled**:
    `isDueForWindDown` keeps failing safe for them.
- **A customer erasure request** (which goes to the restaurant, not the
  platform): **anonymise, never delete.** The order survives with its amounts
  and dishes; the person becomes "deleted customer". Tax law requires the
  restaurant to keep the record. **An issued invoice keeps the name and billing
  address printed on it for its eight years**: an invoice must be kept
  unchanged, and GDPR's right to erasure gives way to a legal duty to keep
  records (Art. 17(3)(b)). Email and phone are never on an invoice.
- **The billing address is personal data like the rest** (slice 4b). The
  privacy notice lists it ("if you give it, or for orders over €250") and says
  invoices with name and address are kept eight years; the owner's export
  includes it; erasure removes it from the order, leaving only the invoice
  copy.
- **The delivery address is handled like the billing address** (slice 8b): shown
  to the restaurant's order staff on delivery orders, in the diner's own order
  page and emails, included in the owner's export, removed by erasure; **never
  on the invoice and never in the activity log.** A daily timer
  (`deliveryAddressRetention`) blanks it **180 days** after the order is placed
  (confirmed by the owner 2026-11-19); it clears that one field only and never
  writes `anonymisedAt`.
- **Erasure also removes the kitchen notes** on that customer's orders; the
  personal fields are anonymised and the order itself stays for the restaurant's
  records.
- **Any restaurant leaving for any reason — including suspension — can export
  its menu, orders and customer list first.**

### Processor duties and hosting duties, designed in

- **Security:** encryption at rest and in transit, access control, a breach
  procedure with the 72-hour clock, instructions-only handling written into the
  DPA.
- **Two obligations written now, not at go-live** (draft marking removed 2026-11-30 by
  Manish, ahead of lawyer sign-off; owner Manish):
  - **Breach procedure.** As processor the platform must tell each affected
    restaurant "without undue delay"; the restaurant, as controller, has 72 hours
    from becoming aware to notify its data-protection authority, so every hour
    the platform spends improvising comes out of the restaurant's clock. Anyone
    who suspects a breach tells Manish at once. Manish decides (a named deputy is
    still to be appointed): is personal data involved, was it lost, altered,
    disclosed or accessed without permission, is it still happening — and if so
    contain first (revoke keys, disable the endpoint, rotate secrets). Affected
    restaurants are identified from the shop id on orders and the audit log, and
    each owner gets a notice saying what happened, which data, what was done and
    what they must do; the EU representative is told too. **Every incident is
    logged, including ones judged not reportable** (dates, what happened, data and
    restaurants affected, the decision and why, actions, closure), kept at least
    as long as the retention in the record of processing; afterwards the cause is
    fixed and the procedure updated.
  - **Record of processing (Article 30).** The platform is processor; each
    restaurant (named in its Impressum) is controller; the EU representative
    holds a copy. Processed: diner name, email and phone, order contents, totals,
    payment method and status, optional kitchen notes (not meant for health
    data); owner sign-in identity and email; staff names and sign-in details.
    Card, Apple Pay and Google Pay data is processed by Stripe as independent
    controller and never passes through the platform. Sub-processors, all
    Microsoft Ireland Operations Ltd. in the EU: Azure (hosting, database, files),
    Entra External ID (owner sign-in) and Communication Services (order email).
    Location: the dev environment is West Europe, production Germany West Central
    (§20) — the record must say which before go-live. Security measures:
    encryption in transit and at rest; owners reach only their own restaurants,
    staff are limited by role, platform admin is limited to superadmins; every
    change to legal settings, exports and erasures is audit-logged with no
    personal content; instructions-only handling under the DPA. The record is
    reviewed when a sub-processor changes, a new kind of data is processed, and at
    least yearly.
- **Notice-and-action:** a reachable way to report illegal content on a
  storefront, a recorded decision, and the suspend switch — the EU hosting
  liability shield depends on acting once notified.
  Built (mini-slice before slice 6): a public `POST /shops/{shopId}/content-reports`
  (anonymous; returns a receipt id as the acknowledgement of receipt) writes a record
  to the `content_reports` container; platform staff read them with
  `GET /platform/content-reports` and record the decision once with
  `POST /platform/content-reports/{reportId}/decision`, which is audit-logged
  (`content_report.decided`). The suspend switch is the existing
  `POST /shops/{shopId}/superadmin-offline`.
  The Decision column and detail dialog show the decider by name or email,
  resolved at read time from a platform-operator cache keyed by Entra oid
  (a small document in `system_config`, written when a decision is recorded) —
  never persisted on the content report itself, which keeps only the oid — and
  show "Platform operator" (never "Deleted account" — the id is always a
  platform-operator Entra oid, never a deletable user account) when the operator
  identity isn't cached yet.
  The superadmin Content reports list and its detail panel show each `received`
  report's age in whole calendar days since `receivedAt` ("today" / "waiting 1
  day" / "waiting N days") in the viewer's local time zone; a decided report
  shows no age. From 7 full days (the platform's own response target, not a
  legal deadline) the age is shown in red with a warning icon, never colour
  alone.
  Spam protection on the public submit route (t_448262a1), all checked after field
  validation and before the shop lookup:
  - The per-IP limit (5/hour) keys off the **last** `X-Forwarded-For` entry, not the
    first. This Function App has no Front Door, CDN or Application Gateway in front
    of it, so Azure's own front end always appends the true connecting client IP as
    the last entry (creating the header if absent); earlier entries are supplied by
    the caller and are never trusted. No header at all (local dev, no proxy) still
    means no per-IP limiting.
  - A per-shop cap (20 new reports/shop/hour) and a platform-wide cap (500/hour),
    both IP-independent (so they also apply in local dev with no proxy); each
    answers `429 RATE_LIMITED`.
  - Exact/near-exact duplicate suppression: same shop, same category, same reason
    after trimming, lower-casing and collapsing whitespace, within 24h, answers
    success with the existing report's receipt (`reportId`/`status`/`receivedAt`)
    and writes nothing new. The key is a sha256 `reasonHash` stored on the report
    and never returned by the public API.
  - A hidden honeypot field (`website`) that the storefront form never renders or
    fills, and a minimum-fill-time field (`formRenderedAt`, the form's mount time).
    A filled honeypot, or a submission less than 1.5s after the form mounted, gets
    a normal-looking success receipt but is silently dropped (not persisted). Both
    are invisible for a genuine user. `formRenderedAt` absent or unparsable is
    neutral and never blocks, which keeps any non-storefront API caller (and the
    admin console, should it ever resubmit) working.
  - Blocked attempts are logged as counts only (shop id and which check fired),
    never IP, email or report text.
  - Follow-up for `frontend-engineer`: add `website`/`formRenderedAt` to the
    storefront's own report form (kanban task id: t_c5448cd8).
  - Out of scope, per the ticket: CAPTCHA (a new sub-processor) and requiring an
    account.
  - The superadmin Content reports list/detail already pages via `page`/`pageSize`
    with a Cosmos `COUNT` + `OFFSET/LIMIT` query (`findContentReports`), so
    thousands of rows need no change.
  Only the desktop table's age column reads the full "today" / "waiting 1 day" /
  "waiting N days" form; the phone list row and the side panel's "Waiting" field,
  both already prefixed with a visible "Waiting:" / "Waiting" label, read just
  "today" / "1 day" / "N days" (e.g. "Waiting: 3 days") so "waiting" is not said
  twice. Fixed 2026-12-02; frontend only.

### Cookies

**No non-essential cookies, no banner.** Session, basket, table code and the
remembered link to an active order (so a guest can get back to their order page after
closing it) are strictly necessary; Entra's authentication cookies are exempt; analytics come
from the platform's own order data. A restaurant wanting its own advertising
pixel is a later opt-in that switches a banner on for that storefront only.

---

## 16. Storefront, URL and going live

### URL

`<domain>/shops/<slug>` (the `/shops/` prefix is fine — Manish, 2026-09-30; e.g. Ma Pasta is `/shops/ma-pasta`). **The owner types the slug at restaurant creation with a
live availability check, first-come-first-served.** It is **changeable only by
asking Manish**, and the old slug redirects permanently — the existing
request-and-approve rename flow implements exactly this. Custom domains: never.

**Owner-facing term.** The slug is shown to owners as "your shop link" / "shop link" —
never "web address" or "URL slug" — because it is always a link we create for them
(custom domains are never offered). API-facing docs may still say "slug".

What is built: `GET /shops/slug-available/{slug}` (anonymous, same trust level as the
public slug lookup) answers `{ slug, available }` so the admin form can check live
while the owner types; an invalid slug is `INVALID_INPUT`. `POST /shops` takes an
optional `slug`, which is validated and checked again at submit (a taken or
malformed one is `INVALID_INPUT`); callers that send none still get one generated
from the name. A slug is ASCII only, matches `^[a-z0-9][a-z0-9-]{0,63}$` (at most 64
characters, starting with a letter or digit). A shop name is 3 to 80 characters, on
create and on rename. When generating from a name, German umlauts and ß are
transliterated (ä→ae, ß→ss) and other Latin diacritics stripped (é→e). A name with
no Latin letters or digits (e.g. "寿司屋") generates nothing: the API refuses with a
clear error and never guesses, so the owner must type a slug; a rename request whose
name generates no slug is refused the same way. A generated slug is cut to 64 characters.

**What creating a restaurant asks for.** The owner provides the shop name, the shop
link (slug, with the live-availability check above, or left blank to generate one),
the country, and ticking acceptance of the current data processing agreement (§15).
There is no industry picker — the platform is restaurants only. `industry` remains an
optional, unused field on `POST /shops` for backward compatibility with older clients;
it is no longer collected or shown anywhere, and existing shops keep whatever value
they already have stored.

**The admin's own New Shop form always sends a slug, never a blank one** (confirmed by
code review 2026-11-27 of `rs-admin/src/features/shops/newShopForm.ts` and
`ShopsPage.tsx`): the slug auto-fills from the name as the owner types and an empty or
invalid slug blocks submission client-side. The backend's "leave it blank to generate
one" allowance above is for other API callers that never send a slug at all; it is not
exercised by the admin app itself, which chooses to always show the owner the live
availability check before they can submit.

The root domain is the sales site. Storefronts carry **`noindex`**; no SEO
work. One exception that is not SEO: a page title and a **link-preview card**
(image, name, one line) injected into the storefront's HTML shell by a small
Function, so a URL pasted into WhatsApp renders as a card and not a grey box.

**How the card and `noindex` work (built 2026-11-13 in the storefront repo;
live-verified on dev 2026-11-15 — the per-shop `<title>` on a full load is the
one remaining gap, ticketed).** Link-preview crawlers do not run JavaScript, so a
client-side hook alone cannot produce the card; the Function is the mechanism. It
also owns the `<title>` on a **first load** of a shop page — the shop name, so
the tab and the unfurl card say the same thing. A
small client hook owns the title on **in-app navigation** only (shop name only —
never the order id, token or any path text — reverting to the platform name on
non-shop routes); it leaves a first load's title alone because the Function
already set it.

- The Function is an SWA-managed function in the storefront repo, served for
  every `/shops/*` and `/legal/*` path (a rewrite, never a redirect), fetching the
  current HTML shell live — never a baked copy, whose asset hashes would go stale
  and leave diners an unstyled page.
- **The shell is verified, not just fetched live** (2026-11-29, fixing a dev
  incident where a deploy's stale CDN edge served an old shell naming an
  already-removed asset hash): before a freshly-fetched shell is cached or served,
  every `/assets/*` path it references is confirmed reachable; one that fails
  verification is never served — fall back to the cached last-good shell only if
  ITS assets still resolve too, else the existing asset-free fail-open page. A
  tab already open before a deploy that later needs the lazily-loaded checkout
  chunk gets one automatic reload if that chunk's hash has gone stale, instead of
  crashing to a blank page.
- **`noindex` is derived from the path alone**, on every `/shops/*` and
  `/legal/*` response, unconditionally and before any backend call — so a backend
  outage can never strip it, and the diner's order-page URL (which carries the
  secret token in `?t=`) is never indexable. The front page `/` is routed through
  the Function too but is the exception: it **stays indexable** (it is the sales
  site) and serves a generic **platform** card — the route rule is path-exact
  `/`, never `/*` (which would swallow `/assets/*` and break the site).
- **Link-preview tags:** a shop card on exactly `/shops/<slug>` — title = shop
  name, description = name plus city (a fixed fallback string when there is no
  city, never empty, never "undefined"), image = hero, else logo, else a static
  raster card (social crawlers do not render SVG), always an absolute https
  URL, with the canonical URL; all values HTML-escaped. The front page `/` gets a
  generic **platform** card: `og:title` = the platform name (§15), a generic
  description, a static raster image, canonical URL = the bare origin — and no
  `noindex`. Checkout, order and legal pages get no card.
- **The `<title>` on a full load** (decided 2026-11-15): exactly one `<title>` in
  the head. On `/shops/<slug>` the Function sets it to the **shop name** — the
  same value as `og:title`, so the tab and the card agree — so a shared or
  refreshed link shows the restaurant's name, never the shipped fallback string.
  On `/` the title is the **platform name** (the client hook today; the Function's
  head injection once `/` is routed through it). If the shop read fails, the
  title stays the shipped fallback (the fail-open rule above); the client hook
  does not correct a first load, so nothing flickers after paint.
- **It fails open:** every failure (shop read slow or failing, shell fetch failing,
  malformed data) still answers **200** with `noindex` at the same URL — never a
  3xx (a redirect to `/index.html` would escape `noindex`) and never a 5xx; if both
  hops fail a self-contained minimal page is served that references no assets and
  never echoes the request path or query. Hops have hard timeouts (about 1 s for
  the shop read) so a hang can never block the SPA from loading; per-shop meta and
  the shell are cached on separate lifetimes, and one shop's card is never served
  for another. The Function trusts the original-URL header only when its host
  matches the host the request arrived on.
- Admin and superadmin carry `noindex` and a `robots.txt` as plain static files.
- The platform name shown in the browser tab of the front page should come from
  the platform legal identity (§15), not a hard-coded string; the platform's
  name, its domain, its operator's legal name and each restaurant's own legal
  name are four different things and are never forced to be one word.

### The LIVE toggle

Every restaurant has a switch. **Off** — the storefront shows the restaurant's
name and "not currently taking orders"; no menu, no basket; the link never
looks broken. **On** — refuses to switch unless the minimums exist: a shop
**name**, one published dish, **at least one category**, opening hours, one
fulfilment mode, a contact phone number, **a full address (street, town,
postcode and the country's state field where the country uses one)**, the legal
pages, a **connected Stripe account** (every order is paid online — §8), and a
**tax number or VAT ID** for its invoices (§10).
The legal pages are five checks (slice 3, plus the platform-terms criterion below): current DPA accepted, Impressum
complete, terms published, withdrawal policy published, privacy notice
generatable **and agreed by the owner (current wording version)** — plus, once a
superadmin has published platform terms and conditions, a sixth: the current
version accepted by the owner (`platform_terms_accepted`, met automatically while
nothing is published; §15). An item still inside its 30-day grace period (§15)
counts as open on the checklist but does not block switch-on. A restaurant already live isn't switched off by the switch-on gate itself, but checkout
refuses orders until DPA, Impressum, terms and withdrawal exist. (The one exception is the
daily legal-overdue takedown of a running shop whose DPA, privacy notice or platform terms
passed their deadline: it sets `isPaused` and `offlineLegalOverdue`, and the owner cannot
switch the shop back on until they are accepted — §15 "Running shops: the legal-overdue takedown".) Likewise, a
restaurant already live without Stripe stays switched on but can't take orders
(the storefront says it cannot take online orders yet), and one without a tax
number or VAT ID takes orders but issues no invoices until one is entered.
Opening hours count for this check only once the owner has explicitly saved
them at least once via Settings (saving the presets back unchanged counts) —
the preset hours a new shop starts with do not count on their own; shops
created before this rule are treated as already confirmed.
**New restaurants start off.** The owner flips it for holidays or a bad night;
it is also how Ma Pasta stays dark until the switch is intended.

The existing `isPaused` + `pausedMessage` and the Go Live checklist are the
seed of this.

**The go-live checklist page (rs-admin, 2026-11-27; was a dialog from
2026-11-26).** The go-live checklist is its own page at
`/shops/{shopId}/go-live`, not a pop-up. It is reached from the sidebar
Checklist row and the Dashboard one-liner (see Onboarding); the sidebar
Shop status toggle and Settings → Shop status's own switch do not
navigate here when items are open (changed 2026-11-27 — see below). The
former dialog is removed. The page lists
every criterion `getGoLiveStatus` returns, met and unmet, grouped as
Payments (`stripe_connected`), Menu (`has_categories`, `has_products`),
Shop (`profile_name`, `profile_address`, `opening_hours` — met only once the owner has saved hours in Settings, see
the LIVE toggle) and Legal and
invoices (`dpa_accepted`, `impressum`, `terms`, `withdrawal`,
`privacy_notice`, `platform_terms_accepted`, `invoice_tax_id`). Any criterion key the server adds
later that is not in one of those groups still renders, under a fallback
"Other" group, using the server's own description text. Within each group, criteria render in the group's own fixed order regardless of the order the server returns them in (changed 2026-11-27 — previously Menu could show Add a dish before Create a category depending on server order). The header shows
"X of Y done", a percentage and a progress bar. Each row shows a title, a
one-line hint, and either a green "Done" or a "Set up" link that goes to
where that item is fixed (Settings, Products, Categories or Legal, with
the matching section pre-selected). The `stripe_connected` row is the one
exception to the generic "Set up" link, because
`stripe.connectOnboardingStatus` (see "Stripe onboarding status has three
states") carries more nuance than a plain `met` boolean. With no Stripe
account started at all it is unchanged: "Set up" / "Einrichten" and the
default hint. When a Stripe Connect account exists (`connectAccountId` set)
but `connectOnboardingStatus` is still `not_started` (the owner began
Stripe's hosted form but did not finish it), the link reads "Continue" /
"Fortsetzen" and the hint becomes "Stripe still needs some information from
you." / "Stripe benötigt noch Angaben." When `connectOnboardingStatus` is
`pending` (submitted, Stripe verifying) there is no actionable button:
instead a quiet, non-interactive "Verification pending" / "Prüfung
ausstehend" label plus a muted "View status" / "Status ansehen" link (same
destination as the normal link). The row counts as open in every one of
these states; only `connectOnboardingStatus === 'complete'` makes the
criterion `met` and switches the row to the green "Done" state. This state
comes entirely from the shop object `getShopById` already returns
(`shop.stripe`); `getGoLiveStatus`'s own `stripe_connected` criterion is
unchanged (still just `met` / `description`) and the admin page combines
both responses client-side, so no backend change was needed.
`getGoLiveStatus` also returns a
top-level boolean `hasAnyProducts` — true when the shop has at least one
non-deleted product (dish or combo), whether or not it is active or has its
allergen/additive declaration done — because the `has_products` criterion's
`met` flag conflates "no dishes" with "dishes exist but none is active and
declared". For `has_products`, the "Set up" link follows it: with
`hasAnyProducts` false it opens the Dishes page with `?addProduct=1`, which
opens the Add-dish drawer directly; with it true the link opens the plain
Dishes list, unchanged, since the fix is then to activate or complete an
existing dish. This applies everywhere the checklist is shown. What the footer offers depends
on whether the shop is already live. For an Offline shop it shows how many items
are still open, with "Switch shop online". The button is disabled while
anything is **blocking** (each criterion's `blocking` flag, §15 — not merely open: an item
inside its 30-day legal grace shows as open but does not disable the button; this
is the backend contract; the rs-admin UI now follows it too (card t_7b214fc9, see §15));
once nothing is blocking it makes the same update as the
fast path (`isPaused: false`), and on failure it shows an inline error and
stays on the page so the owner can retry. For a shop that is already Online or
Paused (rs-admin, 2026-11-30) the page never offers "Switch shop online": the
header's lead text says "Everything is done. Your shop is online." (or, while
orders are paused, that the shop is online and orders are paused), and if
criteria are still open it says the shop stays online and lists what is
needed before the next switch-on, with no button at all.

**The sidebar Shop status entry (rs-admin, 2026-11-27).** The sidebar shows one
"Shop status" control under the shop switcher, replacing the earlier pair of
toggles (live/offline and accepting-orders). It displays the current state as
one of three words, "Online", "Paused" (German "Pausiert") or "Offline", each
with a coloured dot (green, amber, grey), a small icon and the text, so the
state never relies on colour alone. A paused shop also shows a sub-line: "Orders
paused until HH:MM" when the pause has a known end, else the generic orders-paused
text (this covers automatic pauses too). Clicking or tapping the control (or
Enter or Space on the keyboard) opens a list of three choices, each with a short
description: Online (guests can place orders), Paused (menu visible, no new
orders) and Offline (guests don't see the shop), with the current one marked as
selected. It closes on Escape (focus returns to the control) or a click outside
it, and fits the width of the sidebar, including the phone drawer.

Online and Paused are gated by the go-live checklist only when the shop is
currently offline, since both bring it back to guests: while criteria are open
they appear dimmed and choosing either sends nothing and shows the tooltip
"You can't switch the shop on yet: the checklist isn't complete." with a
"Checklist" link to `/shops/{shopId}/go-live`. Pausing or resuming a shop that
is already live never needs the checklist. From Paused, choosing Online resumes
orders (`ordersPaused: false`); from Offline it switches the shop on
(`isPaused: false`) and does not touch the pause, so a shop that was paused
before going offline comes back paused. Choosing Paused asks for the duration
(30 minutes, rest of the day, until switched back on); from Offline the same
request also sets `isPaused: false`, so the shop goes live in the paused state.
Choosing Offline is never gated and keeps the existing take-offline
confirmation. If the server refuses, the toast shows the platform-offline
message or the server's reason, else the generic "couldn't update status" text.
The "Checklist" row below the control is unchanged: it carries the open-criteria
count and is hidden when nothing is open.

A shop the platform took offline shows "Offline" with the platform notice in
red and the control cannot be opened or changed. Without `manage_shop` the
state is shown read-only (no menu) and the Checklist row is hidden. Settings →
Shop status keeps its two switches ("Shop online", "Accepting orders") and the
My Shops list keeps a per-row online/offline switch with no Paused state; both
still show the checklist tooltip (no navigation, no request, shop stays
offline) and use the same plain "Online" / "Paused" / "Offline" words, as does
the status badge on My Shops and the Dashboard.

**The shop address is one-time entry.** Registration collects only the country; the
owner fills in the rest once in Settings. When the address is complete for the shop's
country (street, city, postcode, country, and state where the country requires one) it
is **locked**: the owner may resend the same address unchanged, but any changed field is
refused with `403 SHOP_ADDRESS_LOCKED`. The lock is derived, not stored, so a shop that
already had a complete address is locked at once, and an incomplete one stays editable
until it completes. A superadmin (platform Owner/Support) can change any shop's address
at any time through the same `PATCH /shops/{shopId}`; the change is audited as
`shop.address_override_by_superadmin` with the real before/after address, and must still
leave the address complete. `address.country` always equals the country chosen at
registration and nobody can change it afterwards (`400 INVALID_INPUT`). Where the
country requires a state (`countryRequiresState`, e.g. DE, AU, US; see
`src/domain/reference/subdivisions.ts`), a *new* state must match one of its listed
subdivisions (code or name, case/diacritic/spacing-insensitive); an old free-text value
already stored is left alone until it is changed. `GET /shops/{shopId}` (and the shop
lists) return `addressLocked: boolean` so the UIs can show the fields read-only.

**Address change requests (t_e2f0a949).** Once the address is locked, an owner who needs to
change it submits a request instead of contacting support; a superadmin approves it. This
mirrors the shop name-change request.

- `POST /shops/{shopId}/address-change-request` with `{ street, city, state?, postcode, country }`
  (owner, `manage_shop`). The body is the complete new address. Refused with
  `409 SHOP_ADDRESS_NOT_LOCKED` while the address is still editable (use `PATCH /shops/{shopId}`),
  `409 SHOP_ADDRESS_CHANGE_PENDING` if one is already pending (one per shop), and
  `400 SHOP_ADDRESS_COUNTRY_LOCKED` if `country` differs from the registered one (currency, tax
  and the Stripe Connect account depend on it; resubmit the same country). Fields are trimmed, at
  most 200 characters each; `state` is required and checked for countries that need one, exactly
  as above.
- The pending request is stored on the shop document as `pendingAddressChange`
  (`{ requestedAddress, requestedBy, requestedAt }`); there is no new container. The current
  address stays live until approval. `GET /shops/{shopId}` and the shop lists return
  `pendingAddressChange` (or `null`) next to `pendingNameChange`.
- `POST /shops/{shopId}/address-change-request/approve` (superadmin only) replaces the whole
  address with the requested one and clears the request.
- `DELETE /shops/{shopId}/address-change-request` with optional `{ reason }` (max 500
  characters) rejects or cancels it: a superadmin, or the owner who submitted it.
- Audited as `shop.addressChange.requested` / `.approved` / `.rejected` (the reject entry
  carries the reason). No email or push notification is sent, as for name changes.
- Not affected: the legal notice (Impressum) is edited separately and never reads
  `shop.address`; issued invoices snapshot the seller from the Impressum at issuance and are
  never rewritten.

**Paused versus offline (Manish, 2026-10-12; built the same day).** Two separate states:

- **Offline** — the shop isn't presented. Set by the owner (Settings → Shop status →
  "Shop online" switch, field `isPaused`; switching on with items open opens the go-live checklist page) *or* by the superadmin (All
  Shops → "Take offline", with an internal reason; field `offlineBySuperadmin`).
  While the platform holds it offline, the owner can't switch it back on. The
  storefront shows no menu and a popup that can't be closed.
  A third reason is the **legal-overdue takedown** (§15): the daily job sets `isPaused`
  *and* `offlineLegalOverdue`/`offlineLegalOverdueAt` when the DPA, the privacy notice or
  the platform terms are overdue on a running shop. Diners see the ordinary offline shop
  (`isPaused`). The owner can't switch it on while any of those is overdue
  (`SHOP_LEGAL_OVERDUE`); accepting them lifts only `offlineLegalOverdue` — the shop stays
  off until the owner switches it on. It is independent of `offlineBySuperadmin`: both can
  be set, and each is cleared only by its own route.
- **Paused** — the owner temporarily stops new orders (overloaded kitchen,
  missing staff): Settings → Shop status → "Accepting orders" switch (on =
  taking orders, off = paused; switching off asks how long), with an optional
  message for diners (`ordersPaused`, `ordersPausedMessage`). The menu
  stays visible; a popup says orders are paused and appears on every page load.
  At checkout, a paused shop shows a calm notice card in place of the details
  form, not a form error: "Ordering is paused", the owner's message or a generic
  one, the resume time for a timed pause, and a "Back to menu" action. It never
  offers a phone number or a "Call us" link, in any case (see below,
  t_1166d5dc). The diner's cart stays visible, but there is no
  retry button and no Pay button while paused. This covers the price quote's own
  `orderLimitReached` flag, a 409 `ORDERS_PAUSED` from quoting and the same
  refusal when the diner presses Pay: one state, one card. Genuine checkout
  failures (network, pricing unavailable, below minimum, invalid discount code)
  are unchanged. Reaching the monthly order limit, and auto-pause, show the same
  popup and card.
  - **How long** (2026-10-17): switching pause on asks 30 minutes / rest of
    today (ends 04:00 shop time) / until switched back. A timed pause ends on
    its own; while it runs, the diner popup adds "We take orders again from
    14:30" when the end is the same day.
  - **Auto-pause:** after N orders in a row declined because nobody answered in
    time (any accept setting), the shop pauses until switched back; the owner
    gets an email and an admin banner. An accept, a staff decline or switching
    pause resets the count. N is per shop, set only by the superadmin (Shops
    list → "Auto-pause"): off or 1–10, default 3.
    Decision: [[pause-durations-and-auto-pause]].
  - **Storefront signal:** while orders are paused the header shows a red
    "Ordering paused" badge in place of the open/closed status pill, in addition
    to the popup. There is no separate paused banner under the header; the badge
    and the popup are the only two signals. The owner's message and the timed
    pause's "we take orders again" time appear in the popup and the checkout
    notice card, not in the badge. This is the same whether the owner paused, the
    monthly order limit was reached or auto-pause fired: all three set
    `ordersPaused` and get the same badge.
  - **Admin Shop status when the monthly limit is the cause** *(built
    2026-11-30)*: Settings → Shop status fetches the shop's live order-limit
    status (`GET /shops/{shopId}/order-limit`, the same endpoint behind the
    80/90/95% banner). While `limitReached` is true, the "Accepting orders"
    switch shows OFF and is locked (disabled) regardless of the owner's own
    pause state, and the label becomes "Paused: monthly limit reached" with the
    date the count resets (the first day of next month). Below it sits an
    "Upgrade" button for whoever holds `manage_billing` on the shop, or "Ask the
    owner to upgrade." for everyone else — the same copy and the same
    permission check as the 80/90/95% banner (`OrderLimitBanner`). Once the
    limit resets or the plan is upgraded, the switch unlocks and returns to the
    owner's actual pause/online state. This is UI-only: the backend's
    `ordersPaused` field, the storefront badge and popup, and the "orders
    already paid are unaffected" behaviour are unchanged.
- The checkout notice (paused card, fatal-error box, offline screen) and the
  menu-page popups (`ShopNoticeModal`, all three kinds: closed, paused,
  offline) never offer an "Order by phone" / "Call us" line or button, whatever
  the reason the shop is not taking orders (owner pause, auto-pause, monthly
  limit, offline, or a refused/`SHOP_CLOSED` Pay or quote attempt) and
  regardless of whether the shop is currently inside or outside its opening
  hours. A guest is never steered to order outside the platform. This is
  storefront-only and changes nothing in the backend. The allergy/legal "please
  call ... before ordering" line, the shop's address/phone info block, order
  status pages/emails for an order already placed, and a restaurant's own typed
  pause message are all unrelated and unchanged. (Manish, 2026-11-28,
  t_c8d6729e, added an opening-hours-gated phone line; reversed 2026-11-29,
  t_1166d5dc: phone is now never shown. The closed-notice reopening/reason
  wording introduced by t_c8d6729e is unaffected and is described in more
  detail below, t_4286680b.)
- Closed outside opening hours keeps its own popup, shown once per visit.
- A dated closure (owner-set, with an optional reason) makes the header status
  pill show the same grey closed state as being outside opening hours, not the
  green open pill, even if the shop's opening hours say it is open right now.
  This matches the closed popup, which already used the closure. (Manish,
  2026-11-28, t_142438d7.) The public shop list (`GET /shops/public`) returns
  `closures` in the same shape as shop-by-slug, so the home page restaurant
  list's status pill reflects a dated closure too, not only the opening hours.
- The home page restaurant list's open pill always starts with "now" wording
  ("Jetzt geöffnet"/"Open now"), whether it's open with a closing time
  ("· bis HH:MM Uhr"/"· until HH:MM") or open round the clock
  ("· rund um die Uhr"/"· 24 hours") — "Geöffnet bis HH:MM" alone read like a
  general-hours statement, not "open right now". Closed-by-hours (no active
  closure) now shows the next opening ("Geschlossen · öffnet um HH:MM", or
  "öffnet <Tag> HH:MM" when not today; plain "Geschlossen" when none is known
  in the coming week). An active dated closure or paused ordering keeps its
  own unrelated wording. The shop's own page intro badge uses the same "now"
  wording for its open states, for consistency. (Decided 2026-12-02, t_bf95ccf4.)
- The open pill now reflects the shop's last-orders cutoff (`lastOrdersMinutes`), not
  just the raw closing time, on both the home restaurant list and the shop's own
  page. Last orders = closing time minus `lastOrdersMinutes` (shop timezone, windows
  past midnight included; 0 means last orders is exactly at closing). More than 30
  min before last orders: "Jetzt geöffnet · bis 23:00 Uhr" when it is 0, or
  "Jetzt geöffnet · Bestellung bis 22:50 Uhr" when it is above 0. Within 30 min
  (inclusive): an amber pill, "Schließt in 12 Min." (0) or "Letzte Bestellung in
  12 Min." (above 0), minutes rounded up. From the last-orders moment until the
  raw closing time the shop is still open but not taking orders: a neutral grey pill
  "Bestellungen geschlossen · schließt um 23:00" instead of "open until", never the
  plain "Geschlossen". On the shop's own page, when scheduled orders are on (the
  guest can still book a later slot) it reads "Jetzt bestellen nicht mehr möglich ·
  schließt um 23:00"; the list always uses the plain wording. Round the clock is
  unaffected. The state flips exactly at the boundary, and the pill re-renders once
  a minute while it can still change. This relies on `lastOrdersMinutes` being
  present on both `GetPublicShopsResultDto` (t_d6367c56) and
  `GetShopBySlugResultDto.fulfilment` (t_0c485010); if it is missing the shop page
  keeps the plain open/until text. (Decided 2026-12-02, t_30b71567.)
- During an active dated closure the menu page's closed popup now also says
  when the restaurant opens again, right under the owner's reason (which stays
  exactly as the owner typed it, never translated). When the closure end itself
  falls within an opening window (including a window spanning midnight, or a
  24h day), the restaurant reopens exactly at the closure end; only when the
  closure ends outside opening hours does it reopen at the next window's start.
  In either case it skips forward through any closure that starts right as the
  previous one finishes (back-to-back closures). "Today" and "tomorrow"
  reuse the wording of the opening-hours-only popup ("We open again today at
  17:00.", "...tomorrow at 17:00."); any other day includes the actual date
  ("We open again on 15 Dec at 17:00."), not just a weekday, because a closure
  can run for weeks and a weekday alone would be ambiguous. If no next opening
  can be worked out, nothing is added: no fallback text. This is storefront-only:
  it uses `openingHours`, `closures` and `timezone`, already on the public shop
  payload, and changes nothing in the backend. It did not touch the checkout
  notice at the time; the checkout notice was later brought in line with this
  same reason-then-reopening combination (Manish, 2026-11-29, t_4286680b — see
  below). (Manish, 2026 11 28, t_5a2e0eb0.)
  Corrected reopening time when a closure ends inside opening hours. (Manish,
  2026-11-28, t_e926c6b9.)
- The closed popup (dated closure or outside opening hours) no longer ends with
  a fixed line; its last sentence now follows the shop's real
  `orderSettings.scheduledOrders`. When it is `true` the popup says "You can
  still look through the menu and choose a later time at checkout."; when it is
  `false` it says "You can still look through the menu." (both have German
  equivalents). If the setting is missing or unknown (an older payload without
  the field), it defaults to the `false` line. This is storefront-only: it reads
  `orderSettings` already on the public shop payload
  (`GetShopResultDto.orderSettings.scheduledOrders`) and changes nothing in the
  backend. Known gap, accepted: with `scheduledOrders: true` and a closure that
  outlasts the shop's `scheduleHorizonDays`, no slot may actually be bookable,
  yet the popup still shows the "choose a later time" line; the storefront does
  not detect that case from the popup's own data. The pause popup, the "we open
  again at ..." line and the checkout notices are unchanged. (Manish,
  2026-11-29, t_00520512.)
- The "Accepting orders" switch is on the Settings page **and** in the sidebar
  (Manish, 2026-10-13), both using the same wording (on = taking orders, off =
  paused) and both asking for the duration when switched off. The online switch
  is on Settings and the Shops list, and the Shops list asks before taking a
  shop offline.
- The checkout page's closed notice (both the quote-based box shown when the
  quote itself succeeds with `openNow: false`, and the after-refusal/reload
  card shown on a `SHOP_CLOSED` quote or Pay refusal, and the outside-hours
  card shown while orders are also paused) now all share one combined wording:
  a fixed "The restaurant is closed right now." sentence, then — for an active
  dated closure — the closure's own reason exactly as typed, then — using the
  same next-opening logic as the menu's closed popup — a "We open again
  today/tomorrow/on <date> at HH:MM." line when one can be worked out. Outside
  opening hours with no active closure: the same, minus the reason. When the
  server reports the shop closed but the page's own local opening-hours/closure
  data doesn't explain why, only the fixed first sentence shows — nothing is
  guessed. This also fixed a doubled word in the time-picker's timezone note
  ("Times shown in CET time" → "Times shown in CET."). Storefront-only: uses
  `openingHours`, `closures` and `timezone` already on the public shop payload;
  changes nothing in the backend. (Manish, 2026-11-29, t_4286680b.)

**Superadmin Shops list — a row opens a side panel (rs-superadmin, decided 2026-11-30;
frontend only — no backend or API change).** (Manish, 2026-11-30, walkthrough, t_73393cd5.)
This replaces the earlier "⋯ row menu" (Orders, Subscription, Usage, Activity, Address,
Auto-pause, offline action), which is gone for every shop. The All Shops list is still one
compact line per shop (no Currency or Slug column; the slug shows under the name), but the
row itself is the control: clicking it, or pressing Enter while it is focused, opens that
shop in a panel sliding in from the right. The panel is modelled on the owner app's Dishes
panel: full-screen below 640 px, a fixed wide panel above it.

- **Header:** a close (X) button, the shop name as the title (long names truncate), "slug ·
  Created <date>" as the subtitle, and the status pill at the top right ("Online", "Offline
  (owner)" or "Offline (platform)", plus "Deleted" for a deleted shop).
- **Sections:** a nav down the left (a row of pills under the header on a phone) with four
  sections, each with a one-line status under its label: **Details** (the city, or "—"),
  **Subscription** (plan and status, e.g. "Basic · Free plan"), **Usage** ("25 of 30 orders",
  or "N orders" on an unlimited plan) and **Activity** ("Last: <date, time>" or "No activity
  yet"). The panel always opens on Details.
- **Details:** street, postcode, city, state / region (only for countries with a state list,
  as before), the read-only country, the auto-pause-after-missed-orders select (Off, 1 to 10,
  same wording as the old dialog) and a "View orders" link to the separate Orders page. One
  **Save changes** saves both: the address (`PATCH /shops/{id}`) and the auto-pause limit
  (`PUT /shops/{id}/missed-orders-pause`) stay two calls, and only the part that changed is
  sent. Validation is unchanged (street, postcode, city, and state where it applies are
  required). If one call fails and the other succeeds, the panel says which was saved and
  which was not; what saved stays saved, what failed stays typed (and unsaved) so Save can be
  retried. A failed save never clears what the operator typed.
- **Subscription, Usage, Activity:** the content of the former standalone pages, moved into
  the panel unchanged (same requests, wording, Recount, the one-time recount on opening
  Usage, the Activity type filter), without a page heading or breadcrumb of their own.
- **Footer** (one row, also on a phone; "Save changes" never wraps): the offline action on
  the left ("Take offline", "Block from going online" or "Bring back online", opening the
  same confirmation dialogs as before), then a saved / unsaved status, **Discard** and
  **Save changes** (both disabled until something changed).
- **Deleted shops** open the same panel, read-only: Details fields are disabled and the
  footer holds only **Restore** (same confirmation as before; after a successful restore the
  panel closes). No Discard, Save changes or offline action.
- **Read-only operators** (`Platform.ReadOnly`) can open and read everything, but the panel
  has no Save, Discard, offline action or Restore, and the fields are disabled.
- **Unsaved changes:** closing the panel, switching section, opening another shop and the
  browser's back button each ask "You have unsaved changes to this shop. Leave without
  saving?" first; so does closing or reloading the tab.
- **URL:** the open shop and section are in the address: `/shops?shop=<id>&section=details|
  subscription|usage|activity`. The old `/shops/:id/subscription`, `/usage` and `/activity`
  links redirect to it (Dashboard and Decline watch links point straight at it), so they open
  the Shops list with the panel on that section. `/shops/:id/orders` is unchanged and stays
  its own page. An unknown or unloadable shop id shows "Shop not found" (or "Failed to load
  shop") in the panel with a way back to the list.
- **List state:** the shop is fetched by id, so a shop that is not on the list's current page
  or search still opens, and opening or closing the panel never changes the list's search
  text or page. Closing returns focus to the row that opened the panel; while open, Tab stays
  inside the panel and Escape closes it.

(Earlier, same day: when the owner has switched the shop off — `isPaused: true`,
`offlineBySuperadmin: false` — the superadmin's lock action, formerly "Force offline", is
"Block from going online": it stops the owner switching the shop back on, it does not take
an already-offline shop offline. UI label and dialog copy only; same `PATCH` toggling
`offlineBySuperadmin`. Unchanged by the panel.)

**Superadmin Shop panel — Orders is a fifth section (rs-superadmin, decided 2026-11-30;
frontend only — no backend or API change).** (Manish, 2026-11-30.) *This supersedes the
Shops-list entry above where it says the panel has four sections and that `/shops/:id/orders`
stays its own page.* The shop's order list is no longer a standalone page; it is the
**Orders** section of the Shops side panel, after Details, Subscription, Usage and Activity.

- **Section:** the former Orders page's content moved into the panel unchanged (same
  `GET` orders request, "N orders total" line, status badges, mobile cards and desktop
  table, pagination, empty and error states), without a page heading or "← Back to Shops"
  link of its own: the panel header already names the shop. Its nav status line is
  "N orders" (the total), "—" if the count failed to load, "Loading…" while it is loading.
- **Links:** `/shops/:id/orders` redirects to `/shops?shop=<id>&section=orders`, like the
  Subscription, Usage and Activity links. **Removed 2026-12-02 (Manish, decided during the
  superadmin audit): the sidebar's shop-scoped Orders item (a disabled link/greyed-out span
  with "unavailable — open a shop first" text until a shop panel was open) is gone — Orders
  is reached only via the Shops panel itself** ("View orders" in Details, or the panel's own
  section tabs once a shop is open). "View orders" in Details switches to the Orders section
  inside the open panel, without closing it.
- **Unsaved changes:** switching to Orders is a section switch, so it asks the same
  "You have unsaved changes to this shop. Leave without saving?" as the other sections.

**Superadmin Shop panel — phone layout (rs-superadmin, decided 2026-12-02, frontend-only, no backend change).** On phones all six sections (Details, Subscription, Usage, Activity, Orders, Legal) are reachable without sideways scrolling: the section nav wraps onto extra rows instead of scrolling. The footer wraps to two rows on phones (the offline/restore button full-width on top, then save status + Discard + Save below) with the full button and save-status text visible ("Unsaved changes" / "All changes saved" is no longer collapsed to a dot); from 640px up it stays one row. The status chip moves to its own row under the title and subtitle on phones; from 640px up it stays inline to the right of the title. A deleted shop now shows only the "Deleted" chip, no longer also "Online". Desktop layout is unchanged.

**Superadmin Owners list — a row opens a side panel (rs-superadmin, decided 2026-11-30;
frontend only — no backend or API change).** (Manish, 2026-11-30.) The Owners list keeps its
compact table (cards on a phone), but the row itself is now the control, as on the Shops
list: clicking it, or pressing Enter while it is focused, opens that owner in the same
right-hand side panel component the Shops list uses. This replaces the per-row "Edit shop
limit" button and its centered dialog, and the per-row "Copy ID" button; both capabilities
now live in the panel. The "Default max shops" setting stays above the list and is not part
of the panel. The panel has a single view (no section nav).

- **Header:** a close (X) button, the owner's name (else email, else user ID) as the title,
  the email as the subtitle (nothing if there is none), and a **Copy ID** button at the
  right that copies the owner's user ID.
- **Body:** a read-only summary (shop count, with the "At limit" badge when it applies, and
  the current limit, e.g. "3 (default)") above the shop-limit editor: three choices — **Use
  global default**, **Unlimited**, **Custom** (a whole number of 1 or more). Wording and
  rules are those of the old dialog: "Global default is currently N shops. This owner has M
  shops."; an invalid custom value shows "Enter a whole number of 1 or more."; a resulting
  limit below the owner's current shop count shows an amber "This is below the owner's current
  N shops. Existing shops are unaffected; only creating new shops is blocked." Saving sends
  the same request as before (`maxShops`: `null` for the default, `-1` for unlimited, or the
  number).
- **Footer:** a saved / unsaved status, **Discard** and **Save changes** (both disabled until
  something changed). Saving keeps the panel open and shows "All changes saved"; a failure
  shows the API's message and keeps what was typed. **Read-only operators**
  (`Platform.ReadOnly`) can open the panel and Copy ID, but there is no footer and the choices
  are disabled.
- **Unsaved changes:** closing the panel or opening another owner while the limit has unsaved
  edits asks "You have unsaved changes to this owner's shop limit. Leave without saving?"
  first; so do the browser's back button and closing or reloading the tab.
- **URL:** the open owner is in the address: `/owners?owner=<userId>`, so deep links and
  back / forward work. The owner is looked up in the list page that is loaded, as there is no
  owner-by-id request: a link to an owner who is not on the current page or search shows
  "Owner not found in the current list…" in the panel, with a way to close it. Opening or
  closing the panel never changes the list's search text or page. Closing returns focus to
  the row that opened the panel; while open, Tab stays inside the panel and Escape closes it.

**Superadmin Plans list — a row opens a side panel (rs-superadmin, decided 2026-11-30;
frontend only — no backend or API change).** (Manish, 2026-11-30.) The Plans list keeps its
table, but the row itself is now the control, as on the Shops and Owners lists: clicking it,
or pressing Enter while it is focused, opens that plan in the same right-hand side panel
component. This replaces the per-row "Edit" and "Pricing" links and the two standalone pages
behind them (Edit Plan, Plan Pricing); their content now lives in the panel as two sections.
"+ New Plan" and its create form stay on the list page, exactly as before; creating a plan
still just collapses the form and does not open the new plan's panel.

- **Header:** a close (X) button, the plan name as the title and its internal key (e.g.
  "pro") as the subtitle. No status pill: plans have no online / offline state.
- **Details** (status line under the nav label: **Visible** or **Hidden**): the old Edit
  Plan form unchanged — name, internal key (read-only), "Visible in plan selector", sort
  order, and the limits list (add / remove / edit rows), with the same validation. The footer
  has the saved / unsaved status, **Discard** (resets to the last saved values) and **Save
  changes**. Save does not send anything directly: it opens the same "Save plan changes?"
  confirmation as before, listing the changes in plain words with "This changes the <plan>
  plan for every restaurant subscribed to it."; Confirm sends the request, Cancel sends
  nothing, and a failure shows the API's message and keeps the edits. **Read-only operators**
  (`Platform.ReadOnly`) can open the panel, but there is no footer and the fields are
  disabled.
- **Pricing** (status line: **N of 6 configured**, counting the currencies that have a saved
  price; **Free** on the default plan): the old Plan Pricing page unchanged — one row per
  currency (EUR, AUD, USD, GBP, NZD, CAD), each with its own Edit / Save and its own
  "Save <currency> pricing?" confirmation. Free-plan rows stay locked at 0. There is no page
  heading or breadcrumb of its own (the panel header already names the plan) and no panel
  footer, because each row saves itself inline. If the pricing request fails the section
  shows "Failed to load pricing." with Retry rather than a list of empty rows.
- **Unsaved changes:** one guard covers both sections (unsaved Details edits, or any pricing
  row with unsaved edits). Closing the panel, opening another plan, switching section, and the
  browser's back button ask "You have unsaved changes to this plan. Leave without saving?"
  first; so do closing or reloading the tab. Leaving Details for Pricing after confirming
  discards the Details edits.
- **URL:** the open plan and section are in the address: `/plans?plan=<id>&section=details`
  or `section=pricing` (a missing or unknown section opens Details), so deep links and back /
  forward work. The plan is fetched by its id, not taken from the list. An unknown plan shows
  "Plan not found" in the panel, and a load failure shows "Failed to load plan" with Retry;
  both have a way back to the list. The old `/plans/:id` and `/plans/:id/pricing` links
  redirect to `/plans?plan=<id>&section=details` and `…&section=pricing`. Opening or closing
  the panel never changes the list page's own state (e.g. a half-typed new plan). Closing
  returns focus to the row that opened the panel; while open, Tab stays inside the panel and
  Escape closes it (but not while a save confirmation is open).

**Superadmin Content reports — the detail dialog becomes a side panel (rs-superadmin,
decided 2026-11-30; frontend only — no backend or API change).** (Manish, 2026-11-30.)
Clicking a report row, or pressing Enter / Space on a focused row, no longer opens a centered
dialog: it opens the same right-hand side panel component the Shops, Owners and Plans lists
use. The panel has a single view (no section nav). The content, wording and behaviour are
those of the old dialog.

- **Header:** a close (X) button, the shop name as the title, the shop slug as the subtitle,
  and the report's status badge at the right.
- **Body:** the report details (category, received, reporter, email, content link), the
  reporter's report text, the decision area (the "Record the platform's decision" form while
  undecided, else the recorded decision), and the Storefront card with the take-offline /
  bring-back-online switch. Messages ("Decision recorded.", the 409 "already decided"
  refresh, the offline confirmation) are unchanged. **Read-only operators**
  (`Platform.ReadOnly`) see everything but no Record decision or storefront switch.
- **No footer, no bottom Close button.** "Record decision" stays an inline button in the body
  because it is a one-shot submit, not a draft; the header X closes the panel.
- **No unsaved-changes warning** and no URL: the open report is plain page state, not in the
  address. Closing returns focus to the row that opened the panel; while open, Tab stays inside
  the panel and Escape closes it.

**Superadmin Content reports — the decision form explains "Actioned" and "Dismissed"
(rs-superadmin, decided 2026-12-02; frontend only — no backend or API change).**
(Manish, 2026-12-02.) The "Record the platform's decision" form gave no indication of what
either radio option means or what happens next, and the "Take storefront offline" action sat
in a separate card below with no visible link between the two.

- Under **Actioned**: "The report was justified and we acted (for example removed the content
  or took the shop offline)." Under **Dismissed**: "No breach found, nothing changes." Both are
  one-line hints, not validated input.
- Only under Actioned, a note "Taking the storefront offline is a separate action below." with
  a link-style button that scrolls the panel down to the Storefront card (no navigation, no
  state change — a pure in-panel scroll).
- The reason textarea's placeholder reads "What you checked and what you did" (a hint, not a
  default value).
- One short line above the "Record decision" button: "The decision and reason are kept in the
  audit log and visible to the restaurant." — restating the general superadmin audit rule
  (§ Superadmin intro) at the point the operator is about to create that record.
- **Already-decided reports** keep today's read-only "Recorded decision" block unchanged — none
  of the above applies once a decision exists. **Read-only operators** still see the hints (they
  are informational, not a write control) inside the fieldset that disables the actual inputs.
- No automatic action: deciding "Actioned" never itself takes the storefront offline — that
  stays a distinct, explicit second step in the Storefront card.

**Superadmin Content reports — the subtitle no longer implies shop owners can report
(rs-superadmin, decided 2026-12-02; frontend only — no backend or API change).**
(Manish, 2026-12-02.) The Content reports subtitle read "Illegal-content reports raised by
visitors and shop owners, newest first.", which wrongly implied owners can file reports. Only
the public "Report illegal content" link in the storefront footer (no account required) can
create a report; the admin app has no report function and owners cannot report through the
platform.

- The subtitle now reads "Illegal-content reports sent by visitors from a storefront's footer
  link, newest first."
- The detail panel, under the reporter's report text, now states that a report is about the
  whole storefront of the shop (the reporter may have included a link to the exact item in
  their free-text reason), so admins do not assume a report is scoped to one item or page.

**Superadmin Change requests — a row opens a side panel (rs-superadmin, decided 2026-11-30;
frontend only — no backend or API change).** (Manish, 2026-11-30.) See also "Superadmin:
Change requests page". Clicking a row in either table (or pressing Enter / Space on it)
opens a side panel for that shop's pending request(s). This replaces the per-row Approve and
Reject buttons.

- **Sections are per shop.** A **Name** section exists only if the shop has a pending name
  change, an **Address** section only if it has a pending address change. A shop with both
  shows both as tabs (status line "Pending"); a shop with one shows a single view with no
  tabs. The panel opens on the section of the row that was clicked.
- **Header:** a close (X) button and the shop's current name as the title; no subtitle.
- **Name:** current name, requested name, requested slug, "Requested By" (the person's name,
  or "Deleted account"; never the raw user ID) and "Requested At", with **Approve** and
  **Reject**. **Address:** current and requested address, requested by / at, **Approve** and
  **Reject**. These send the same four requests as before and show the same failure messages
  ("Failed to approve name change" etc., or the API's message) inside the panel, which stays
  open on failure. Both buttons are disabled while a decision is in flight.
- **Close on success:** after a successful approve or reject the panel closes itself (the
  request has left the list). **Read-only operators** (`Platform.ReadOnly`) see the details
  with no Approve / Reject.
- **No footer, no unsaved-changes warning, no URL.** Approve / Reject are immediate. Closing
  returns focus to the row that opened the panel; Tab stays inside while open, Escape closes.

**Superadmin Cover images — a card opens a side panel (rs-superadmin, decided 2026-11-30;
frontend only — no backend or API change).** (Manish, 2026-11-30.) Clicking an image card
(anywhere except a button), or pressing Enter while it is focused, opens that image in the same
right-hand side panel component the Shops, Owners and Plans lists use. The panel has a single
view (no section nav). This replaces the per-card Set as default, Rename (inline form) and Delete
buttons, which are gone: the card is now a plain clickable preview (image, name, and the
"Default" badge on the default image).

- **Header:** a close (X) button and the image name as the title; no subtitle. The "Default"
  pill sits at the right when the image is the platform default.
- **Body:** the image preview (same aspect ratio and object-cover treatment as the card, full
  width of the panel), a **Name** field (same maximum length and 1-character-minimum rule as
  before), and **Set as default** — a button on any other image, or the text "This is the
  platform default." on the default one.
- **Footer:** **Delete** on the left (same confirmation, and still disabled with the "set another
  image as the default before deleting this one" tooltip on the default image; the panel closes
  after a successful delete). On the right, the save status with **Discard** and **Save
  changes**, for the rename only. Failures (a rename, set-default or the 409 on delete) show the
  same messages as before, inside the panel, which stays open. **Read-only operators**
  (`Platform.ReadOnly`) get the preview and a disabled Name field, with no footer and no Set as
  default or Delete.
- **Unsaved changes:** a name edited but not saved warns on close (X, Escape, backdrop) and on
  leaving the page: "You have unsaved changes to this image. Leave without saving?" Set as
  default and Delete are immediate and are not drafts.
- **No URL:** the open image is plain page state, not in the address. Closing returns focus to
  the card that opened the panel; Tab stays inside while open.
- **The upload flow is unchanged.** "Add an image" (name, file picker, the crop dialog) stays
  above the grid, because uploading is not an edit of an existing image. A newly uploaded image
  just appears as a new card; it is not opened automatically (same as Plans after create). The
  "N / 50 images" count stays in the page header.

**Shop Usage page — one compact card (rs-superadmin, decided 2026-11-30, walkthrough;
frontend UX only — no backend or API change).** *Amended 2026-11-30 (t_73393cd5): this is
now the **Usage section of the Shops side panel** (`ShopUsageSection.tsx`), not a standalone
page with its own "Usage — <shop>" heading and "← All Shops" button; the card below is
unchanged, and `/shops/:id/usage` redirects to the panel (see "Superadmin Shops list — a row
opens a side panel").* The per-shop Usage view was two tall cards: a counters card (accepted-orders count,
warning-level %, last-reconciled timestamp, "Reconcile Now" button) and a separate
declines card (2×4 stat grid plus flag badges). It is now one compact card:

- Heading "Orders this month (<Month YYYY>)", the count (or count/limit), and a plain
  status line: "Taking orders · N left before ordering pauses", "Ordering paused:
  monthly limit reached", or "Taking orders · no limit" on unlimited plans.
- A small grey "Counted just now" / "Counted <timestamp>" line, or an inline error if
  the reconcile call failed (a failed reconcile never says "Counted just now"), beside
  a small "Recount" link. Recount needs write access, the same gate as before;
  read-only operators see no Recount control. The section still auto-reconciles once when
  it opens.
- Decline stats and flags are folded into the same card as one line plus badges. The
  decline-spike badge states the rule with the real count, e.g. "3 declines in 7 days
  while close to the limit", instead of the static "Decline spike near limit". The rule
  is unchanged (`src/domain/usage/rejectionStats.ts`: 3+ restaurant declines in the
  last 7 days while the usage warning level is 80% or higher); only the label changed.

**Decline watch page — flagged shops only, plain wording, phone cards (rs-superadmin,
decided 2026-11-30, walkthrough; frontend only — no backend or API change).** The
Decline watch page (`RejectionWatchPage.tsx`) now lists only shops with at least one
rejection flag by default. A small "Show all" checkbox beside the heading shows every
shop. The rejection-watch endpoint is unchanged and still returns every restaurant;
the filtering is client-side.

- When nothing needs watching the page says "No restaurant needs watching".
- The Warning % column is gone. Columns are now Restaurant, Orders this month,
  Declined (rate and count) and Why.
- "Why" is the old "Flags" column renamed. It reuses the same plain flag labels as the
  Shop Usage section's decline badges (`RejectionFlagBadges`: "High decline rate" /
  "N declines in 7 days while close to the limit"); no new wording was introduced.
- On phones the table is replaced by stacked cards (no sideways-scrolling table),
  the same pattern as the Shops and Owners list pages.

**Phone layouts for table pages (rs-superadmin, decided 2026-11-30, walkthrough;
frontend only — no backend or API change).** Below 640 px (`sm`) these pages show a
stacked block per row instead of a table, with every column and every input still
present and no sideways scrolling: Roles (Owner / Manager / Staff checkboxes per
permission), Food & Tax Lists (full-width German and English inputs, plus the tax-rate
list), Legal (sub-processors), Content reports and Shop orders (all columns, including
Received, Decision, Customer, Total and Date, which the table hides on narrow screens).
From 640 px up the tables are unchanged.

**Roles & Permissions — desktop checkboxes have accessible names (rs-superadmin, decided 2026-12-02, frontend-only, no backend change).** The desktop table's Owner/Manager/Staff checkboxes now carry the same `aria-label` pattern as the phone list (e.g. "View orders: Manager"), so screen readers and keyboard users can tell which checkbox they are on. No layout or permission-logic change.

**Plan limits — Unlimited checkbox, and Plans list shows limits on phones (rs-superadmin, decided 2026-12-02, frontend-only, no backend change).** In the superadmin Plan edit panel's Limits section, each limit row now has an "Unlimited" checkbox (same pattern already used by the shop-level limit override form) instead of requiring the operator to type the literal value `-1`. The wire value is unchanged — ticking the checkbox still sends `-1` for that limit — but the number input is disabled while the checkbox is ticked and remembers the last value the operator typed so unticking restores it. `0` remains a normal, valid limit value. A limit that already has `-1` when the panel opens renders with the checkbox already ticked. Separately, the Plans list on phones (below 640px) now shows the same Default/Visible chips and the per-plan limits (already shown in the desktop table's hidden columns) as stacked cards, instead of only Name and Key — matching the existing stacked-card pattern used by the Shops and Owners lists.

**Settings page layout (built 2026-11-26, rs-admin, t_fd82152e).** The owner
Settings screen is organised into seven sections, chosen one at a time from a
left nav (232 px on desktop; below `md` the nav becomes a horizontal scrolling
chip row above the content). The selection is kept in the URL as
`?section=<key>` (keys: `status`, `details`, `look`, `hours`, `orders`, `pay`,
`danger`), set with replace, not push; a missing or unknown key falls back to
Shop status. On desktop each nav item shows a live one-line status under its
title (the chip row shows titles only):

- **Shop status:** "Offline" / "Paused" / "Online" (the same three words as the sidebar menu).
- **Details:** "<shop name> · /<slug>".
- **Look:** "Banner on" / "Banner off".
- **Hours and closures:** "N of 7 days open".
- **Orders:** "Auto-accept" / "Auto-accept at set times" / "Manual accept", with
  " · delivery" appended when delivery is on.
- **Payments and tax:** "Stripe connected", or the real Stripe state
  ("Stripe pending" / "Stripe not connected").
- **Danger zone:** no status line; its title is in the danger colour. It is
  listed only for the owner (`canDeleteShop`).

Only the active section's cards render. Cards in each section:

1. **Shop status:** "Shop online" switch card; "Accepting orders" switch card
   (see §16 above); "Storefront link" card (real storefront URL, Copy link).
2. **Details:** "Shop details" card (slug, name with "Request name change",
   currency, time zone — all read-only); "Address" card; "QR Code" card
   (preview, storefront URL, Download PNG).
3. **Look:** Logo; Cover image (with the "Show banner" switch); Accent colour;
   Menu languages.
4. **Hours and closures:** Opening hours; Closures.
5. **Orders:** Order alerts; Automatic acceptance; Kitchen timing; Orders for
   later; Minimum order; Delivery; Dine in.
6. **Payments and tax:** Payments; Tax classes.
7. **Danger zone:** Delete shop (inline confirm: type the shop name to enable
   the red Delete button, plus Cancel).

Save model. Each card keeps its own save button, spinner and inline error, as
before. There is no page-wide "unsaved changes" bar; unsaved state is shown per
card and guarded on leaving (see "Unsaved changes" below). The switches for
Shop online and Accepting orders act immediately with no save step.
"Accepting orders" is on = accepting, off = paused, same wording as the
sidebar status chip.

Unsaved changes (rs-admin only, decided 2026-11-29; **frontend UX only — no
backend or API change**, saving itself, its calls and its success/error toasts
are unchanged):

- **Badge.** Every Settings card or field with its own Save button shows
  "Not saved yet" (German: "Noch nicht gespeichert") next to that button
  whenever its value differs from what is saved on the server. It disappears
  once saved, or if the value is edited back to the saved one.
- **Leave warning.** While any such field is unsaved, switching Settings tabs
  in-app, leaving the page by other in-app navigation, reloading, or closing
  the browser tab first asks for a stay / discard-changes confirmation.
- **Covers** every Settings section that has Save buttons: Orders (all seven
  cards), Details (Address), Look (Accent colour, Menu languages), Hours and
  closures (Opening hours, Closures).
- **Not covered** (nothing to lose, so no badge and no prompt): controls that
  save immediately on change — the shop status switches, the Logo and Cover
  image uploads, the "Show banner" switch, and the Stripe connect/disconnect
  actions. Also out of scope: loyalty voucher settings and the dish/combo
  editors, which have their own behaviour.

Unsaved changes (rs-superadmin, decided 2026-11-30; **frontend UX only — no
backend or API change**, English only):

- **Pages guarded:** Roles, Edit Plan, Plan Pricing (one guard across all
  currency rows), Food & Tax Lists and Legal. *(Edit Plan and Plan Pricing are
  now the Details and Pricing sections of the Plans side panel, with one guard
  for both; see "Superadmin Plans list — a row opens a side panel".)*
- **Save and badge.** Save is disabled until the form differs from what was
  loaded, and "Not saved yet" shows next to it while it does. Editing a value
  back to the original counts as unchanged again.
- **Leave warning.** While there are unsaved edits, reloading or closing the
  tab shows the browser's own prompt, and leaving the page in-app (sidebar,
  back button, any link) shows an in-page "Unsaved changes" dialog with Stay /
  Discard changes.
- **Confirm before save** (Roles, Edit Plan, Plan Pricing, Food & Tax Lists
  only). Save opens a dialog that lists the changes in plain words and states
  that it applies to every restaurant (or every restaurant on that plan,
  currency or country). Confirm sends the request; Cancel sends nothing. Legal
  has no confirm step.
- **Failed save.** The edits are kept. In the confirm dialog the error shows
  inside the dialog, which stays open to retry or cancel.

Tax classes card. Shown in Payments and tax. It lists the shop's active tax
classes with their rates from the country tax data. When the shop has no active
tax classes, it shows an empty-state note naming the country, with no rates
shown.

### Superadmin dashboard: attention endpoint

`GET /api/platform/dashboard/attention` — platform staff only (`requirePlatform`
at read level, so ReadOnly operators may call it; anyone else gets `FORBIDDEN`).
Read-only. It feeds the superadmin Dashboard with three cross-shop lists:

- **`nearOrderLimit`** — restaurants at or above 80% of this month's accepted-order
  limit (month in the shop's own timezone; active limit overrides count). Each row
  carries `warningLevel` 80/90/95/100. Highest level first, then name. A shop on an
  unlimited plan never appears (its level is always 0).
- **`paymentFailed`** — restaurants whose subscription is `past_due`, with
  `daysLeft` (0–7) and `graceEndsAt`. A shop stays listed after the grace period
  has run out (`daysLeft` 0, `droppedForNonPayment` true), because status stays
  `past_due` until a billing webhook changes it. Fewest days left first, then name.
- **`cardPaymentsNotReady`** — restaurants that are online — not paused by the owner and not
  taken offline by the platform (`!isShopOffline(shop)`), not just `isPaused` —
  but whose `stripe.connectOnboardingStatus` is not `complete` (`not_started`,
  `pending`, or no Stripe data → `null`). Every online shop needs Stripe (§8), so
  none are exempt; such a shop is live but cannot take orders. Sorted by name.

Deleted restaurants are excluded from all three lists.

**Known limitation.** `connectOnboardingStatus` is sticky: it is never downgraded
once it reaches `complete` (see "Stripe onboarding status has three states"). So
`cardPaymentsNotReady` cannot catch a Stripe account that becomes restricted or
disabled after it was `complete`.

**Cost.** The handler reads each container once — shops, subscriptions, usage,
plans, and the default plan — and joins them in memory. There is deliberately no
per-shop query fan-out, to keep Cosmos serverless cost down.

### Superadmin dashboard: layout and rules

Decided 2026-11-30 (Manish, walkthrough, layout B). The Dashboard has no welcome
heading and no plan or shop-total cards. It shows a "Needs your attention" list, a
"Restaurants" box and, only when needed, a "Finish your setup" box. On desktop the
attention list fills the wider left column and the other two stack in the right
column. On mobile everything is one column in the order attention list,
restaurants, setup.

**Needs your attention.** Up to nine rows, always in this order. Each row shows a
count, a fixed label, optional restaurant names, and a link:

1. **Change request waiting** — non-deleted restaurants with a pending name or
   address change (the address change wins if both are set). Names listed. Links to
   the change requests page.
2. **Documents overdue** — non-deleted restaurants whose legal-document acceptance
   (DPA, privacy notice or platform terms) is overdue, from the same per-shop legal
   summary the Shops list uses. Names listed. Links to the shops list filtered to
   Overdue.
3. **Documents due soon** — non-deleted restaurants that must still accept a legal
   document, not yet overdue (a restaurant is never in both rows). Subtext names the
   restaurants; the row label states the earliest acceptance date across them (or
   "soon" if none has a known date). Links to the shops list filtered to Open.
4. **Content report open** — content reports with status `received` only.
   Shows the oldest report's age as a subtext ("oldest waiting N days" / "oldest
   today"), red with a warning icon from 7 full days (our own response target,
   not a legal deadline). Links to content reports.
5. **Restaurants on Decline watch** — only restaurants with at least one rejection
   flag. The rejection-watch endpoint returns every restaurant, so a restaurant
   with no flags does not count. Links to the rejection watch page.
6. **Close to order limit** — the `nearOrderLimit` list, each shown with its
   accepted count against its limit. Links to the usage page of the first (most
   urgent) restaurant.
7. **Auto-paused after missed orders** — non-deleted restaurants whose orders were
   auto-paused. Names listed. Links to the shops list.
8. **Subscription payment failed** — the `paymentFailed` list, each shown with days
   left (0 shows as "0 days left"). Links to the subscription page of the first
   restaurant.
9. **Online, card payments not working** — the `cardPaymentsNotReady` list. Names
   listed. Links to the shops list.

When a row names several restaurants, the first two are shown and the rest as
"+N more".

The Shops list's legal filter is driven by the `?legal=` URL query parameter
(`all`, `open` or `overdue`; anything else means `all`), so the dashboard can link
straight to a filtered list.

**Restaurants.** Three counts over non-deleted restaurants: Online (not paused by
the owner and not taken offline by the platform), Offline (either of those), and
New in the last 30 days. The box links to the shops list.

**Finish your setup.** Lists only what is missing: no default cover image, no
support email, or incomplete legal details (platform name, operator legal name,
operator address or operator email empty). Each links to where it is fixed. The
whole box is hidden when nothing is missing, and it is not shown while its data is
still loading. A setup source that fails to load is simply not listed.

**Edge cases for the attention list:**

- A row with a count of zero is hidden.
- When every row is zero, the list says "Nothing needs your attention".
- While any source is still loading for the first time, the list shows a loading
  placeholder, never a false zero and never the all-clear message.
- A row whose source failed to load stays visible with its label and "Could not
  load". The all-clear message is never shown while any source has failed.
- Every "Open" / "View all" link on the dashboard has a minimum 32px tap target.

### Superadmin: shop-scoped page headings

Superadmin pages that belong to one restaurant (Orders, Usage, Subscription) show
the restaurant name in the page heading as "<Page> — <Shop name>", for example
"Orders — Golden Wok". While the shop name has not loaded, or failed to load, the
heading is just "<Page>". The browser tab title follows the same rule.

### Superadmin: Change requests page

One page heading, "Change requests". Below it, two compact sections, "Name" and
"Address", each with a small sub-heading. A section with pending items shows its
count ("N pending requests") above its table. A section with none shows a single
line instead of a table or empty-state box: "No name changes waiting." or "No
address changes waiting." When both are empty, the sub-headings are dropped and
the page shows one line under the heading: "No requests waiting." A failed load
shows the error message only.

*Amended 2026-11-30: the rows are the control. Clicking a row opens a side panel with the
request's details and its Approve / Reject buttons (see "Superadmin Change requests — a row
opens a side panel"); the tables no longer carry inline buttons or inline error banners. The
heading, the "N pending requests" count, and the empty-state wording above are unchanged.
Frontend only; no backend or API change.*

*Amended 2026-12-02: each section's sub-heading ("Name", "Address") and its table (or its
empty-state line) now sit together inside one bordered white card (the same `glass-card`
styling every other superadmin list page uses for its table), instead of the heading floating
directly under the page title with a separate card below it. Each row's table also gains a
trailing **Review** button that opens the same side panel as clicking the row; the row stays
clickable too (previously the only way to act on a row was clicking the blue requested-name
text, with no visible control). The combined empty state ("No requests waiting.", shown when
both sections are empty) is now inside a card as well, matching other pages' empty states,
instead of a bare line of text. Long shop and requested names wrap inside their cell instead
of overflowing. Frontend only; no backend or API change. Decided and fixed 2026-12-02 during
the autonomous superadmin audit (per-UI-fix authority already granted by Manish).*

### Superadmin: "Failed to load" error card

Every "failed to load" state in the superadmin console shows one shared error card: the
failure message ("Failed to load shops. Please try again."), an optional detail line when the
server sent one, and a **Try again** button that re-runs the query. While the retry is in
flight the button disables itself and reads "Retrying…"; when the retry succeeds the card is
replaced by the loaded content. The card is announced to screen readers (`role="alert"`).
It is used on Shops, Owners, Plans, Role permissions, Reference lists, Content reports,
Change requests (the "failed to load" line there now reads "Failed to load name change
requests", not "shops"), Decline watch, Cover image library, Legal (the identity and data
processing sections) and Platform terms, and in the shop panel's Orders, Activity and the
plan panel's Pricing sections. Inside a side panel the card sits in the section's content area,
so a failed section never closes the panel. The plan panel's non-404 "failed to load" state
uses the same card and keeps its "← Plans" button beneath it.

A 403 (no permission) always reads "You do not have access." on this card, whatever the
resource, matching every other permission-denied message in the console.

The shop panel's own "shop not found" / "failed to load this shop" card is not part of this
and is unchanged: it has its own "← All Shops" navigation and keeps its separate design.

*Added 2026-12-02 (t_bae367b6). Frontend only; no backend or API change. Decided and fixed
2026-12-02 during the autonomous superadmin audit (per-UI-fix authority already granted by
Manish).*

### Superadmin: shop owner and owner's shops

The shop panel's **Details** section has an **Owner** card, after Address: the owner's name,
their email with a **Copy** button, and an **Open owner** link that opens that owner's panel on
the Owners page. When the shop has no owner, or the owner's user account was deleted, the card
reads "No owner on record."; the console does not distinguish the two. A deleted shop that is
only available from the Shops list (not readable by id) also shows "No owner on record.", since
the name and email only come with the single-shop read.

The owner's panel has an **Owned shops** card below Shop limit: one row per shop with its name,
status chip (Online, owner-paused, offline for overdue legal documents, or locked by the
platform) and the legal chip when something is due or overdue. Each row opens that shop's panel
on the Shops page (mouse or Enter key). The list is derived from the Shops list the console has
already loaded, matched on each shop's owner id, so there is no new request or endpoint. The
first 10 shops are shown; a **Show all (n)** button beneath expands the list in place. The Shops
page has no owner filter, so "Show all" does not navigate there. An owner with no shops reads
"No shops."; a failed load shows the shared "Failed to load shops" card with **Try again**.

Both are display and navigation only, so they look the same to a read-only operator and add no
write capability. Backend side: the Shops list rows carry `ownerId`, and the single-shop read
carries `ownerName` and `ownerEmail` for superadmin callers only (null when there is no owner
record or the user was deleted).

*Added 2026-12-02 (t_844f08c6). Frontend only; backend added ShopSummaryDto.ownerId and
GetShopResultDto.ownerName/ownerEmail for superadmin callers (t_d96270b1, already on main).
Decided and fixed 2026-12-02 during the autonomous superadmin audit (per-UI-fix authority
already granted by Manish).*

### Branding

**Logo, cover image and one accent colour, with an automatic contrast check**
so nobody ships pale-yellow buttons on white. **The logo is optional** (Manish,
2026-10-01): without one, the storefront shows the shop's first two letters
("MA" for Ma Pasta) on the accent colour, and going live never requires it. Nothing more: full theming is a
website builder and every storefront becomes a support surface. The existing
four-colour branding is reduced to one.

**Built so far (2026-10-06):** cover image upload in admin → Settings (upload,
preview, remove; JPG/PNG/WebP up to 10 MB; guidance for a ~3:1 banner); the
storefront ships its own default cover instead of loading Unsplash. Resize,
re-encode and orientation on upload are done server-side for cover and dish
photos (§6). A restaurant can set and remove a logo, and set and remove a cover.

**Cover image library (2026-11-26, built):** a shop admin with `manage_shop` can
list the platform's pre-made covers (`GET /shops/{shopId}/cover-image-library`)
and pick one (`POST /shops/{shopId}/cover-image/from-library`, body
`{ libraryImageId }` — never a URL). The server copies the image and its card
variant into the shop's own branding folder and sets `branding.heroImageUrl`, with
the same old-cover cleanup and `shop.cover_image` audit entry as a direct upload.
Deleting or replacing a library image never affects a shop that already picked it,
because the shop holds its own independent copy. The library itself is managed in
superadmin (§11 "Superadmin").

**Platform default banner (2026-11-29, backend built; storefront/admin UI is a
separate frontend ticket):** a shop with no cover of its own now shows the
superadmin's chosen default (§ "Platform default cover") instead of the
storefront's built-in fallback. It applies only when a default is
configured and, publicly, the shop's "Show banner" is not off; with no platform
default the generated accent-colour block with the shop name (not a photo; see
"Generated last-resort cover" below) stays the last-resort fallback. The shop's own
uploaded or picked cover is never affected, and the default is never copied onto
the shop: it is computed at read time, so a swap by the superadmin shows
immediately. It is exposed as `branding.defaultHeroImageUrl` /
`defaultHeroCardImageUrl` (both `null` when not applicable), separate from
`heroImageUrl`, on `GET /shops/slug/{slug}` and the public shop list. The admin
`GET /shops/{shopId}` fills the same two fields whenever the shop has no own cover,
regardless of "Show banner", so Settings → Look can preview what would display.

**Admin Settings → Look UI (2026-11-29, rs-admin, t_9defe702):** the Cover
Image box in Settings → Look now always shows the exact photo guests see,
labelled "Default photo" / "Standardfoto" whenever it isn't the shop's own:
own cover → platform default (`branding.defaultHeroImageUrl`) → the
generated accent-colour block as the last resort (the former bundled photo
was replaced 2026-12-03, t_b6cdbc5a). rs-admin and rs-storefront don't share a
package, so each independently generates the same kind of block
(`src/utils/defaultCoverImage.ts` in each repo): a rect filled with the shop's
accent colour plus the shop's name as centred text, white or near-black for
contrast, built as an inline SVG `data:` URI at render time. There is no asset
file to keep in sync and no network request.
Logo and Cover Image uploads now use the same hidden-input-plus-button
pattern as dish/combo photos ("Add logo"/"Replace logo",
"Add photo"/"Replace photo") instead of the native "Choose file" control;
the underlying upload, validation and crop flow is unchanged.

**Generated last-resort cover (2026-12-03, t_b6cdbc5a):** the bundled
last-resort cover was replaced from a static stock-photo JPG with a generated
neutral colour block (the shop's accent colour, `branding.accentColor`, falling
back to the platform default `#C2410C`, plus the shop name), in both
rs-storefront and rs-admin, to remove any third-party or licensed image content
from the bundled fallback. This is unrelated to the superadmin-managed platform
library, which is a separate concern tracked separately. Both bundled files
(`rs-storefront/src/assets/default-cover.jpg` and rs-admin's copy) were deleted.
Nothing downstream changed: the precedence (own cover → platform default →
last resort), the API shape and `defaultHeroImageUrl` / `defaultHeroCardImageUrl`
are as before; only the very-last-resort visual differs.

**Logo includes name (2026-11-30, t_125a1e82):** `ShopBranding.logoIncludesName`
is an optional boolean saying the uploaded logo image already contains the
restaurant name, so the storefront top bar can skip rendering the name beside it.
Stored absent → `false` (not ticked) — the opposite of `showHero`; the effective
value is always `branding?.logoIncludesName === true`. It is set through the
`branding` object of `PATCH /shops/{shopId}` and must be a boolean. Changes are
audit-logged under `shop.update` as `branding.logoIncludesName` (`from`/`to`).
Removing or replacing the logo never touches it. It is exposed as
`branding.logoIncludesName` on `GET /shops/public`, `GET /shops/slug/{slug}` and
the admin `GET /shops/{shopId}`.

**Admin Settings → Look UI, compact rows (2026-11-30, rs-admin):** Logo, Cover
image, Accent colour and Menu languages in Settings → Look each render as one
compact row (`CompactSettingsRow`: thumbnail or swatch, title and one short
description on the left, controls on the right, wrapping under the title on
phones) instead of separate header-banded `Section` cards. The logo now saves
as soon as a file is chosen: the "Upload Logo" button is gone, the file input
runs the existing upload-URL, blob PUT and set-logo flow on change, and shows
the saved toast or the upload error. The longer cover advice (3:1, 1920 × 640
px, only the middle part visible on phones, JPG/PNG/WebP, up to 10 MB) moved
from the card description into the hint of the crop dialog; the card keeps a
one-line description. "Not saved yet" badges and the leave-warning are unchanged.
The Accent colour row's controls (hex box, sample chip and Save button) can now
wrap onto their own line below the title at `sm`+ when the card is narrow,
instead of always forcing one line and squeezing the title/description. The
Cover image row's help text is now conditional: it still reads "Your photo
stays saved if you hide the banner; the default photo shows until you add your
own" (`shops.coverImageNote`) when the shop has no own cover, but switches to
the shorter "Your photo stays saved even if you hide the banner"
(`shops.coverImageNoteOwn`, no mention of a default) once the shop has set its
own cover photo.
Cover image preview fix (2026-11-30): the preview always shows the full banner
image, uncovered, at `w-36 sm:w-44`, and its aspect ratio follows the shared
cover ratio constant (`COVER_IMAGE_RULE.aspect`) instead of a hard-coded value.

**Admin Settings → Zeiten und Schliesstage (2026-12-02, rs-admin, t_36a515a1):**
a single-day closure only needs the start date ("Datum"); the end date
("Enddatum", now labelled "(optional)") defaults to the start date when left
blank. This was already the behaviour in code and is now locked down by a
regression test (same-day closure with only "Datum" filled). The "Add closure"
button now always shows a reason when it is disabled: no date picked yet
(neutral hint `shops.closuresPickDate`), the picked date is in the past, or the
end date is before the start date (the latter two stay in red error styling).
"Default photo" (localized, `shops.coverDefaultLabel`) is now plain text next to
the row title, not drawn over the picture, and only shows when the image shown
is a platform/bundled default (never once the shop has its own cover). The
"banner switched off" pill stays as a small overlay on the preview; that
intentional indicator is unchanged.

**How banner and logo are shown (Manish, 2026-10-10, decided live in the UI;
merged to `dev` in storefront + admin, not yet pushed):**
- **Banner shape — fixed, cropped at upload** (Manish, 2026-11-30; replaces the
  2026-10-11 3:1 decision, which itself replaced the 2026-10-10 "always whole, blurred sides" rule):
  - Stored size exactly **1920 × 384 (5:1)**. The owner crops in admin before upload, in a
    crop window with a fixed 5:1 frame, zoom, keyboard moves, desktop and phone previews, and
    the centre 3:1 dimmed-outside "Visible on phones" area. Sources under 1200 × 240 refused.
    Only the cropped JPEG is uploaded.
  - The backend normalises the upload to exactly this size (§6) and refuses a
    source below the minimum (`COVER_IMAGE_WRONG_SIZE`), deleting the upload and
    keeping the old cover.
  - Storefront: 3:1 full width on phones, 5:1 from tablet width up, at most page-content
    width, picture fills the box (cropped centre). No blurred backdrop. Old covers of other
    shapes (including old 1920 × 640 covers) still fill the box, centre-cropped; no migration.
    - Implementation (frontend-engineer, 2026-11-30): the storefront's loading skeleton for the
      shop page head and the restaurant-card cover photo on the platform home page follow the same
      5:1 ratio (3:1 on phones for the hero only; the home-page card is sm+ only, no phone
      variant), all driven from one shared constant (`constants/image-shapes.ts` → `COVER_IMAGE`) so they cannot drift.
  - **Nothing is drawn over the banner** (Manish, 2026-11-30): the picture is shown exactly
    as uploaded, with no gradient, shading or overlay on top. A dark gradient on the top edge
    used to be there for contrast; it is removed because it added a visible grey band on
    light photos that was not in the owner's picture. The round logo badge does not depend on
    it — it has its own white circular backing and border.
    - Known visual effect (frontend-engineer, screenshot-verified 2026-11-30): the banner is now
      shorter on phones (centre 3:1 crop, shorter than the old centre 2:1), so the round logo badge
      overlapping its bottom edge covers a noticeably larger fraction of the visible banner height.
      Accepted, not a bug; the badge was deliberately NOT changed (out of scope, separate owner decision).
    - Logo badge resized on phones (Manish, 2026-11-30, option B of three shown in a walkthrough
      preview; frontend-engineer, screenshot-verified): below 768px the round logo badge is now
      52px (was 88px) with a 3px white ring (was 4px) and overlaps the banner by about 12px (was
      56px); shop name, address and open-status pill still follow below it as before. 768px and
      wider: unchanged (88px→112px badge via `md:h-28 md:w-28`, 4px ring, 42px overlap). Applies
      equally to an uploaded logo and to initials, and to the loading-placeholder badge in
      `SkeletonShopHead`. When the banner is switched off there is no overlap at any width (logo
      can't collide with the header). The small logo in the top nav bar is unchanged (out of scope).
- **Dish photos — same approach, 4:3** (same date and status): stored exactly
  **1200 × 900**, min source 800 × 600, cropped in the same crop window with a centre-square
  "Phone list" area; backend refuses others (`PRODUCT_IMAGE_WRONG_SIZE`). The dish popup
  shows the photo at 4:3. A combo also has an optional photo (needed only to turn it on), cropped and stored
4:3 like a dish (§6).
- **Logo when uploaded:**
  - Shown whole, bare (no border, rounding or background) and with **no name beside it** in the header.
  - Height is 48 px, or 40 px on phones.
  - Width goes up to 320 px, or 200 px on phones; a wider logo shrinks in height instead.
  - It is never shown above its own pixel size.
  - The admin preview shows it uncropped.
- **No logo:** the initials square plus the name, as before. The home-page restaurant list keeps names under logos.
- **"Show banner" switch** (merged to `dev` in backend, admin and storefront 2026-10-10, not yet pushed):
  - An on/off toggle switch (not a checkbox) in admin → Settings → Cover Image.
  - Owners can turn the banner off entirely: no picture and no stock photo, so the menu starts under the header.
  - The uploaded picture is kept for turning it back on.
  - On by default; each change is logged in Activity.

Why: [[shop-banner-display]], [[shop-logo-display]].

**Shop info block (Manish, 2026-10-10; merged to `dev` in backend + storefront, not
yet pushed):** above the legal footer on the shop page, three columns:
- **Address:** the shop's own address (not the Impressum's), with a "Route planen" button that opens Google Maps directions in a new tab.
- **Opening hours:** the shop's weekly hours, with neighbouring days grouped, "Ruhetag" for closed days, and "durchgehend geöffnet" for 00:00–00:00. Delivery's own hours get their own lines.
- **Phone:** from the Impressum, tappable on phones.
- Any piece that's missing is left out. **No embedded map.** Why: [[shop-info-footer]].


### Onboarding

Entra registration → create a restaurant (name, slug) → a **setup checklist card** on the
shop's Dashboard (rs-admin, `/shops/{shopId}/dashboard`) turning the remaining setup into visible
progress, including connecting Stripe and passing its identity checks → LIVE toggle.

**The setup checklist card (rs-admin).** A single line on the Dashboard reading "N steps
left before you can go live" (N = the open criteria from `getGoLiveStatus`), linking to the
go-live checklist page (§ above, `/shops/{shopId}/go-live`). The progress bar, grouped criteria
and "Switch shop online" button live on that page, not inline on the Dashboard.
Shown on the Dashboard to anyone who can manage the shop (`manage_shop`) whenever the shop is
currently offline and not held offline by the platform — not a one-time, lifetime-first-launch
flag: a shop taken offline again later (e.g. for a long break) sees the card again until it is
switched back on. The full checklist page also runs from Settings → Shop status when switching a
shop online directly.

Admin has no floating action button. Creating a shop, dish or category is done from
each page's own "New …" button (My Shops, Dishes, Categories).

The My Shops page explains this before the first shop exists: the empty state tells
the owner to choose New Shop, and that doing so leads into the setup checklist
(including connecting Stripe) before going live.

---

## 17. Email

All transactional mail — confirmation, acceptance with the invoice PDF, ready,
rejection, cancellation, refund with the correction invoice, loyalty vouchers,
escalations, limit warnings — sends through
**Azure Communication Services Email** from the platform's own domain, with the
restaurant's address as reply-to (display name: see below).
Provider sits behind one interface so it can be swapped without touching a
template. EU data location, no new sub-processor.

**Sending domain — a changed decision.** This section used to say "No custom
sending domains, ever" (one sending reputation to protect). That no longer holds:
**dev keeps the free Azure-managed sender address, and prod moves to our own
verified domain**, because the managed address's send limits are too low for real
traffic and a restaurant-facing product should not send from a shared Azure
address (infra ticket t_0a91aefa). Customers' own domains are still not offered —
there is one platform sender.

**Send-rate limits.** The Azure-managed dev address allows **5 emails per minute
and 10 per hour**, and that cannot be raised. A custom domain (prod) allows
**30 per minute and 100 per hour**, raisable by an Azure support request. A send
that hits the limit is capped: it retries at most once, briefly, and is given up
after a few seconds, so a rate limit never holds the order request open. The
email is lost, not queued (callers already treat a failed email as non-fatal).

**The platform email switch.** `emailEnabled` on the platform config (§11,
superadmin) is the on/off switch for order email and is **off by default**. While
it is off **no diner or restaurant order email is sent**: not confirmation,
acceptance with the invoice, ready, rejection, cancellation, refund with the
correction invoice, loyalty vouchers, escalation, auto-paused, payment-release or
refund failure, order-limit warnings, or the subscription payment-grace timer
emails. The switch is checked in exactly one place, the shared send function, so
every email type — including any added later — is covered. A skipped email is
**not queued or replayed** when the switch is later turned on: the timers that
mark something as sent (grace-warning count, escalation, auto-pause) advance
exactly as before, so switching it off silently skips and never builds a backlog.
If the setting cannot be read, email is treated as off; email never fails an
order. The customer order response carries a read-only `emailsEnabled` flag — true
only when the switch is on **and** the email transport is configured — so the
storefront only says "we emailed you" when that is true.

**Not covered by the switch:** platform-operator alert emails (Stripe key/config
failure, `platformAlert.ts`) always go out when the transport is configured,
whatever the switch is set to.

**The per-restaurant display name can't be done** (found in slice 4a): Azure
Communication Services fixes the sender name per configured sender address, not
per email. So mail arrives from the platform's fixed sender name; instead the
**subject starts with the restaurant's name**. **Diner emails** are sent with the
**restaurant's Impressum email as reply-to**, use the language the diner browsed
in and end with the restaurant's Impressum. **Staff emails** (escalation, limit
warnings) also carry the restaurant's name in the subject but are sent with **no
reply-to**. Without email configured, emails are written to the log only (kind
and order ref, never contents or addresses).

**Branding: Speiseland.** The product is branded **Speiseland**. The platform
default (`DEFAULT_PLATFORM_LEGAL_IDENTITY.platformName`) is `Speiseland`, and
the mail's sender display name is `Speiseland` (the log transport prints it as
`from: Speiseland`; on ACS the real name is set on the sender in Azure, and
`ACS_EMAIL_SENDER` itself is unchanged). Order-email subjects start with the
restaurant's name and carry no platform name. The legal operator name
("Fair Australia Pty Ltd, trading as Fair Technology") and the legal texts are
**not** changed here: they wait on the lawyer pack, t_1650265e.

---

## 18. Growth features

All per restaurant, always — platform-wide value would make Manish a clearing
house between businesses.

- **Discount codes and promotions.** Per restaurant: percentage or fixed,
  optional minimum, dates, total limit and per-email limit (default 1; counted
  per customer e-mail address), on/off;
  not editable once made. One code per order; never off the delivery fee; at
  least €0.50 always charged. On the invoice each dish keeps its menu price and
  the discount is one "Rabatt CODE" line per VAT rate. *Built 8d (2026-10-09).*
  Offer prices (a dish's lunch price) were fixed separately on 2026-10-08.
- **Checkout discount-code box: stay editable after an invalid code (decided 2026-11-28).** Typing
  a code that the server rejects shows the error ("This code is not valid." / "Dieser Code ist
  ungültig.") but leaves the input enabled so the guest can correct it and press Apply again with no
  extra step. Only a code the server actually accepts switches the box to its locked state with a
  "Remove"/"Entfernen" button to clear it. Revised 2026-11-28: editing the field after a rejected
  code immediately drops the rejected code and its error message, so the guest can either submit the
  order with no discount code, or type and apply a different one. No "Remove" button was added for
  the rejected-code case; that remains exclusive to an accepted code.
- **Discounts page UI (admin → Menu → Discounts), redesigned 2026-11-26:** full-width
  page with a filterable code table, search, and a drawer for new codes. The page
  header spans the full content width and carries a "New code" button. It is
  disabled once the shop has 50 codes, with the reason "You've reached the limit of
  50 codes."
  **Deleting a code (backend built 2026-11-30, `DELETE /api/shops/{shopId}/discount-codes/{codeId}`;
  the admin UI is a follow-up):** each code with 0 uses shows a delete action. Clicking it asks
  "Delete code {CODE}? This can't be undone." (DE: "Code {CODE} löschen? Das kann nicht rückgängig
  gemacht werden."). A used code shows only the on/off switch; the delete action is absent, with a
  short reason available (tooltip or disabled-state copy). The server is the gate, not the page: a
  used code is refused with 409 `DISCOUNT_CODE_USED`, and the permission is `manage_shop`, as for
  creating. "Used" is the same definition as the Uses column and checkout (any order carrying the
  code except one that ended REJECTED or CANCELLED without being accepted), so an unfinished order
  holding the code also blocks the delete. The count is taken fresh at delete time, not from the page
  as loaded; a code used between page load and the click is refused with that error, and an id that
  is already gone (for example deleted by someone else) gives 404. The page refreshes its list on
  either refusal. Deleting frees its slot in the 50-code limit at once, and the code text may be used
  again in a new code (which gets a new id). **Decision, open checkout:** a code deleted while a
  guest has it applied in an unfinished checkout is refused at the final order step exactly like an
  unknown code (`resolveDiscount` looks the code up in the live list); the order does not go through
  with the deleted code's discount, and the discount is not silently dropped. Loyalty vouchers are
  unaffected. Editing a code, deleting a used code and bulk delete do not exist.
  **Discount codes card:** title, a green "N active codes" count, and a right-aligned
  "N of 50 codes" count, then the helper line. Below it, status filter chips with
  live counts (All / Active / Not started / Expired or used up / Off) and a "Search
  codes" box that matches the code text (case-insensitive substring). Filter and
  search combine (AND) and run client-side over the codes already loaded.
  Codes render as a real table with columns Code, Discount, Min. order, Valid, Uses,
  Per customer, Status, On. On narrow screens the table scrolls inside the card; the
  page itself never scrolls sideways. Min. order shows "None" when zero. Valid shows
  "Always" when there is no date range, otherwise "From d" / "Until d" / "d – d".
  Uses shows "N of M" with a thin progress bar when there is a total-use limit,
  otherwise the count. Per customer shows "Unlimited" when there is no per-customer
  limit. The status badge uses the shared badge tokens: Active green, Not started
  amber, Off / Used up / Expired neutral. Rows that are neither Active nor Not
  started use the muted text colour, not reduced opacity, to keep AA contrast. Each
  On switch is labelled "Switch on/off CODE", shows a spinner while pending, and
  rolls back on error.
  If no code matches the filter and search, the table shows "No codes match this
  filter." A shop with no codes at all keeps the "No codes yet." empty state with
  its own "New code" button. The footer reads "Up to 50 codes."; at the limit it
  shows the "limit of 50 codes" line above. That is the only explanation of why
  "New code" is disabled.
  **New code** opens a right-hand drawer (a modal dialog), not an inline form. Esc,
  the close button, and Cancel close it; focus is trapped inside and returns to the
  trigger. Fields, validation and submit are unchanged: Code, Percentage / Fixed
  amount pills, value, optional minimum order (with the €0.50 minimum-charge note),
  optional first and last day, optional total uses, and uses per customer (default
  1). "Create code" and "Cancel" sit in a footer pinned to the bottom of the drawer.
  If the form has unsaved input, closing asks for confirmation before discarding.
  **Duplicate code, revised 2026-11-29:** a `DISCOUNT_CODE_EXISTS` rejection (or any other
  server refusal whose `field` is `code`) no longer shows as a corner toast. It renders inline
  under the Code input instead — "This code already exists. Choose a different one." for the
  exists case, red border, `aria-invalid`, `aria-describedby` on the message, and focus moved to
  the input — and stays until the Code field is edited. Every other rejection on this panel (the
  50-code limit, any non-field-specific error) still shows as a toast.
  **Loyalty vouchers card:** the on/off switch sits in the card header with a one-line
  status ("On, earns €X every N orders." / "Off."), and the fields are hidden while
  off. The consent note ("Vouchers are only emailed to diners who tick an unticked
  consent box at checkout — never sent without it.") is always visible, whether
  loyalty is on or off.
  No change to any validation, limit, or API behaviour — layout and copy only.
  **Switch takes effect immediately, revised 2026-11-29:** the on/off switch no longer waits
  for Save. Like the dish and discount-code switches, a click calls `PUT /shops/{shopId}/loyalty`
  straight away — with just `{ enabled: false }` to turn off, or `{ enabled: true, everyOrders,
  rewardCents, validDays }` when turning on. The switch is bound to the server value, so a failed
  request never moves it (the owner sees an error toast), and the status hint beside it can no
  longer disagree with it. Turning on first checks the three fields in the browser (the same
  2–20 orders / €1–€50 / 7–365 days ranges the server already enforces); an invalid value blocks
  the switch and shows inline under that field instead of calling the server. Save now applies
  only to the three rule values (it never sends `enabled`), and the Save button only appears
  while loyalty is running, since the fields are hidden otherwise. The server's "counting
  starts" rule (`since` set only on the off→on transition, never cleared when switched off, per
  `mergeLoyaltyRule` in `src/domain/promotion/promotions.ts`) was reviewed and is unchanged —
  this was a frontend-only fix.
- **Loyalty as emailed single-use vouchers.** No balance, no account: the
  restaurant sets a rule ("every 5th order earns €5 off"), the platform counts
  accepted orders against the customer's email, and when they qualify it emails
  an expiring single-use `L-` code. The code only reaches the real mailbox.
  **A voucher email is advertising (BGH VI ZR 225/17), so it needs consent: an
  unticked box at checkout, and only ticked orders get the email.** *Built 8d
  (2026-10-09).* Why: [[discount-codes-and-loyalty-vouchers]].
  The owner reads the issued vouchers with `GET /api/shops/{shopId}/loyalty-vouchers`,
  newest first: the code, amount, issue date, expiry date, whether it was used
  and the reference of the order that earned it — never the diner's email or
  name. Same permission as discount codes, own shop only; `page` (default 1)
  and `pageSize` (default 20, at most 100) bound the list.
  The admin Promotions page lists these under the loyalty card — code, value,
  issued date, valid-until date, used/not used/expired, and the earning order's
  reference, newest first, with an empty state — and shows that list even when
  loyalty is switched off, as long as vouchers were already issued.
- **Multi-location dashboard** for owners with several restaurants — the owner
  **Overview** after sign-in: today's takings and orders, waiting orders, and
  each restaurant's month against its own limit. Owners only. *Built 8f.* As of
  2026-11-25 (Manish's decision) `/` no longer routes to this Overview — it
  redirects to `/shops` (the shops list) — and the Overview page component is
  left unrouted at `src/pages/DashboardPage.tsx` pending a separate decision on
  deleting it.
- **Owner's order app** — a phone-shaped page for managing orders: `/phone`,
  the board one column at a time, installable to the home screen, for anyone
  who sees orders. *Built 8f.*
- **Naming: "Overview" vs "Dashboard" (decided 2026-11-23, reversed 2026-11-26).** The
  account-level `/` is no longer an Overview landing page: it redirects to `/shops`. The
  Overview page itself (still called "Overview" in its own UI, just unrouted) is currently
  reachable nowhere. The per-shop sidebar top item (`ReportsPage.tsx`) is renamed back from
  "Reports" to **"Dashboard"** and is now the shop's default landing page, routed at
  `/shops/:id/dashboard` (`/shops/:id/reports` redirects there for old bookmarks). i18n key
  `nav.dashboard` in `common.json` (already present) is used instead of `nav.reports`; the
  page's own `reports.title` locale value is now "Dashboard".
- **Per-shop sidebar order (decided 2026-11-26):** Dashboard (ungrouped, first, default landing) →
  Service: Orders → Menu: Dishes, Combos, Categories, Option groups, Discounts → Shop: Tables & QR
  codes, Legal → Business: Subscription, Staff, Activity → Settings (ungrouped, last, no group
  header — same visual pattern as Dashboard). Every sidebar item has a `lucide-react` icon. Settings'
  permission rule (`manage_shop`) is unchanged; it simply moved out of the Shop group to a trailing
  position.
- **Reports, v1 set:** daily takings, orders by hour, top dishes, collection vs
  delivery vs dine-in split, month-to-date orders against the limit, VAT per
  rate, CSV. "Professional but not everything." An order counts on the day it
  was accepted (restaurant's time zone); a refund on the day it was made; VAT
  per rate matches the invoices and correction invoices to the cent. Owners
  and managers (`view_reports`), never staff. **One consolidated report, not
  five** (confirmed 2026-11-16): the audit's five separate reports were
  deliberately merged into this one report plus the owner Overview — they read
  from the same order data and an owner who wants takings, top dishes and VAT
  wants them together. Splitting them again needs a reason from a real owner.
  *Built 8f (2026-10-09,
  code-tested and pushed; browser checks pending).* Why:
  [[sales-reports-and-owner-overview]].
- **Invalid date range (decided 2026-11-28, TC-18).** When the From/To range is
  invalid (From after To, or more than 92 days), the Dashboard keeps showing the
  previous selection's figures but dims them, and disables the CSV download
  button; both return to full strength once the range is valid again. Applies
  identically in German and English.
- **Gross label on the Dashboard (decided 2026-11-28).** The Dashboard used to
  call two different figures "Umsatz" / "Sales": the line under the stat tiles and
  the per-day rows (sales *before* refunds, i18n key `reports.gross`), and the
  "VAT by rate" table's per-rate gross column plus its CSV columns (sales *after*
  refunds). Both numbers were correct; the shared label was not. The per-rate
  column is now headed **"Brutto nach Erstattungen"** / **"Gross after refunds"**
  (new key `reports.grossAfterRefunds`), and the per-rate CSV headers
  (`reports.csvGrossAt`, same key, new text: that wording with the rate appended)
  follow. `reports.gross` is unchanged and still labels the tiles line and the
  per-day rows. Label only; no figures changed.
- **Top dishes are before refunds (decided 2026-11-28).** Each dish's sold
  quantity and amount in "Top dishes" are deliberately **before refunds**: a
  fully refunded dish still counts as sold. Example: a fully refunded item still
  shows as sold 1, with its full gross amount. The Dashboard now shows a note
  under the "Top dishes" heading, "Before refunds" / "Vor Erstattungen" (new key
  `reports.topDishesBeforeRefunds`). Label only; no figures changed.

---

## 19. Design

A **small shared design system, formalised from what already exists** — the
admin app has a real Tailwind setup worth keeping. Approach: **hybrid** — build
the storefront menu, the checkout and the kitchen order list first, because
they carry the three hardest constraints; freeze what emerged into tokens
(colours, spacing scale, type sizes, radius, shadow) and roughly twenty
components (button, input, dropdown, dialog, table, toast, empty state,
skeleton, error banner); then every further screen is assembled from those.

The kitchen tablet is a real design constraint: glanceable at arm's length,
big touch targets, readable with greasy hands and bad lighting. Those rules
live in the shared components, not in a note everyone forgets by screen twelve.

Price inputs (`CurrencyInput`) accept paste as well as digit-by-digit typing:
pasted text is read as a price when it is an optional sign, digits, and at most
one `.` or `,` decimal separator followed by 1–2 digits (both `9,50` and `9.50`
parse as the same value); anything else leaves the field unchanged. This matches
how a price copied from a till or a spreadsheet is written in either German or
English convention.

Tailwind 4 is already in use in all four apps. The React-hooks lint plugin is at
7.x in admin and superadmin; the storefront stays on 5.x until this design pass,
because 7.x's compiler rules would fail its current clean lint gate.

Both the admin app (`rs-admin`) and the storefront (`rs-storefront`) use
self-hosted Roboto (via `@fontsource/roboto`) for all text, page titles included.
Titles were previously set in Fraunces Variable in both apps; both have now moved
to Roboto throughout, so there is no remaining visual distinction between the two
on fonts. No third-party font requests are made: the font files are bundled by Vite
and served from each app's own origin, so each app's CSP `font-src 'self' data:`
is unaffected.

---

## 20. Infrastructure

- **Separate Entra tenant** (EU data location) and **separate Stripe platform
  account** from copyshop — identity and money are the two things hard to
  unpick later.

  **Separate account, not a separate company.** Both products belong to the one
  registered entity, and Stripe supports exactly this through **Legal Entity
  Sharing**: a second account created under the same login, sharing the one
  verified entity, grouped with copyshop under a Stripe **Organization**. The
  reason it must be a second *account* rather than a second sandbox is Connect —
  a Connect platform's branding, connected businesses, payouts and risk exposure
  are all per account, so one account means both products share all four.

  ✅ The Entra tenant exists: `restaurantorderingdev.onmicrosoft.com`
  (`47342614-e039-456f-9fa5-9a4754e16ae5`), data location Europe, with its own
  app registrations and sign-up flow. The
  step-by-step for creating the equivalent production tenant is
  `infra/PROD-SIGNIN-GUIDE.md`.

  ✅ **Tenant-wide admin consent is a required tenant-setup step.** Each
  customer-facing app registration (admin, superadmin — and the storefront if it
  gets its own registration) needs Microsoft Graph delegated `openid` +
  `offline_access` with admin consent granted once per tenant (Entra ID → App
  registrations → the app → API permissions → Grant admin consent, or
  `az ad app permission admin-consent --id <appId>`). Without it every newly
  registered owner/operator hits an interstitial "Permissions requested … This
  application is not published by Microsoft" screen on first sign-up. Done for
  the dev tenant on 2026-11-28 for `restaurant-ordering-system-admin-dev` and
  `restaurant-ordering-system-superadmin-dev`; it **must be repeated for the
  production tenant's equivalent app registrations when production sign-in is
  set up** (no production tenant exists yet).

  ⛔ The product has its own Stripe **test** sandbox (since 2026-10-06), but its
  own **live** account is not yet set up. No real payment can be taken until it
  is. The backend's Stripe library is on **major 23** (since 2026-11-15, tested
  against the dev sandbox); it is no longer held at 20. The storefront's Stripe
  packages follow the backend's bump, never precede it.
- **Same Azure subscription, its own resource group**, EU region.
- **The dev environment was recreated in `westeurope`** on 2026-09-23 under
  `restaurant-ordering-*` names, replacing one that sat in `australiaeast` and
  `eastasia`. Three Static Web Apps and a Flex Consumption Functions app, all
  deployed by GitHub Actions using stable secret names.
- **`infra/main.bicep`** in the backend repo describes one environment, so a
  second is one command; it is parameterised (function app, storage and Cosmos
  names, backup tier, log workspace, blob soft-delete, GitHub federated
  credential) and production has its own parameter file with no secrets. The old
  `australiaeast`/`eastasia` resource groups still exist and are Manish's to
  delete.
- **Dev data was wiped and reseeded for Germany** (currency EUR, Europe/Berlin);
  the dependency upgrade was ticket zero, before any feature work.

### Production environment (decided 2026-11-10; nothing created yet)

**Provisioning route decided 2026-12-02: `infra/main.bicep` + `infra/main.prod.bicepparam`
(Bicep), not the manual `az` route in `docs/prod-runbook.md` (superseded).** See
`infra/PROD-RUNBOOK.md` for the ordered deployment runbook.
Nothing on the production path counts as "done" without recorded evidence — see
`infra/PROD-RUNBOOK.md` §11 "Go-live evidence" for the table and the confidence ladder.

Production mirrors dev one-for-one (same resource types and SKUs), with these
deliberate differences:

- **Region: Germany West Central** for compute, data and telemetry — a German
  product holding diners' personal data as processor for German restaurants. Dev
  stays in West Europe. Static Web Apps are in West Europe because the service
  is not offered in Germany West Central; they serve only static bundles and hold
  no diner data. All data, including backups, stays in the one region, which
  keeps the data-residency statement simple.
- **Own identities everywhere.** Its own deploy identity (a user-assigned managed
  identity with GitHub federated credentials for the `production` environment
  only, least-privilege on the prod app alone — never a second credential on the
  dev identity), its own workforce app registrations (§11), and its own
  customer-auth app registration, never dev's client id, because the API checks
  issuer and audience. **Resolved (Manish, 2026-12-02): production's
  customer-auth (External ID) tenant is separate from dev** (EU data location,
  product name "Speiseland") — sharing would put real owners next to test
  accounts and let a dev-tenant mistake hit prod sign-in. Creation, app
  registrations and the admin consent that must be repeated for it:
  `infra/PROD-SIGNIN-GUIDE.md`. **Resolved (Claude, 2026-12-04, under standing
  production go-ahead): production's workforce (superadmin) tenant is the SAME
  tenant as dev** — only two new app registrations are required (an API app with its own client
  id and app roles, and a browser app; the same two-app shape dev has), never a
  second workforce tenant. The API's issuer/audience check
  (`trustedIssuers.ts`) authenticates on BOTH the tenant's issuer URL and the
  token's audience (client id); a dev superadmin token carries the dev client id
  as `aud` and is rejected by production because `WORKFORCE_API_CLIENT_ID`
  differs, even though the issuer (tenant) is identical. A second workforce
  tenant would only add directory/MFA overhead for a one-person operator team.
  See `infra/PROD-SIGNIN-GUIDE.md` §C for the decided route.
- **The database starts empty and the dev seed never runs against it** (the seed
  wipes containers and refuses any non-dev account). Before the first restaurant
  signs up, an operator provisions through the superadmin console: the three
  plans (§9), their euro pricing with the live Stripe price ids, the German
  reference lists saved once (so a future rate change is an attributed edit, not
  a deploy), the platform legal identity (without it no restaurant can go live),
  and a review of role permissions. Plans created this way get new ids; nothing
  may depend on dev's plan ids.
- **Payments:** live Stripe with a restricted key only (§8), two webhook
  endpoints (connected-account events and platform events) each with its own
  signing secret — mixing them up rejects every webhook, so a non-2xx-on-webhook
  alert exists in production.
- **Monitoring alerts:** prod must carry four Azure Monitor scheduled-query rules,
  all severity 1, `PT5M`/`PT5M`, firing on count `> 0` — non-2xx on
  `/api/webhooks/*`, Stripe credential failure (`kind=permission_or_config`),
  order-intake 5xx, and paid-without-order. The payloads live in `infra/alerts/`
  and are applied and read back with `scripts/alerts/apply-alerts.sh prod`. Every
  query filters on `cloud_RoleName == 'restaurant-ordering-system'`, which must
  equal the app name or the rule can never fire. Prod's Stripe rule matches the
  greppable `[stripe:failure] … kind=permission_or_config` line (the form dev
  already deploys, plus the role filter), not the app's own `[alert:platform]
  kind=stripe_permission_or_config` line. `ag-restaurant-prod-webhooks`
  (one email receiver) must exist first, because ARM rejects a rule pointing at
  a missing action group.
- **Hardening dev lacks:** HTTPS-only function app, 30-day blob soft-delete,
  Cosmos delete lock (`CanNotDelete`, implemented in `infra/main.bicep` for
  `env=='prod'`, see `infra/README.md`), Cosmos TLS 1.2, no localhost CORS origin.
- **Backups:** Cosmos **continuous 30-day point-in-time restore** (not periodic —
  periodic could lose up to four hours of orders), restored only into a new
  account, with a restore drill once after go-live and quarterly after. App
  settings are not backed up by Azure; their values live in the vault. This is
  not the eight-year invoice archive (§10) — that copy now exists separately:
  the daily `archiveTimer` Function exports `orders` + `invoices` to the private
  `records-archive` container (timestamped JSONL + manifest, verified against
  the manifest's SHA-256 checksums after upload), using the deployment
  identity's Cosmos data read and blob write. Still open: the 2922-day retention
  policy is unlocked. The Cosmos point-in-time restore drill **was run on
  2026-11-15** against the dev account `restaurant-ordering-system-db-dev`
  (continuous / `Continuous30Days`, serverless, West Europe): `az cosmosdb
  restore` into a temp account at `2026-11-15T08:25:00Z` finished `Succeeded`
  (`restoreMode: PointInTime`, whole command ≈19 min), and the restored data
  matched the source as of that timestamp — 527 documents across the 14 declared
  containers (plus an empty undeclared `items`), with the only source-side
  differences being documents written after 08:25Z. The temp account was deleted
  afterwards (`ResourceNotFound` confirmed) and the source account left
  untouched. Still owed: the same drill on the **production** account once it
  exists (only dev exists today).
- **Email:** without Azure Communication Services configured, order emails and
  invoice PDFs are only logged, never sent, and diners would receive nothing.
  Going live with real email is an explicit go-live decision, with the sending
  domain authenticated (SPF, DKIM, DMARC).
- **Email resources:** `infra/main.bicep` provisions `Microsoft.Communication/emailServices`,
  `.../emailServices/domains` and `Microsoft.Communication/communicationServices`
  (data location Europe) and sets `EMAIL_TRANSPORT`, `ACS_EMAIL_SENDER` and
  `ACS_EMAIL_CONNECTION_STRING` itself. Dev uses the Azure-managed domain
  (auto-verified, free, rate-limited to 5/min and 10/hour). Prod uses a
  customer-managed domain named by `prodEmailDomainName`, and stays on
  `EMAIL_TRANSPORT=log` until `enableAcsEmail` is set after DNS verification;
  once verified it allows 30/min and 100/hour, raisable by support request.
- **Idle cost is not zero:** the three timers (orders every minute, checkout
  reconciliation every two minutes, subscriptions hourly) bill a few dollars a
  month per environment and grow with the number of shops.
- **Secrets** are never echoed, logged, committed or kept in local settings; the
  function app's settings are written with output suppressed, and the platform
  secret for staff tokens is generated fresh per environment (changing it signs
  out every staff login).

### Release pipeline

**There is no `dev` branch in any of the four repos** (flow corrected
2026-11-15, card `t_0ba138d2`; `dev` removed 2026-11-19, card `t_3d37bfe7`).
`main` is the only integration branch in every repo, and a `main` push drives
both the dev deploy and the artifact `promote.yml` promotes:

- **`rs-backend` — `main` → dev environment → promote, same as the front-ends.**
  There is **no `dev` branch** on `origin`; `main` is the only integration
  branch. A `main` push builds, tests and deploys the dev Function App, and that
  same `main` run is the artifact `promote.yml` promotes to production.
- **`rs-admin`, `rs-superadmin`, `rs-storefront` — `main` → dev environment →
  promote.** There is no `dev` branch in these repos; `main` is their only
  integration branch. `azure-static-web-apps.yml` triggers on `push` and
  `pull_request` for `main` only and deploys that build to the dev Static Web
  App; `promote.yml` takes a successful `main` run of that workflow
  (`workflow_run`, `branches: [main]`) and rebuilds the commit for production
  behind the `production` environment's reviewer. The front-ends have no
  separate pre-`main` integration branch, and none is planned: `main` already
  deploys to the dev environment, so a second branch would add no safety.

For `rs-backend`, production receives the **same artifact dev built and tested**
for that commit (artifacts are kept 90 days, so an older commit cannot be
promoted — push a fresh one through dev). Promotion waits for the `production`
environment's required reviewer.
It **fails closed**: production reads its identity or deployment token
from a secret name that exists only on the production environment (the backend's
`AZURE_CLIENT_ID_PROD`, each front-end's deployment token), because GitHub falls
back to a repo-level secret of the same name and a same-name secret would
silently deploy as dev. Rollback after real data exists is re-promoting the
previous tag; **production is never torn down once it holds data**, since
deleting the Cosmos account destroys its continuous backups.

**All three front-ends build once.** rs-storefront, rs-admin and rs-superadmin build
with no `VITE_*` values baked in: the app reads its settings at
start from `/config.json` (fetched with `cache: 'no-store'`), and every
environment (dev, preview, production) gets its own `config.json` written at
**deploy** time from that environment's GitHub variables. The variable names are
unchanged (storefront: `VITE_API_BASE_URL`, `VITE_STRIPE_PUBLIC_KEY`; admin: the
four `VITE_MSAL_*`, `VITE_API_BASE_URL`, `VITE_SHOP_BASE_URL`,
`VITE_STRIPE_PUBLISHABLE_KEY`; superadmin: the five `VITE_MSAL_*` including the
optional `VITE_MSAL_AUTHORITY`, and `VITE_API_BASE_URL`); only the file's own keys drop the prefix.
Production never rebuilds any of them: its promote job
downloads the exact `dist-<sha>` artifact the dev run already tested, writes
production's `config.json`, checks that file (non-empty, `https://`, no
`-dev`/`localhost`, `pk_live_*` where a Stripe key exists), and deploys. A variable not read into
`config.json` becomes an empty string, which the app's own "Configuration error:
missing X" guard catches; it is not a silent `undefined`. The rs-admin promote
guard additionally fails if production's MSAL tenant or client id equals the
dev environment's (compared against repo variables `DEV_MSAL_TENANT_ID` /
`DEV_MSAL_CLIENT_ID`, because a production-environment job cannot read dev's
variables). The rs-superadmin guard compares only the client id (`DEV_MSAL_CLIENT_ID`):
the workforce tenant is shared with dev (§20). Its `MSAL_AUTHORITY` is required and must
start with `https://login.microsoftonline.com/`.

The dev build also guards container creation: `npm test` fails if
`infra/main.bicep` gains a Cosmos container that is not yet recorded in
`infra/live-containers.json`, so a container cannot reach a deploy before
someone has created it by hand. See `infra/README.md` ("Adding a container:
container first, always") for the procedure.

### Dev-only test-clock routes

The backend exposes `POST /platform/test-clock/...` routes that advance the
platform clock in tests. They are registered **only** when the
`ENABLE_TEST_CLOCK_ROUTES` setting is `true`, so they never exist in production.

### Observability

No failure path is silent: every internal-error response and every swallowed
failure logs a line naming the handler or service, and a missing-configuration
failure logs the names of the missing settings, never their values.

---

## 21. Build order

Full design agreed up front; shipped in sequence. Ma Pasta is already trading,
so the first real order is a real diner, not a friend testing — the legal pack
therefore ships before the switch.

**Working order from 2026-10-07 (Manish: finish dev first):** 7 → 8 → 5a →
notice-and-action mini-slice → 6 → 9. Slice numbers below are unchanged.

1. **Foundation** — dependency upgrade; wipe and reseed; order-model reshape
   (lifecycle + fulfilment mode + payment state as its own field); usage
   counter flipped from products to orders; local staff accounts and fixed
   roles; permanent audit log; customer accounts removed; single accent colour.
2. **Menu** — per-language content; allergen, additive and tax-class lists; tax
   class on category; dietary tags; prep time. Ma Pasta's real menu typed in.
3. **Legal pack** — DPA at signup; Impressum generator; terms and withdrawal
   with guidance; privacy notice; seller statement; retention and export.
   **Built and merged into `dev` 2026-10-02**, except automatic retention
   clean-up (→ 5a; it concerns a restaurant leaving, not a cancelled
   subscription), notice-and-action (→ mini-slice before 6), and the
   platform's own owner privacy policy and terms (→ 5a).
4. **One full collection order, end to end** — mode selection; basket
   revalidation; card and cash; order intake with accept/reject, alarm,
   wake-lock, escalation and auto-reject; confirmation email with invoice
   snapshot and PDF; customer cancel-until-accepted; refunds. **Split in two
   (Manish, 2026-10-02)**, because cash needs no Stripe and no new database
   container while card can't be tested properly before the product's own
   Stripe account exists:
   - **4a — cash collection order with kitchen intake.** Mode selection
     (collection only until slice 5), basket revalidation, VAT per line,
     opening-hours enforcement, idempotent cash placement stamped with the
     terms/withdrawal revisions, intake screen (accept/decline/ready/handed
     over, alarm, wake-lock, 10 s polling), 3-min escalation and auto-decline
     timers, diner order page with cancel, six transactional emails, euro
     prices. **Done (2026-10-02): merged into `dev`, deployed, and all 14
     browser checks passed on dev**, including the Azure-only timers,
     customer erasure on the real database, and the superadmin activity filter. Plan: `plans/handoff-slice-4a-cash-collection-order.md`.
     Why it works the way it does: [[order-intake-design]].
   - **4b — card payments, refunds, invoices.** Un-parked 2026-10-03 when
     Manish decided every order is paid online. Pay-in-person deleted; card
     (with Apple Pay and Google Pay) reserved at checkout, taken on accept,
     released on decline, cancel or timeout; the auto-accept switch, on by
     default; our own §14 invoices numbered `R-YYYY-NNNNN`, with a
     Stornorechnung or Rechnungskorrektur for every refund; refunds by ticked
     items or by a free amount; the optional billing address (required over
     €250); a private tax number with a go-live check. **Built, merged into
     `dev` and deployed in all four repos (2026-10-06).** Stripe moved to the
     product's own test sandbox, Ma Pasta connected, and the local backend
     check passed. **Done 2026-10-06: merged, deployed, browser checks passed**
     — the money flow, invoices, refunds, 3-D Secure, the superadmin
     permission row and activity log, the data export, and Stripe's own
     statuses (held, then taken on accept or released on decline) all checked
     on dev; three bugs found were fixed the same day. Go-live checklist check
     waived (direct toggle; backend tests cover the gate). Plan:
     `plans/archive/handoff-slice-4b-card-payments.md` (version
     4, read with `-v3.md`). Why: [[every-order-paid-online]],
     [[card-reserved-until-accepted]], [[own-invoices-not-stripe-invoicing]],
     [[restaurant-invoice-legal-basics]].
5. **Tables and QR codes.** **Done 2026-10-07: merged into `dev` in all four
   repos, deployed, code tests passed, and all 12 browser checks passed**
   (run on local apps against the dev database; check 10 confirmed from the
   audit data). Free-text table in `?t=`, no table list, QR PNG and A6 cards
   generated in admin, one Dine in switch (off by default; left off for Ma
   Pasta), the table on the kitchen board, history, emails and diner page.
   Table orders are paid online like every other order (§8). Plan:
   `plans/archive/handoff-slice-5-tables-qr-v3.md` (build log
   `plans/archive/handoff-slice-5-build.md`). Why: [[order-intake-design]].
5a. **Production readiness** (added 2026-10-01; numbered 5a so later slice
   numbers referenced elsewhere don't shift). Must be done before slice 6.
   **Postponed by Manish 2026-10-07: dev is completed first** — slices 7 and 8
   are built and tested on dev, then 5a, then 6. Numbers are kept so references
   elsewhere don't break. Cost accepted: Ma Pasta goes live later and the first
   production release is bigger. Settle the product name and domain early anyway
   — the Entra tenant, email domain and Stripe live checks wait on them.
   - **Production Azure environment** — a second environment from the existing
     one-command Bicep setup, separate from dev, with its own database, storage
     and Function App.
   - **Backend settings** — `STAFF_JWT_SECRET` set, Function App on Node 22, all
     secrets in app settings / Key Vault, none in code.
   - **Production Entra tenant** — once the product has a name (TODO).
   - **Own Stripe account** in live mode for this product (TODO), webhooks
     pointed at production. (Dev already has its own test sandbox, separate
     from copyshop's, since 2026-10-06.)
   - **Branches and deploys** (Manish, 2026-10-01; flow corrected 2026-11-15,
     card `t_0ba138d2`; `dev` branch removed 2026-11-19, card `t_3d37bfe7`) —
     `main` is the only integration branch in **all four repos** and deploys to
     production via `promote.yml` (still to be enabled here). There is **no
     `dev` branch anywhere**: a `main` push deploys the dev environment (the dev
     Function App for the backend, the dev Static Web App for the three
     front-ends) and that same `main` run is what `promote.yml` can promote. See
     §20 "Release pipeline".
     No hand-deploys. No separate `test` branch for now.
   - **Error monitoring and alerts** — backend failures (especially order
     intake and payment webhooks) alert Manish before a restaurant notices.
   - **Backups with a tested restore** — orders and invoice snapshots are
     records restaurants must keep; a restore is practised once, not assumed.
   - **Email delivery** — the platform's one sending domain authenticated
     (SPF, DKIM, DMARC) so confirmations land in inboxes, not spam.
   - **Real-kitchen test** — order alarm, wake-lock, escalation and auto-reject
     checked on an actual tablet, including a dropped connection.
6. **Point Ma Pasta's Shop button at `<domain>/mapasta`; flip LIVE when
   intended.** Requires the domain (§14).
7. **Subscription behaviour** — warnings, hard stop, instant upgrade, downgrade
   rules, failed-payment drop. Until then Ma Pasta's plan is set by hand.
   **Planned 2026-10-07**, split 7a (limits, warnings, hard stop, overrides,
   staff cap, decline watch) → 7b (billing: upgrades, downgrades, failed-payment
   grace, webhook fixes). 7c (owner test orders not counting) **dropped by Manish
   2026-10-07** — test orders count like any other.
   **7a done 2026-10-07: merged into `dev` in all four repos, local browser
   checks 1–7 passed;** deployed email check (8) still to do. Product defaults
   1–16 confirmed by Manish 2026-10-07. Plan:
   `plans/handoff-slice-7-subscriptions.md`; start from
   `plans/handoff-slice-7-start.md`.
8. **Delivery zones**, scheduled orders, capacity caps, auto-accept windows,
   busy mode, combos, promotions, loyalty vouchers, reports, multi-location
   dashboard, owner's order app. **Planned 2026-10-08, split into six
   sub-slices** (plan: `plans/handoff-slice-8.md`):
   - **8a** busy mode, auto-accept hours, kitchen timing — **built 2026-10-08**:
     merged into `dev` locally in backend, admin and superadmin, code-tester
     PASS, local browser checks 1–5 passed. **Pushed by Manish 2026-10-08** in
     all repos and deployed to dev. Optional deployed check D1 (auto-accept by hours on a real card
     order) still open.
   - **8b** delivery — **built 2026-10-09**: postcode zones with their own fee
     and minimum, the fee as its own invoice line at its own Delivery class
     (19 %), delivery address and phone for all order staff, "Out for delivery"
     → "Delivered" on the board.
     Merged into `dev` (backend `86acb0f`, storefront `9f9d6f1`, admin
     `ae7731b`, superadmin `c8e11cb`), code-tester PASS, **pushed by Manish
     2026-10-09** in all four repos and deployed to dev. Deployed checks D1–D3
     passed on Ma Pasta (order 5XA-BGN, invoice R-2026-00019). Not yet seen:
     the diner's "On its way" page, the "ist unterwegs" email, and the
     superadmin activity details (TODO). Delivery is off again for Ma Pasta.
     Plan: `plans/handoff-slice-8b-delivery.md`.
   - **8c** scheduled orders — **done 2026-10-09: built, pushed, deployed to
     dev and browser-checked** (backend `f7e720c`, storefront `e4e1649` +
     fix `ee43a6b`, admin `159f4d7`). Up to 4 days ahead, collection and
     delivery only, "Accept orders for later" off by default. The paid checks
     were redone inside 8d's paid checks after the first run failed (the Mac
     slept). Capacity caps split out to 8c-2. Plan:
     `plans/handoff-slice-8c-scheduled.md`. Why: [[scheduled-orders]].
   - **8d** discount codes and loyalty vouchers — **done 2026-10-09: built,
     pushed, deployed to dev and browser-checked** (backend `1b25df6`, admin
     `1d9af1f`, storefront `3f4d7c2`, superadmin `a63b04b`). Loyalty email
     only with the unticked consent box at checkout. **Not yet verified:** the
     invoice and correction-invoice PDFs with discount lines, the voucher
     email's text, and an API-level check that no extra personal data is sent
     (TODO). (Offer prices were pulled out and fixed on their own — done
     2026-10-08, pushed and deployed 2026-10-09.) Plan:
     `plans/handoff-slice-8d-discounts.md`. Why:
     [[discount-codes-and-loyalty-vouchers]].
   - **8c-2** capacity caps ("most orders per 15 minutes") — **built,
     code-tested and pushed 2026-10-09** (backend `84ae1c0`, admin `e0cf0c1`;
     storefront and superadmin unchanged). Orders for now count but are never
     refused (default 18, option c). ⚠️ **Browser checks pending.** Plan:
     `plans/handoff-slice-8c2-capacity.md`. Why: [[slot-capacity-caps]].
   - **8e** combos — **built, code-tested and pushed 2026-10-09** (backend
     `5aed027`, storefront `b765211`, admin `958a464`, superadmin `1b4334d`).
     One invoice line per dish; an item refund always takes the whole combo;
     BMF 30 % drinks option for German restaurants, off by default. ⚠️
     **Browser checks pending.** Plan: `plans/handoff-slice-8e-combos.md`.
     Why: [[combo-pricing-and-refunds]].
   - **8f** reports, owner overview, phone view — **built, code-tested and
     pushed 2026-10-09** (backend `31aa7ed`, admin `9061141`, superadmin
     `6008f51`; storefront unchanged). `view_reports` for owners and managers
     (on by default), never staff; billing stays one subscription per
     restaurant. ⚠️ **Browser checks pending.** Plan:
     `plans/handoff-slice-8f-reports.md`. Why:
     [[sales-reports-and-owner-overview]].

   **Next after slice 8:** 5a (production readiness), then 6 (go live). Start
   from `plans/handoff-after-slice-8.md`.
9. ~~**Embed widget**~~ — **out of scope for now** (Manish, 2026-10-09); a topic
   for future discussion. Reasons and trade-offs in §22.

**Start with the order model.** Everything in intake, scheduling, tax-by-mode
and reporting hangs off it, and every day it waits is another feature built
against the wrong shape.

---

## 22. Explicitly out of scope

Everything ruled out during the design interview of 2026-08-26/27 and later,
with the reason, so a parked idea is never thought through twice. If one comes
back, read the reason first — it usually still applies, and where it doesn't, the
reason says exactly what changed. **Later** = deliberately not in the first
releases and the design already accommodates it. **Never** = actively rejected;
bringing it back means undoing a decision something else depends on.

### Never — rejected on principle

- **Platform-wide customer accounts** (cross-restaurant order history). It would
  make Manish a data *controller* of diners' data, with his own privacy policy,
  erasure duties and liability, while he is in Australia with no EU
  establishment and wants to be processor only. Bringing it back is a legal
  decision (controller status, an EU-facing privacy policy, direct regulatory
  exposure), not a feature decision.
- **Customer accounts of any kind.** Guest checkout only; it removes passwords,
  resets, lockouts, account pages and a category of stored personal data. Order
  status and receipts reach the diner through the secret token link in their
  email; "remember my details" is browser-local; reordering is from a link in a
  past email; loyalty is emailed single-use vouchers, not a balance.
- **Platform-wide loyalty points** (earn at one restaurant, spend at another).
  Settling value between two businesses makes the platform a clearing house,
  breaking the rule that no customer money touches it. Loyalty is per
  restaurant, always.
- **Cross-restaurant shopping carts.** One payment split across Stripe accounts
  makes the platform a money transmitter. One restaurant per cart.
- **Custom sending domain for email.** One sending reputation to protect instead
  of hundreds, and restaurants that cannot configure DNS would never find out
  their confirmations were failing silently (§17).
- **Editing an order after it is placed.** It means recalculating totals,
  adjusting the payment and re-issuing the receipt for a diner who picked the
  wrong dish; cancellation until acceptance covers the real need (§7).
- **Dine-in "pay at the till" and running tabs.** A tab across orders, one bill,
  split payments — and probably German cash-register law (the certified security
  element and its record-keeping) once the platform records a dine-in sale.
  Table ordering is pay now, table attached (§3).
- **Tips / digital tipping.** A tip at checkout lands in the restaurant's account
  as business income rather than the tax-free cash gratuity an employee gets
  directly, and passing it to staff means payroll. A tax question shipped on for
  everybody becomes the platform's support burden.
- **Search-engine indexing and SEO features.** Storefronts carry `noindex`, no
  structured data, no per-restaurant switch: the storefront is a destination for
  people following the restaurant's own link and must not compete with its own
  website. Kept anyway, not as SEO: page title and link-preview card (§16).
- **Custom domains for storefronts.** Per-tenant DNS verification, certificates
  and routing for a cosmetic gain; the embed widget (below) would solve the same
  "look like my site" need better.
- **Hardware and adjacent products:** POS/till, self-order kiosks, digital menu
  boards, drive-thru, branded per-restaurant customer apps, driver apps with live
  tracking and route planning — each a hardware business in a software coat that
  would double the support burden for one customer segment.
- **Cash / pay-in-person.** Built 2026-10-02 and deliberately deleted 2026-10-05
  (§8); not a gap.
- **A second owner per restaurant** (§11).

### Later — designed for, not yet built

- **Embedded ordering widget** (a snippet for the restaurant's own website). Out
  of scope for now (Manish, 2026-10-09), kept as a topic for future discussion.
  It mostly wins restaurants that already have a website, while the first release
  targets small restaurants for whom a plain "Order online" link does the job;
  it also brings Safari's blocking of storage in embedded frames, per-restaurant
  Apple/Google Pay domain setup and an "it looks off on my site" support load.
  The cost of omitting it: the main sales argument for restaurants with their own
  site, diners leaving the restaurant's site to order, and no home for "make the
  storefront look like my site" requests. Coming back is cheap — it sits on top
  of the existing storefront.
- **Native mobile apps** (React Native, same API) once the web version has real
  users. Until then the owner's order screen is an installable web page.
- **Live order-status page for diners** beyond the self-refreshing order page
  (§7); the full state machine is recorded from day one so it is cheap.
- **Menu import** (from a photo or a competitor export); the menu model must not
  preclude it.
- **Review collection and marketing emails.**
- **Buyable add-on modules** alongside the tiers (candidates: invoicing,
  reservations, advanced promotions). v1 is tiers only; plans are data, so this
  is a reversible pricing-page decision. Capability keys are not stored yet —
  plans carry numeric limits only — and the key list is added with the first
  module, because a list nothing reads is dead configuration.
- **Reservations and deposits.** Cut from v1 after detailed design: deposit
  charged to the restaurant's own Stripe account, auto-refunded when staff mark
  the party arrived, kept on a no-show after a grace period.
- **Owner-editable role permissions**: per-restaurant editing waits until real
  owners say which permission they wanted to move. (The platform's own roles —
  `Platform.Owner`, `Platform.Support`, `Platform.ReadOnly` — exist, §11, so
  "superadmin roles beyond Manish" is no longer parked.)
- **Superadmin impersonating an owner** (§11): a large, security-sensitive
  feature nobody needs yet, and it sits against §8's rule that superadmin never
  acts on a restaurant's behalf. If support later needs it, start with a
  read-only view-as-owner, audit-logged.
- **Per-item preparation times driving the ready-time estimate**: captured from
  day one, but a computed estimate is only as good as numbers nobody fills in
  accurately at signup; it earns its place once there is real data (§5).
- **Multi-location billing discount.** Each restaurant keeps its own
  subscription, limits never pool; a discount for owners running several is a
  later pricing move.
- **Storage-based tier limits.** Storage is not gated; the menu is already
  unlimited and policing a megabyte number nobody understands is not worth the
  support.
- **Advertising pixels and the cookie banner that follows.** No non-essential
  cookies in v1, hence no banner; a restaurant's own Google or Meta pixel
  becomes an opt-in that switches the banner on for that storefront only (§15).
- **A public directory beyond the plain root list** (§1). Genuinely unsure it
  will come. A directory that only lists restaurants and links out holds
  business data and leaves the processor-only structure intact; it becomes a
  controller problem the moment the platform uses diner data for its own
  purposes (cross-restaurant accounts, "your orders everywhere", marketing to
  diners). The moderation argument for not having one still applies.
- **Thermal printers** (§5) and **secret per-table codes** (§3).
- **Business buyers and e-invoices** (§10).
- **Combos with time windows, offer prices or per-mode switches** (§6). Decided
  later, not v1 (2026-11-16): a combo stays one fixed offer at a fixed price.
  Revisit only if a restaurant asks for a lunch-only or per-mode combo, and do it
  without touching the combo price rule — an item refund still takes the whole
  combo (§7).
- **Ideas parked on 2026-10-11 (Manish chose these for later):** an "add a
  drink?" upsell before checkout; menu search on the storefront (Ma Pasta has 50
  items); diet and allergen filters for diners; an "order again" that refills the
  basket from the order's secret link; "popular" badges from the
  sales report; suggested translations on a two-language menu.
- **Parked from the 2026-10-13 triage (real but someday):** resolving staff and
  shop names, instead of ids, in the activity log. (Since built, so no longer
  parked: the option-group library admin screens; translated offer labels; removing a
  logo once set — see §6.)
- Instant order updates over a socket were removed 2026-12-03; the admin polls. A future socket channel would be a new decision.
- **Dependency majors:** admin i18next 26 / react-i18next 17 /
  i18next-http-backend 4 are **adopted** (browser pass done, commit `83deaad`);
  the backend is on Stripe **23** (§20); Tailwind **4** is in use in all four
  apps (§19). The storefront's React-hooks lint plugin stays on **5.x** until the
  §19 design pass (admin and superadmin are on 7.x).

---

## 23. Configuration numbers held only in the code

Product numbers that live in the code and were not written into the sections
above. Recorded here so a change to one is noticed:

| What | Value |
|---|---|
| Busy-mode minutes | 5 to 120 (default 20) |
| Auto-reject timeout | 5 to 30 minutes (default 10) |
| Delivery postcode, Germany | exactly 5 digits |
| Delivery postcode, non-Germany | 3 to 10 letters, digits or dashes |
| Delivery zones per shop | at most 200 |
| Discount codes per shop | at most 50 |
| Loyalty rule | every 2 to 20 orders, reward €1.00 to €50.00 |
| Discount per-email limit | 1 to 100 |
| Staff lockout after failed logins | 15 minutes |
| Failed-payment warning emails | on days 0, 3 and 6 after a failure |
| Default manager permissions | also `view_audit` and `manage_stock` |
| Table label | must start with a letter or digit |
