# DESIGN.md

Rules for the hub's page that came from a person correcting a design. Each says what to do, why, and the words it came from. `apps/hub/app/globals.css` holds the tokens these rules name.

## Surfaces

- **The page is a dim sidebar and one raised sheet.** Beside the sidebar the content stands on a sheet of the surface colour with a hairline round it, as Linear's does. Vercel's pages lend details, not the frame. Why: chosen over a board and a timeline of the same data. No reason was given.
  <!-- 2026-12-21: "แบบ panel น่าสนใจแต่ยังไม่ครบถ้วนดูต่อ โดยเน้นไปทาง linear.app และใช้ vercel.com มาเสริม" -->

- **The sidebar is grouped as Linear's is.** Home, Agents and Activity come first with no title. Machines and Integrations are groups that fold, and the browser remembers which. An integration joins its group once the hub is connected to it. No machine is listed there, since that repeated Machines and search. Why: groups that held shortcuts were no use, and one flat list with no groups was stranger still.
  <!-- 2026-12-21: "ตรง sidebar, hub, quick access คิดว่ายังไม่มีประโยชน์", then "ควรจัด groups สิ และ sidebar ก็ต้องมี sub ด้วยไหม มันแปลกกว่าเดิมอีก" -->

- **Home answers with figures, then lists machines.** Four figures stand over the rows: machines online, agents working, and the fullest memory and disk. Each links to what it counts, and one with nothing to report is left out. The rows and the frame stay Linear's. The number over a thin bar is Grok's, and the hairline that brightens under the pointer is Vercel's. Why: Linear's layout was approved, with the other two to add to it.
  <!-- 2026-12-21: "dashboard ของเราการวางต่างๆ ที่ใช้ linear.app เป็นหลักดีแล้ว และเอา vercel.com กับ grok.com/dashboard มาเสริม" -->

- **Integrations are rows in a panel, each with its state and a button.** The page opens with its title and one line under it. Each group is one panel of rows: the logo, the name with a Connected badge, one line on what it does, and at the right a button that says what happens next, such as Set up or Manage. The button and the row both lead to the integration's own page, which holds the form or the command. Why: rows that opened in place, and then small cards with no button, both read as strange. Lunal's and Vercel's integration pages show state and action in one line.
  <!-- 2026-12-21: "ควรจัด groups สิ", then "ตรง integrations ยังแปลกๆ ลองดูจากตัวอย่าง" with Lunal's Sandboxes and Vercel's Installed Integrations -->

## Interaction

- **A button never shrinks when pressed.** A press looks like the hover under it. Do not add `scale()` to `:active`, on any button or row. Why: the hub already answers a press this way (`globals.css`, "nothing shrinks").
  <!-- 2026-12-21: "ปุ่มยึดกติกาเดิมของ hub" -->
