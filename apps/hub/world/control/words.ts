/** Every word on a sign of mission control, in one place, so that a person who reads Thai can check them. */
export const WORDS = {
  /** "Arrivals", as over the board of any station. */
  board: "ขาเข้า",
  /** "Each to their own cup." */
  cups: "แก้วใครแก้วมัน",
  house: "devbox HQ",
  /** "Gone out, back in a moment", as on the door of a shop. */
  offline: "ไม่อยู่ เดี๋ยวมา",
  /** "Departures". */
  pad: "ขาออก",
  /** "Command centre". */
  plate: "ศูนย์บัญชาการ",
  /** "Do not press." */
  press: "ห้ามกด",
  /** "Look before you let go", which is what one does to a rocket and to a release. */
  review: "ตรวจก่อนปล่อย",
} as const;

/** What is on the board beside the work: the day of everybody here. */
export const DAY = [
  ["09:00", "รวมพล", "ตรงเวลา"],
  ["10:30", "กาแฟ", "ขึ้นเครื่อง"],
  ["12:00", "ข้าวเที่ยง", "ตรงเวลา"],
  ["15:00", "ประชุม", "ล่าช้า"],
  ["ศุกร์", "DEPLOY", "ยกเลิก"],
] as const;

/** The clocks on the wall. The last one shows the only time that counts. */
export const CLOCKS = ["กรุงเทพฯ", "UTC", "เที่ยงแล้ว"] as const;
