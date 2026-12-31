# Design the hub page

This page holds the rules the hub page is built by. Read it before you add a page, a row or a button. The values are in [`globals.css`](../apps/hub/app/globals.css), and [`scale.test.ts`](../apps/hub/test/scale.test.ts) fails on one that is not.

## What a row can do

The hub is for people who run servers. A page that says something is wrong and leaves them to find out where to mend it has done half its work.

- **A row that says something is wrong has one button, and that button mends it best.** A deploy that failed offers Deploy. A project that is down offers Roll back, then Deploy when its machine keeps no other release. A backup that failed offers Back up now.
- **When the hub cannot do it, the button leads to where a person can.** A repo that waits for its key offers Add its key. A machine that does not allow the act offers Let the hub act, which leads to the command root runs there. A row whose own link already leads there has no button.
- **A row that names a machine or a project ends in a menu of what else can be done to it.** The menu leaves out the act the row has a button for. It is not there when it would be empty. In a table wider than the window it stays at the edge while the other columns scroll.
- **On a phone, a row is two lines and no list scrolls sideways.** The name and the state come first, over what tells the row apart and one fact. Mark those cells with `data-narrow`, and [`narrow-lists.test.tsx`](../apps/hub/test/narrow-lists.test.tsx) fails on a list that does not. A button in the row has a line of its own under them.
- **An act has one name.** It is the same on the project's page, in a menu, on a button and in the question. The names of a project's acts are in `ACT_WORDS`, and of a machine's in `HUB_ACTIONS`.
- **From a row, an act that changes what visitors get or stops a machine asks first.** The question says what happens and to whom, and its button repeats the act's name. A backup changes neither, so it runs at once. So does Deploy on the project's own page, which already says what it takes.
- **The answer stands under the row that asked.** A refusal gives the machine's own reason. A deploy that was taken leads to its project, where its steps show.
- **What the machine does not allow is not offered.** Read `allowedOps`, never the machine's name or kind.

`MENDS` in [`project-acts.ts`](../apps/hub/lib/project-acts.ts) says which act mends which trouble. A new trouble does not compile until it has a line there.

## Where a thing goes

- **The sidebar holds areas, and then the places of one thing.** On the page of a machine, a project or a database its places, such as Logs, take the place of the sidebar's rows, under a way back to its list and its name. On a phone they stand in a bar under the page's own, and the menu keeps the areas. Tabs only filter a list or show the parts of a setup.
- **The sidebar's rows never move by themselves.** They are the areas in `AREA_GROUPS`, the same whatever the machines and projects do, so a person learns once where each one is. Only the person takes one out. They name no machine and no project. A count beside Needs a look and Factory says that something waits, and the page says what.
- **Settings is a place of its own.** Its parts take the place of the sidebar's rows, under a way back to the page it was opened from. The two lists cross, in from the right on the way in and from the left on the way back, as they do for one thing's places. The person's own come first and are kept in the browser. How the hub is set up is only shown, with where to change it, since that is in the hub's environment.
- **A list says it across the whole hub.** Releases, Domains and Backups each show one part of every project or machine, and a row leads to the place of the one it is about.
- **A list has two bars over it and no third.** The page's own has its name, and the list's has the tabs that filter it, or how many it holds, with the search, the sort and the page's button at the right. Both stay while the list scrolls. The search is its glyph alone until a person goes to it, and stays open while it holds words.
- **Every page has the one frame.** Its name stands once, in its bar, and its first row or card starts 24 px under the bars, or 16 on a phone and under a list's bar. A page is as wide as the sheet, with 24 px at each side, or 16 on a phone. Settings alone is a column of 640 px in the middle, since its rows are a name and a control. The Marketplace and Topology have a list's bar too, for what they show, how much there is and their search.
- **The bars and the page share their two edges.** A card, a table and a button with a line round it end on the edge. A quiet button has its icon or its words on it, and its hover reaches up to 12 px past it, as a tab's and a group's head do. The edge is `--page-x`, set once on the sheet, and no bar has a side inset of its own. In a card the edge is 16 px in, and the same holds.
- **A list to act on is rows on one line, in groups.** Needs a look, Backups, Releases and Activity have no column heads. A group's head names what its rows have in common, counts them and stays under the bars while they scroll. A row is 44 px: a mark, its name, how it stands in words, then its one button, its date and its menu, each in the same place in every row. What does not fit is cut and shows whole in a tooltip. On a phone a row is two lines, and its button has a line of its own.
- **A table is for facts that are compared down a column.** It keeps its heads, and its rows are 44 px on one line too. Machines, Projects, Databases and Domains are tables. What a row says of itself stands beside its name while there is room.
- **Home has two sides.** The left one, of 336 px, has the first things that need a look, the worst first, and the figures of the fleet. The right one has a card for each machine, those that need a look first. A card says one thing: the worst that is wrong, or else what the machine did last. On a phone the left side comes first.
- **`J` and `K` go from row to row** in every list, from anywhere on its page, and nothing moves for it but the focus. A row that leaves hands its focus to the one that takes its place.
- **Two ways lead from one thing to the next.** The `Switcher` after a name in the top bar lists the others with how each stands. The bar under it says how this one stands and what it is, and has Previous and Next at the right. All of them keep the place.
- **Each place and each tab has an address**, and so does what is picked in it when someone may send it on, such as the release a log is of.
- **Overview says how the thing is now and what to do next.** It shows the newest few of a list and leads to the place that has them all. Its facts stand in a column of 336 px at the right where the page has room, and under the rest where it has not. What a person sets once goes in Settings.
- **A place has a mark when it holds trouble that the one in view does not say.** The mark says so in words to a screen reader.
- **What cannot be undone goes last**, at the foot of Settings or at the end of a menu.
- **What a place cannot do, it says itself.** Each names the ops its machine does not allow, and no other place's.

## The sidebar

[`side.ts`](../apps/hub/lib/side.ts) holds every way it can stand and everything that happens to it.

- **Folded, it still tells.** The button in the top bar that brings it back has a dot while Needs a look or Factory has a count. The dot is red only when some of it needs the person now, and the button's name says how much there is of each.
- **A mouse that rests brings it over the page**, 300 ms on the window's left edge or 60 ms on that button. The page under it dims. It stays while the mouse or its open menu is there, and for 120 ms after, so a slip of the mouse does not shut it. A mouse that only passes brings nothing. It goes at once when the keyboard goes on in the page, or focus would be under it.
- **A person takes out what they do not use**, with a switch for each area under Settings, Appearance, kept in the browser. Home, Needs a look and Settings have none. An area that was taken out still opens from search, by its address and by its keys, and has its row while it or a page it holds is open. What waits there still counts under Needs a look. The Factory's count of agents goes with its row, from the dot too, and its switch says so.
- **A count is a plain number.** It has the red wash only when some of what it counts needs the person now.
- **A row answers the press.** It looks like the current one while it is held, and its page opens when it is let go. A mouse that slides off it first opens nothing.
- **On a phone, a finger pushes the menu away.** The menu follows it, and shuts past a quarter of its width or at a flick.

## Parts

Use the part before you draw one.

| For | Use | From |
| --- | --- | --- |
| The one thing to do next in a card | `PRIMARY` | `frame.tsx` |
| Anything else a card can do | `ACTION` | `frame.tsx` |
| The button in a row, or one that leads away | `SMALL_ACTION`, `SMALL_ACTION_LINK` | `frame.tsx` |
| Everything else a row can do | `MachineRowMenu`, `ProjectMenu` | `machine-card.tsx`, `project-acts.tsx` |
| A menu of your own | `MoreMenu` | `more-menu.tsx` |
| The question before an act | `Ask` | `actions.tsx` |
| A button that waits for its answer | `BusyLabel` | `frame.tsx` |
| The first rows of a long list, and the button for the rest | `useFirstRows` with `ShowAll`, or `ShowAllRow` in a `SettingCard` | `show-all.tsx` |
| How one thing stands, and what each of its places shows | `PlaceTop`, with a `PlacePanel` for each | `place-top.tsx` |
| The places themselves, with their icons and marks | `placesOf` | `places.ts` |
| Tabs that show the parts of a setup | `PageTabs`, `TabPanel` | `page-tabs.tsx` |
| The bar over a list, with its tabs and tools | `ListBar`, with `ToolSearch` and `SortMenu` in it, and `inPanel` where the list is in a panel | `list.tsx` |
| A list to act on | `Lines`, with a `LineGroup` for each group and a `Line` for each row | `lines.tsx` |
| A table flush to the page | `FlushTable`, `FlushHead`, `RowName`, `MenuCell`, `AnswerRow` | `list.tsx` |
| How bad something is | `SeverityMark` | `mark.tsx` |
| A row that says one line and opens to the rest | `Fold`, or `Opens` for a title of your own | `has-parts.tsx` |
| Text that may not fit | `Clipped` | `popover.tsx` |
| What a person can set, and what it is set to | `Setting` in a `SettingCard` | `setting.tsx` |
| Nothing to show, and what would be here | `EmptyCard` | `frame.tsx` |
| A way to add what a page lacks, such as Board on Activity | `AddLink`, or `addingStore.open` from a menu | `adding.tsx` |
| A form that may be in the add dialog | `useAddPhase`, so a closed dialog keeps its answer | `around.ts` |
| A prompt and a shell, drawn from the files of a setup | `Shell` on a `Ground` | `dotfiles-shell.tsx` |
| An entry of the Marketplace on its brand's own colour | `EntryTile`, in the Marketplace and its dialog alone | `market-tile.tsx` |

A card has at most one `PRIMARY`. A row has none, since a list of filled buttons says that everything comes first.

## Colour

Five colours draw the page: `page`, `surface`, `line`, `fg` and `muted`. Two say a state and nothing else: `destructive` for what failed or needs the person now, and `severity-warning` for what wants a look. A colour never says a state alone. A word or a mark says it too.

Text is `fg` or `muted`, and reads 4.5:1 on what it stands on, in both themes. Nothing has a gradient or a shadow under it, and no part has a colour of its own. The light that passes over the blocks of a page that loads is a gradient of the page's own colour, and the only one. The Marketplace has two exceptions, and nothing else on its pages has one:

- A tile keeps its brand's own colour, so that a person finds an entry by the look they know. A hairline around it keeps a black tile apart from a dark page, and a white one from a light page.
- A picture may show a window with a shadow under it, on a tint of the entry's colour, since it is a picture of a page and not a part of one. It is drawn with the page's own marks and says nothing to a screen reader.

The files of a setup have one, for the same reason: the picture of a shell is dark in both themes and has the colours of a terminal, on a tint that each setup keeps. The colours come from its files as one of a fixed list or as a checked `#rrggbb`, and no other text of a file reaches a style. A sentence in its place tells a screen reader what the prompt shows.

A world of the Factory has colours, light and shadows of its own, and so has what shows it under **Look**: the picture of a look, the drawing of a character and the colour of a machine. Nothing around it does, and these hold in every world:

- Red and pink mean that an agent waits or failed, and nothing else. The two have a shape of their own as well.
- It has no card and no frame. It stands on the page's own ground, over a faint grid that ends before its edges, and has all the room that the panel at its right leaves. The page scrolls and the floor stays.
- A name stands outside the outline of the world where there is room, with a line to a dot on its place, and never on another name's line. One that finds only a poor place is left out, unless somebody waits there. A name that a person points at draws a line round its place, and a place that is pointed at marks its name.
- Its tools float over its foot, in one line, and one that cannot work there is not shown. A place seen from near is an address, and the path names it, so its own name on the floor goes and the bar does not say it again.
- The names over it, and all it knows, are the page's. It shows what the list has, and never a state of its own. Where it cannot be drawn, the list has the whole width and one line says so.
- It says nothing to a screen reader and takes no focus. The names over it are links, and the list beside it has the rest.
- It has the shapes, the words and the characters we made for it, and none of a brand but the marks the page draws already.

## Type and space

- Text is 14 px. What a row says of itself is 12 px in `muted`. A page's name is 14 px in the top bar. A title inside the page is 20 px.
- Numbers that change or line up are `tabular-nums`. What a person would type or paste is in the mono font.
- Space is 4, 8, 12, 16, 24, 32, 48, 64, 96 or 128 px.
- Corners are 24 px for a card, 12 for a panel, 8 for a row that is pressed and 6 for a chip. A button is round.
- Everything on one line has one height: a button, its `MoreMenu`, a field, a select and a `Choice`. It is 32 px, and 36 under a finger. A row of a list or a card is `dense`, at 28 px, and takes `SMALL_ACTION`. A control never sets a height of its own, and reads `--control` from the line it is on. The bots report a line with two.
- What a finger presses reaches 8 px past what is drawn.

## The map

Topology is a drawing, so it has rules that no other page needs. `bun run --cwd apps/hub search topology` looks for a made-up fleet that breaks the ones about lines, names and places, at any width.

- **A box holds what stands in it.** Tailscale holds the machines and the person's own devices. A machine holds up to four zones, and a zone says who can reach what is in it. What the hub does not know has no box and no line, and the machine says in words what is not known.
- **A line never runs through an icon or a name, and never lies on another line.** Lines of one thing may share a part. Where there is no room for a line, the box says how many more there are, and picking a thing draws its own. If even those do not all fit, the panel says how many are missing.
- **A thing stays where it is.** A number or a state never moves one. A thing that comes or goes moves as little as it can.
- **A line has three looks.** Solid is known, dashed may be so, and red is broken. The legend names the ones in view.
- **A thing is a 48 px tile with its name under it**, then its port, version, domain or trouble in 12 px. A dashed tile is offline.
- **A picked thing keeps its way at full strength and numbers its steps.** The rest goes quiet but stays. The panel says the same steps in words.
- **The map stands on `ground`**, a colour between `page` and `surface`, so that the boxes on it read as the page's own cards.

| What | Its mark |
| --- | --- |
| The proxy that takes a machine's domains | The mark of the program: Caddy's, or that of the one in its place |
| GitHub, where a project's code comes from | GitHub's |
| Cloudflare R2, where backups of agent memory go | Cloudflare's |
| Any other place for those backups | The glyph of Backups |

## Motion

| What | How long |
| --- | --- |
| Hover | At once, and 100 ms to leave |
| A menu or a question | 120 ms to come, 100 to go |
| A switch | 120 ms |
| A chevron | 150 ms |
| Something new on the page, a row that opens in place, two of the sidebar's lists as they cross | 200 ms |
| The map, when it moves to what is picked or makes room for a machine that opens | 220 ms |
| A line that fills as work gets done | 200 ms |
| The line of the step at work | 1.2 s a pass, until the step ends |
| The phone's menu, a dialog from the bottom edge | 320 ms, or as fast as the finger that let it go |
| The sidebar, beside the page or over it | 360 ms |
| The blocks of a page that loads | Nothing for 200 ms, then 100 ms to come |
| The light that passes over them | 1.5 s a pass, six times, and then it rests |
| Work that moves on the Factory's floor | As long as a walk there takes |
| A stop of the tour of the floor | 5.5 s, until the person presses anything |
| The camera of a world, when a person picks or changes something in it | About a second, and it turns round at once when they pick again |

Things fade. Only what comes from an edge of the window slides, a chevron turns, and the map moves. The sidebar's lists pass by 8 px, since that says which way is in and which is back. The lines of a picked way draw themselves, one step after the other. A press changes a fill and never a size. What a key does is not animated, and nothing moves for a person who asked for less motion.

Work on the Factory's floor is the one thing that takes longer than the sidebar. Its character walks to the new place, so a person sees where it went. Nobody waits for it, since the card and the list have changed before it starts. It does not move when the page opens, after a minute with no report, in a tab in the back, or when more than four pieces change at once.

Around that a world may move a little by itself, such as a flame or a flag. It stands still for a person who asked for less motion or paused it, and draws nothing while nobody sees it. The pause leaves the camera, since a person asks for each of its moves.

## Waiting

A page shows what it waits for only where it waits. From one page to the next the hub has its answer already, so nothing stands in for it.

| What a person waits for | What they see | Where it is |
| --- | --- | --- |
| The page they opened, or a part of it whose code or data is not here | Its blocks | `Bones`, `Coming` or `Later` |
| One part of a page that is there, such as a picture | One grey block of that size | `Skeleton`, or `Word` for a line |
| What they pressed | The button says so, such as "Saving…", and keeps its size, its place and the focus | `BusyLabel` |
| Work on a machine | Three dots and the step it is at | `RunMark`, `Steps` |
| Nothing, since the list is empty | What would be here | `EmptyCard` |

- **The build draws the blocks from the page itself.** `bones/draw.tsx` opens every page with made-up machines and keeps its shape, so the blocks follow a page that changes. Do not write a skeleton by hand. A new page needs its address in [`bones/pages.ts`](../apps/hub/bones/pages.ts), and a test fails without it.
- A block has the size and the corners of the real thing. Words that are the same whatever the hub answers stand as themselves. A list has eight rows at most.
- The page takes the place of its blocks at once. Nothing slides, and nothing below moves by more than a line.
- Nothing in the blocks takes focus, and a screen reader hears one sentence, such as "Asking the hub for its projects."
- After 8 seconds the page says what has not come and offers to try again. For a person who asked for less motion no light passes.

## Words

- Say what is wrong, then what it means for visitors, then what to do: "Release 3 failed at check. Visitors still get release 2, as before."
- Name the machine or the project. Never "the server" or "this resource".
- Use the [words](README.md#words) of these docs, and no others for the same things.
- A button is a verb: Deploy, Roll back, Reboot. A button that leads to a page says so: View services.

## Before you call it done

Run the page on its made-up hub (`bun run fake-hub` in `apps/hub`), which has machines that allow nothing, are offline or are not trusted. Look at it at 1440 and at 390 px, in both themes, with the `worst` dataset. Then do every act with the keyboard alone, and check that focus comes back to where it started.
