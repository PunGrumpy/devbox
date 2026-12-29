import { BOARD_IDS, BOARDS, WORKS } from "@/world/boxes/palette";
import type { Board, BoardId } from "@/world/boxes/palette";
import { both, channelsOf, inkAt, mix } from "@/world/town/ink";
import type { Toned } from "@/world/town/mesher";
import type { Light } from "@/world/town/trade";

/** The line everything is drawn with. */
export const LINE = 0x2f_62_c4;

const SHADE = 0x5a_8a_dc;
const SHEET = 0xfb_fd_ff;

/** The paper it is all drawn on. */
export const PAPER = {
  road: both(0x26_5c_bc, 0x0e_22_5c),
  strong: both(0x86_b2_ee, 0x44_6c_c8),
  thin: both(0x4a_82_d8, 0x24_44_94),
  yard: both(0x2f_6a_cc, 0x12_2a_6e),
};

/** The board of a machine that is only drawn: white, with its colour on the mat and in its name. */
export const drawnBoard = (id: BoardId) => {
  const { mat } = BOARDS[id];

  return {
    inside: SHEET,
    line: 0xf4_f8_ff,
    mat: mix(mat, 0xff_ff_ff, 0.24),
    pen: mat,
    wall: SHEET,
  } satisfies Board;
};

const KEPT = new Set<number>(
  BOARD_IDS.flatMap((id) => {
    const { line, mat, pen } = drawnBoard(id);

    return [line, mat, pen];
  })
);

const EDGES = new Set<number>([WORKS.kraftPale]);

/** A thing as it is before it is cut: white, with blue where it is dark. Only the mats keep their colour. */
export const drawn: Toned = (ink, { glow = 0, shine = 0 }) => {
  if (shine > 0 || glow >= 1) {
    return ink;
  }

  if (KEPT.has(ink)) {
    return ink;
  }

  if (EDGES.has(ink)) {
    return SHEET;
  }

  const [red, green, blue] = channelsOf(inkAt(ink, false));
  const light = (red * 0.3 + green * 0.59 + blue * 0.11) / 255;

  return light < 0.42
    ? mix(LINE, SHADE, light / 0.42)
    : mix(SHADE, SHEET, Math.min(1, (light - 0.3) / 0.28));
};

export const BLUE_LIGHT = {
  day: {
    ambient: 0.55,
    lamp: 0,
    rim: 0.05,
    rimInk: 0xff_ff_ff,
    shadow: 0.42,
    sky: 0xf0_f6_ff,
    skyFrom: 0xb0_cc_ff,
    skyPower: 2.2,
    spill: 0x9f_c4_ff,
    sun: 0xff_ff_ff,
    sunPower: 2.2,
  },
  night: {
    ambient: 0.3,
    lamp: 1.4,
    rim: 0.9,
    rimInk: 0x9f_c8_ff,
    shadow: 0.7,
    sky: 0x9c_b8_ff,
    skyFrom: 0x3a_58_b8,
    skyPower: 1.5,
    spill: 0x7f_a8_ff,
    sun: 0xc8_d8_ff,
    sunPower: 1.2,
  },
} as const satisfies Record<string, Light>;
