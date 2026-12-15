# Access: levels, rules and the meter

Who reads what. Shopify decides who holds which tags; everything here only says what each tag opens.

## Rules

Each rule names a collection and the levels, any of which may read. An empty `levels` list, or the built-in `signed-in` level, means any signed-in member.

| Rule | Covers |
| --- | --- |
| `{ collection: "reports", levels: ["gold"] }` | Every entry in the collection |
| `{ collection: "posts", taxonomy: "category", term: "investigations", levels: ["gold"] }` | Entries with that term, or a child of it in a hierarchical taxonomy. A child's own rule wins over its parent's. |
| `{ collection: "posts", taxonomy: "tag", term: "free-to-read", levels: [], open: true }` | Opens entries with that term to everyone, whatever else covers them |
| `{ collection: "pages", levels: [], open: true }` | Opens a whole collection to everyone, unless a term rule locks an entry |
| `{ collection: "*", taxonomy: "category", term: "members", levels: ["member"] }` | That term in every collection, new ones included. A rule for the same term and a named collection wins there. |
| `{ collection: "*", levels: [] }` | The site default, for collections with no rule of their own |
| `{ collection: "posts", taxonomy: "category", term: "archive", levels: ["member"], drip: 30 }` | Drip: members read these entries 30 days after their level started |
| `{ collection: "posts", taxonomy: "category", term: "exclusive", levels: ["pro"], meter: false }` | The meter never opens these entries |

Term rules beat the collection's rule, which beats the site default. When several term rules cover one entry (a story in Investigations, which needs Gold, and Culture, which needs Silver), readers must pass every one of them, so only members with both read it. Set `combine: "any"` to let one be enough.

## Levels

A level is a name for customers who hold some Shopify tags. `tags` is one group: any one of them grants the level, or every one with `match: "all"`. `groups` adds more groups, and any one group is enough:

```js
levels: [
	{ slug: "silver", name: "Silver", tags: ["silver"] },
	// "gold", or "silver" with "annual".
	{ slug: "gold", name: "Gold", tags: ["gold"], groups: [{ tags: ["silver", "annual"], match: "all" }], includes: ["silver"] },
],
```

`includes` lists levels this one also opens: Gold members read everything for Silver, and inclusion carries on (Gold includes Silver includes Members). So a rule names only the lowest level that may read, and an entry that needs Silver and Gold needs Gold once. Members hold the levels their tags grant and every level those include; the account box and member card show only the top one ("Gold", not "Gold, Silver"), and `member.levels_changed` lists them all.

The rest of a level is how it looks and where it leads:

| Key | What it does |
| --- | --- |
| `wall` | What the wall says to readers this level would let in |
| `joinUrl` | Where the wall's join link goes for this level (else `join.href`) |
| `products` | Handles of the Shopify products whose purchase leads to the level. Display only: plan cards use it (see [`<Plan>`](content.md)). It grants nothing. |
| `home` | Members' home: the same-site path a member lands on after signing in from the home page or a plain sign-in link (their top level's, in level order). Signing in from an entry returns them to it. |
| `badge` | A hex colour, set as `--redeemid-level-color` on badges, the account box and the member card. Badges always show the name too. |

## Access settings in the admin

Everything about who reads what can be set in the EmDash admin, so a new content type, taxonomy or level never needs a code change. Under **Plugins → RedeemID → Access**:

- **Map** (first tab). A diagram of who gets what. Readers are nodes on the left: everyone, any signed-in reader, then each level, with the number who hold it now. What the settings open is on the right, grouped as features, content types, terms, entries and folders. A line joins a reader to each thing a setting gives it directly, an arc joins a level to the readers it builds on, and another joins a feature to a folder it opens. Pick a reader to light up and list everything it gets, including what comes via an included level; pick a thing to see who gets it. Each has a link to where it's changed. The map shows which settings name a reader; the Test tab says which rule wins on one post.
- **Levels.** **Add a level** (or Edit in the table) opens a dialog: the name, the Shopify tags that grant it (one group per line, commas between tags, and `all:` before a line that needs every tag on it) and the levels it includes. **More options** holds its wall text, join link, plan products, members' home and badge colour. Name levels anything; the slug is made from the name. A level that rules, features or folders still use can't be removed; removing one drops it from other levels' includes.
- **Features.** Perks held through a level or a tag, added and edited in a dialog. A level says what a member is and decides what they can read; a feature is a switch the site's code checks (`<Feature>`, `hasFeature`). Each level and feature has a code button (`</>`) next to Edit. It opens a dialog with who grants it (Shopify), the code that checks it with that slug filled in, and a link to the developer API.
- **Sitewide.** The default for everything without its own rule, how several term rules combine, and the wall's join link.
- **Content types.** Who can read each content type, with drip, the meter and the teaser. Every collection on the site is listed, including ones made after RedeemID was set up.
- **Terms.** Rules for terms in every taxonomy, for one collection or every collection the taxonomy is on, added in a dialog.
- **Meter.** Free locked reads per week or month for signed-in readers, and which content types it covers.
- **Files.** Protected media folders, added in a dialog.
- **Test.** What an entry needs and whether a reader with some tags passes. Nothing is saved.
- **Code settings.** Each setting the site's code also sets, and whether the admin's copy or the code's is in use. **Use the code's** deletes the admin's copy so the code's value applies again at once; readers can gain or lose access straight away, so it sits on its own tab behind a warning.

The first save of a setting copies its value from your code config, so nothing is lost, and from then on the admin's value is used. **Use the code's** (on Code settings) removes the admin's copy. Saved settings are kept in the site's database. Each server keeps the last ones it read and checks one small record per request to see whether anyone saved since, so the whole set is read again only after a save. If the database can't be read, the settings last read stand; a server that has read none yet locks every entry (and refuses files in any media folder) until it can, rather than falling back to the code's settings and opening what the admin locked.

Each saved entry also gets an **Access** panel in the editor. It shows who can read the entry right now and which rule says so, and sets the entry's own rule:

| Choice | Readers need |
| --- | --- |
| Follow the site rules | What the rules say (the default) |
| Free to everyone | Nothing |
| Only some levels | One of the levels ticked (none ticked: any signed-in member) |
| Site rules plus a level | What the rules say and one of the levels ticked |

The panel can also hold the entry back for some days of membership, keep the meter off it, lock it until a date and then open it, or keep it free until a date and then lock it. Pass the entry's `id` (or slug) to `<Content>`, `<AccessBadge>` and `<Gate>` so its own rule applies there.

Every content list in the admin (Posts, Pages and any other content type) also gets an **Access** column. It shows who can read each entry, from the same rules the site enforces: **Free** in plain text, or a badge such as **Members**, **Gold** or **Silver or Gold**. It counts the content type, the entry's terms and parent terms, and its own Access panel rule with today's dates. A Paywall break or Members only part in the body doesn't change the label, since the label covers the entry's rule. The column asks once for each page of the list, and it's there for anyone who can edit content.

**Translations.** On a site with several locales, an entry's rule covers all its translations: saving the panel on one saves it for every translation, and a translation made later takes it. Term rules cover a term's translations too, so a rule for "investigations" also locks entries in its French translation "enquetes". A forgotten locale can't open what a rule locks.

Every saved entry's panel also warns when the entry is locked but shows visitors nothing before the wall (no text before the Paywall break, and no teaser for its content type). Search engines then see nothing to index either, so add a break after the opening paragraphs or set teaser words.

Moving an entry to the trash keeps its rule for a restore but frees its slug, so a new entry that takes the slug doesn't inherit the rule.

## Meter and drip

```ts
meter: { limit: 3, period: "month", collections: ["posts"] },
teaser: { posts: 40 },
```

The meter lets a signed-in reader open a locked entry anyway, `limit` entries per `period` (`"month"`, the default, or `"week"`, in UTC). Each entry counts once per period, when its own page renders through `<Content>` with an `id`. Lists, feeds, search and the content API never count. Visitors get the wall and a nudge to sign in. While it runs, `<Content>` says how many free reads are left, and when it runs out the wall says so. Rules with `meter: false` are never metered, and the meter never opens an entry a member is waiting on by drip.

Drip holds a rule's entries back from members who pass it until they've held their level for `drip` days. A level starts when the customer first had a tag of its group (for a `match: "all"` group, the last of its tags); a level held through another's `includes` starts with that one. With several levels the earliest counts, and with none known, the first sign-in. RedeemID notes when each tag first arrives and forgets it when Shopify removes it. The wall shows the date the entry opens.

## Selling one entry on its own

Add the **Sold on its own** block anywhere in an entry's body. Give it the Shopify customer tag buyers get, such as `item-big-story`, and the product that sells it (its handle, or a link to it). Then:

- A reader holding that tag reads the whole entry. Its rule, Paywall break, Members only parts and drip don't apply, and the meter isn't used.
- Locked readers see **Buy just this** on the wall with the product's price, beside the level's offer.
- `<AccessBadge>` drops the lock for buyers, and protected files in an `entries: true` folder that the entry uses reach them too.

Shopify adds the tag when the order is paid, usually with a Flow workflow (Order paid → the line item is that product → add the customer tag). A refund workflow that removes the tag takes the entry away again.

## Features

```ts
features: [
	{ slug: "ad-free", name: "Ad-free", levels: ["gold", "premium"] },
	{ slug: "supporter", name: "Supporter", tags: ["supporter"] },
],
```

A member holds a feature through any of its levels or tags. `<MemberCard>` lists them under the member's levels.

```astro
---
import Feature from "@redeemid/emdash/components/Feature.astro";
import { hasFeature } from "@redeemid/emdash/features";
---
<Feature slug="supporter"><p>Thanks for your support.</p><p slot="else">Become a supporter.</p></Feature>
{!(await hasFeature(Astro, "ad-free")) && <aside class="ad">…</aside>}
```

## Protected files

```ts
files: [
	{ folder: "Gold downloads", levels: ["gold"] },
	{ folder: "Member downloads", levels: [] },             // any signed-in member
	{ folder: "Supporter extras", features: ["supporter"] },
	{ folder: "Story files", entries: true },               // whoever can read an entry that uses it
],
```

Upload files into a folder in the EmDash media library (names match without regard to case). Every request for one at `/_emdash/api/media/file/…` is checked before EmDash serves it:

- **Allowed:** the file, with `Cache-Control: private, no-store`.
- **Signed out:** a 401 page with a sign-in link that comes back to the file.
- **Signed in without access:** a 403 page.

A rule lets in members who hold any of its `levels` or `features`. With `entries: true` it also lets in whoever can read a published entry that uses the file. Staff can always download, disabled members can't, and a file that can't be checked isn't served.

Limits: only EmDash's file route is checked, so don't give the storage bucket a public URL. Image services that fetch without the reader's cookies, such as a CDN resizer, are refused. Moving a file out of the folder makes it public again.

**Route cache.** With a route cache provider, EmDash keeps media files and resized images in it for a year and serves them without running any code. While any folder is protected, RedeemID keeps every file and image response out of the route cache, because a file can be moved into a protected folder later. Saving access settings in the admin (or an entry's Access panel) purges the stored copies of files in protected folders, so after adding a rule or moving files into a protected folder, save once.

**Files linked from text.** `entries: true` finds an entry's files through EmDash's media usage index. Since EmDash 1.6 that index also counts files linked from text and URL fields, not only images. Entries saved before the upgrade aren't re-indexed on their own: run `npx emdash media repair-usage --all` once (or save those entries again), or members may be refused a file an entry links to. Since EmDash 1.7 a large site can hit D1's query limit partway: the command then reports `CONTENT_USAGE_QUERY_LIMIT` (check `--json`, not the exit code), so run it again until it finishes (since EmDash 1.8 each run gets further than the last).
