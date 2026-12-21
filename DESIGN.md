# DESIGN.md

Rules for the hub's page that came from a person correcting a design. Each says what to do, why, and the words it came from. `apps/hub/app/globals.css` holds the tokens these rules name.

## Surfaces

- **The page is a dim sidebar and one raised sheet.** Beside the sidebar the content stands on a sheet of the surface colour with a hairline round it, as Linear's does. Vercel's pages lend details, not the frame. Why: chosen over a board and a timeline of the same data. No reason was given.
  <!-- 2026-12-21: "แบบ panel น่าสนใจแต่ยังไม่ครบถ้วนดูต่อ โดยเน้นไปทาง linear.app และใช้ vercel.com มาเสริม" -->

- **The sidebar lists pages, and nothing twice.** No machine shortcuts, and no group for one or two pages. What the hub connects to, and what reads it, is on one page, Integrations. Why: the shortcuts repeated Machines and search, and it was not clear what API and Settings were for.
  <!-- 2026-12-21: "ตรง sidebar, hub, quick access คิดว่ายังไม่มีประโยชน์" -->

- **Home answers with figures, then lists machines.** Four figures stand over the rows: machines online, agents working, and the fullest memory and disk. Each links to what it counts, and one with nothing to report is left out. The rows and the frame stay Linear's. The number over a thin bar is Grok's, and the hairline that brightens under the pointer is Vercel's. Why: Linear's layout was approved, with the other two to add to it.
  <!-- 2026-12-21: "dashboard ของเราการวางต่างๆ ที่ใช้ linear.app เป็นหลักดีแล้ว และเอา vercel.com กับ grok.com/dashboard มาเสริม" -->

- **Integrations is one list, a row each.** A row holds a mark, a name that links to its docs, one line on what it does, and one button at the right end. What it takes to set up stays shut until its button is pressed, one row at a time. Why: commands and forms open all at once hid what there was to connect. The list came from Lunal's Sandboxes page, and its look is ours.
  <!-- 2026-12-21: "ตรง integrations ควรเป็นแบบนี้ไม่ดีกว่าหรอ แต่นี่เป็นแค่ตัวอย่างนะ ส่วน design เอาแบบ design language ของเรา" -->

## Interaction

- **A button never shrinks when pressed.** A press looks like the hover under it. Do not add `scale()` to `:active`, on any button or row. Why: the hub already answers a press this way (`globals.css`, "nothing shrinks").
  <!-- 2026-12-21: "ปุ่มยึดกติกาเดิมของ hub" -->
