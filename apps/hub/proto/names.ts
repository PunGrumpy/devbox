/** Invented names in the measured shape: 13 repos of 10, 6, 5, 2 and nine of 1, and 131 skills with no source. Each line is `name|what it is for`. */
export const REPOS: Readonly<Record<string, string>> = {
  "northlake/agent-skills": `
ask-me-hard|Asks one hard question at a time about a plan until every branch of it is decided. Use before you build something you cannot easily undo.
diff-review|Reads the changes since a branch point and says what breaks, in order of how bad it is. Use when a branch is ready, or when someone asks "is this safe to merge".
handover|Writes down what a session did, what it left and where it is, so another agent can go on from there.
domain-words|Keeps one list of the words a project uses and what each means, and points out where the code says it another way.
plan-in-slices|Cuts a feature into parts that each work alone, and puts them in an order. Use when a pull request would be too long to read.
diagnose|A loop for hard bugs: make it happen again, make it small, guess, measure, fix, and keep the test.
throwaway-build|Builds something to throw away, to answer one question about how a thing should look or work.
write-a-skill|How to write a skill an agent opens at the right time: a description with the words people type, and a body that is short.
git-guardrails|Stops an agent before a git command that loses work.
explain-code|Explains a part of the code base to a person who is new to it, with a small lesson for each idea.`,
  "fennelworks/craft": `
empty-states|Draws the page with nothing on it, so that it says what belongs there and how to get the first one.
interface-polish|The small things that make an interface feel finished: press states, optical alignment, figures that do not jump, and shadows that agree on where the light is. Use when a component works but does not feel right yet.
motion-review|Looks for movement that is too long, starts too slowly or happens on a key, and says which to take out.
worst-case|Feeds a component long names, no names, one item and ten thousand, and reports what broke.
layout-shift|Finds what jumps when a font, a picture or an answer arrives, and reserves the room for it.
phone-native|What makes a web page feel at home on a phone: safe areas, the keyboard, scrolling, and targets a thumb can hit.`,
  "ostrand/writing-kit": `
plain-words|Takes the filler out of a text: no long dashes, no groups of three, no big claims.
release-notes|Writes release notes from merged pull requests, for people who use the product.
docs-shape|Decides if a page is a tutorial, a how-to, a reference or an explanation, and keeps it one of them.
commit-words|Commit messages that say why.
issue-report|Turns a vague complaint into a report with steps, what happened and what should have.`,
  "pilotfish/deploy": `
deploy-preview|Puts a branch on a preview address and gives back the link.
rollback|Goes back to the last release that worked, and writes down why.`,
  "tidemark/postgres-skills": "\npostgres-indexes|Reads a slow query's plan and says which index would help, and what it would cost to keep.",
  "halden/react-notes": "\nreact-effects|Finds effects that should be an event handler, a key or a value worked out while drawing.",
  "quillfeather/api-design": "\napi-design|Names, errors and paging for an API that other people will write against.",
  "brackenfield/test-kit": "\ntest-the-seam|Gets old code under test without rewriting it first.",
  "orrery-labs/three": "\nthree-performance|Finds what costs a frame in a Three.js scene.",
  "saltmarsh/a11y": "\nscreen-reader-pass|Reads a page aloud the way a screen reader does, and lists what makes no sense.",
  "copperline/terraform": "\nterraform-review|Reads a Terraform plan and points at what it would destroy.",
  "wrenhouse/skills": "\nskill-finder|Looks for a skill that does what you ask, before writing a new one.",
  "ninefold/charts": "\ncharts-that-read|Picks the chart for the question, and colours that people can tell apart.",
};

/** The family of 24 that shares its first word, then smaller ones, pairs, and names that stand alone. */
export const NO_SOURCE = `
marlowe-standup|Writes the morning note from what was merged, reviewed and left open yesterday.
marlowe-invoice|Fills in the month's invoice from the hours in the calendar.
marlowe-invoice-reminder|A kind reminder for an invoice that is two weeks late.
marlowe-client-brief|Turns a call's notes into a one-page brief that the client can say yes to.
marlowe-client-onboarding|The first week with a new client: accounts, repos, a shared channel and who to ask.
marlowe-weekly-report|The Friday report, in the order the client reads it.
marlowe-estimate|Estimates a piece of work from the last ten that were like it.
marlowe-contract-check|Looks for the five things we never sign.
marlowe-deploy|How we deploy: which branch, who says yes, and what to watch for ten minutes after.
marlowe-deploy-staging|The same for staging, where nobody has to say yes.
marlowe-rollback|What to do when a deploy goes wrong on a Friday.
marlowe-on-call|The first ten minutes of an incident, in order.
marlowe-postmortem|Writes up an incident with no blame in it.
marlowe-code-style|How our code looks where the linter has no opinion.
marlowe-review|What we look at in a review, and what we leave alone.
marlowe-commit|Our commit messages, with an example of each kind.
marlowe-pr|Our pull request template, filled in.
marlowe-secrets|Where each secret lives and how to get one. It holds no secret itself.
marlowe-database-access|How to open a read-only session on the production database, and what never to run there.
marlowe-analytics|Where the numbers are and which of them to trust.
marlowe-design-tokens|Our colours, spaces and type, by the name the code uses.
marlowe-brand-voice|How we sound in a mail, on the site and in an error.
marlowe-hiring-screen|Questions for the first call with somebody who wants to work with us.
marlowe-travel|Books a trip inside the budget and files the receipts.
release-checklist|Everything between "it is merged" and "it is out".
release-branch|Cuts a release branch and moves the version.
release-changelog|Keeps the changelog in the shape people expect.
release-announce|Drafts the post that says what is new.
release-hotfix|One fix on top of what is live, and nothing else with it.
release-retro|What went well with a release and what did not.
review-api|Reads a change to the API as the person who calls it.
review-copy|Reads the words on a page out loud.
review-migrations|Checks that a database migration can run while the old code is live.
review-security|Looks for what a stranger could do with this endpoint.
review-threads|Goes through the open threads on a pull request, answers each and closes what is done.
ledger-import|Reads a bank file into the ledger.
ledger-close|Closes the month: what is missing, what is double, what does not add up.
ledger-vat|Puts the VAT on each line and says which it was not sure of.
ledger-export|The file the accountant wants, in the order they want it.
ledger-receipts|Matches a photo of a receipt to a line in the ledger.
sprite-sheet|Packs small pictures into one and writes the map of where each is.
sprite-walk-cycle|Eight frames of somebody walking, from one drawing.
sprite-palette|Brings a set of sprites down to one palette.
pdf-fill|Fills in a PDF form.
pdf-merge|Puts PDFs together, and keeps the bookmarks.
pdf-tables|Takes the tables out of a PDF as CSV, and says where a page fooled it.
sheet-clean|Cleans a spreadsheet: one header, one type a column, no merged cells.
sheet-formulas|Writes a formula and explains it.
sheet-pivot|Builds a pivot table that answers the question that was asked.
atlas-routes|Plans a route with stops, and says when each opens.
atlas-tiles|Makes map tiles from a folder of shapes.
atlas-geocode|Turns addresses into points, and lists the ones it guessed.
kubernetes-debug|Finds out why a pod does not start.
kubernetes-rollout|Watches a rollout and stops it when errors rise.
email-digest|One mail in place of forty.
email-templates|HTML mail that survives Outlook.
figma-export|Takes icons out of a file, cleaned and named.
figma-to-code|Builds a frame with the components the project already has.
video-captions|Writes captions and puts them where nobody's face is.
video-trim|Cuts the silence out of a recording.
sql-explain|Explains a query to a person who did not write it.
sql-format|One way to write SQL, applied.
thai-copy|Checks Thai text for spacing, polite endings and words a machine would choose.
thai-dates|Writes dates in the Buddhist year where people expect it.
log-reader|Reads a long log and says when it went wrong and what came right before.
log-queries|Queries we use often, with what each is for.
cron-check|Says in words when a cron line runs next, in which time zone.
cron-to-systemd|Turns a crontab into timers.
notes-from-call|Turns a recording into what was decided, by whom, and by when.
translate-ui|Translates the words of an interface and keeps the variables in them.
rename-things|Finds a better name and uses it in every place.
bisect|Finds the commit that broke it.
flaky-tests|Runs a test many times, and finds what it depends on that it should not.
dependency-bump|Updates packages one at a time, and reads what changed in each.
dead-code|Finds code that nothing calls, and proves it.
bundle-size|What the page downloads, what of it is used, and what to do about the rest.
image-compress|Makes pictures small enough for the web, and shows both side by side.
icon-set|Draws an icon that belongs with the ones there are.
favicon|One drawing into every size a browser asks for.
og-images|Pictures for links people share.
color-contrast|Checks each text on each ground, light and dark.
font-subset|Cuts a font down to the letters the page uses.
regex|Writes a pattern, with cases it matches and cases it must not.
shell-scripts|Shell that stops at the first error and quotes its variables.
dockerfile|Images that build fast and weigh little.
compose-to-swarm|What has to change in a compose file before a swarm takes it.
nginx-config|Reads an nginx config and says where a request would end up.
caddy|A Caddyfile for the usual cases.
dns-records|Says which records a domain needs and checks that the world sees them.
tls-expiry|Lists certificates by the day they run out.
backup-drill|Restores last night's backup somewhere harmless and compares.
load-test|Sends a page more visitors than it will ever have.
trace-request|Follows one request through every service it touches.
cost-report|What the cloud cost last month, and what changed.
queue-triage|Sorts what is stuck in a queue: try again, fix, or let go.
feature-flags|Puts a change behind a flag, and takes flags out that everyone has.
webhook-tester|Catches a webhook, shows it, and sends it again.
oauth-debug|Finds the step of a sign-in that fails.
jwt|Opens a token and says what is in it. It never sends one anywhere.
csv|Reads any CSV, whatever it uses for a comma.
json-schema|Writes a schema from examples, and says where they disagree.
graphql|Writes queries that ask for what the page shows and no more.
protobuf|Changes a message without breaking those who still send the old one.
websocket|Keeps a socket open through a laptop's lid.
rate-limits|Slows down when an API asks, and says so.
i18n-keys|Finds text that was never translated and keys nobody uses.
forms|Forms that say what is wrong next to what is wrong.
tables|Tables that a person can read on a phone.
onboarding-tour|A tour that people can leave.
user-interviews|Questions that do not hold the answer.
survey-summary|Reads five hundred answers and quotes the ones that say it best.
competitor-notes|Keeps what others do in one place, with dates.
pricing-page|Writes a pricing page that answers "what do I pay".
landing-copy|Says what a product does in the first line.
newsletter|The monthly letter, from links saved during the month.
meeting-agenda|An agenda with a question for each point.
okr-check|Asks of each goal how we would know.
recipe-scaler|Scales a recipe, and says what does not scale.
workout-log|Keeps a training log and spots the plateau.
reading-list|Sorts saved links by how long they take.
photo-sort|Groups photos by day and place, and finds doubles.
garden-calendar|What to sow this week, here.
language-drills|Ten sentences a day, from the ones you got wrong.
music-theory|Names the chord and suggests the next.
chess-notes|Goes over a game and finds the move that lost it.
home-network|What is on the network and what it should not be doing.
font-pairing|Two typefaces that get along, and where each one goes.
printer-setup|Makes the printer print.
dotfiles-sync|Keeps the shell the same on each machine.
quarterly-tax-estimate-for-a-one-person-company|Works out what to set aside each quarter.
move-a-production-database-with-no-downtime|Copies, follows, checks, and switches over, with a way back at each step.`;

export const parse = (text: string) =>
  text.trim().split("\n").map((line) => {
    const [name = "", about = ""] = line.split("|");
    return { about, name };
  });
