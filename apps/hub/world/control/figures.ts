import type { ControlAtlas, Muzzle } from "@/world/control/atlas";
import type { Staff } from "@/world/control/choices";
import { HEADS } from "@/world/control/heads";
import type { Made } from "@/world/control/heads";
import { ROOM } from "@/world/control/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import { createMesher } from "@/world/town/mesher";
import type { Character } from "@/world/town/trade";

const { PI } = Math;
const CHEST = { middle: 0.45, reach: [0.27, 0.25, 0.2] } as const;
const WHITE = 0xff_ff_ff;
const SHIRT = 0xfb_f7_ee;
const NAVY = 0x34_44_60;

const FURS = {
  capybara: [0x9a_6a_3e, 0xae_7e_4c, 0x86_5a_36],
  cat: [0xf2_e2_c4, 0xe4_cc_a4, 0xf8_f0_e2, 0xcf_c6_c0],
  dog: [0xd8_a0_58, 0xe8_c0_88, 0xb8_84_50],
  elephant: [0x92_a4_bc, 0xa8_b4_c4, 0x80_94_a8],
  fox: [0xf0_86_24, 0xe0_74_1c, 0xf6_9c_44, 0xc8_68_28],
  owl: [0x8a_64_40, 0xa0_7c_54, 0x74_58_44],
  rabbit: [0xf4_ee_e6, 0xd8_c4_ac, 0xb8_a8_9c],
} satisfies Record<Staff, readonly number[]>;

const REACH = {
  capybara: [0.36, 0.31, 0.34],
  cat: [0.36, 0.32, 0.32],
  dog: [0.36, 0.32, 0.32],
  elephant: [0.37, 0.33, 0.32],
  fox: [0.36, 0.32, 0.32],
  owl: [0.38, 0.33, 0.31],
  rabbit: [0.33, 0.31, 0.31],
} as const satisfies Record<Staff, Build["reach"]>;

const MUZZLE = {
  capybara: null,
  cat: "cat",
  dog: "dog",
  elephant: null,
  fox: "fox",
  owl: "beak",
  rabbit: "plain",
} satisfies Record<Staff, Muzzle | null>;

type Wear = (made: Made) => void;

const torso = (
  { isFine, m }: Made,
  ink: number,
  below: number,
  tint: number,
  sleeve = ink
) => {
  const { middle, reach } = CHEST;
  const [x, y, z] = reach;

  m.ball(1, ink, {
    at: [0, middle, 0],
    rings: isFine ? 6 : 5,
    scale: reach,
    sides: isFine ? 11 : 7,
    tint,
  });
  m.ball(1, below, {
    at: [0, middle - y * 0.62, 0],
    rings: 4,
    scale: [x * 0.92, y * 0.52, z * 0.96],
    sides: isFine ? 9 : 6,
  });

  for (const side of [-1, 1]) {
    m.ball(1, sleeve, {
      at: [side * x * 0.92, middle + 0.02, 0.06],
      rings: 4,
      scale: [0.09, 0.11, 0.1],
      sides: 7,
      tint: sleeve === ink ? tint : 0,
    });
  }
};

const collar = ({ m }: Made, ink: number) => {
  for (const side of [-1, 1]) {
    m.group(
      {
        at: [side * 0.07, CHEST.middle + 0.18, 0.145],
        turn: [-0.5, side * 0.3, side * 0.5],
      },
      () => {
        m.box([0.14, 0.06, 0.03], ink, {});
      }
    );
  }
};

const headset = ({ m, middle, reach }: Made) => {
  const [x, y] = reach;
  const steps = 10;

  for (let step = 0; step < steps; step += 1) {
    const at = (index: number) => {
      const angle = -PI / 2 + (PI * index) / steps;

      return [
        Math.sin(angle) * (x + 0.03),
        middle + Math.cos(angle) * (y + 0.035),
        -0.02,
      ] as const;
    };

    m.bar(at(step), at(step + 1), 0.026, ROOM.coal, { sides: 5 });
  }

  for (const side of [-1, 1]) {
    m.cyl(0.105, 0.075, ROOM.amber, {
      at: [side * (x + 0.02), middle - 0.03, 0],
      sides: 10,
      turn: [0, 0, PI / 2],
    });
  }

  m.bar(
    [x + 0.02, middle - 0.08, 0.05],
    [x * 0.62, middle - 0.2, 0.33],
    0.014,
    ROOM.coal,
    { sides: 4 }
  );
  m.ball(0.035, ROOM.coal, {
    at: [x * 0.62, middle - 0.2, 0.33],
    rings: 3,
    sides: 6,
  });
};

const director: Wear = (made) => {
  const { m } = made;

  torso(made, SHIRT, NAVY, 0);
  m.ball(1, ROOM.walnutPale, {
    at: [0, CHEST.middle - 0.04, -0.012],
    rings: 5,
    scale: [0.276, 0.2, 0.2],
    sides: 10,
  });
  collar(made, WHITE);
  m.box([0.075, 0.23, 0.02], WHITE, {
    at: [0, CHEST.middle + 0.03, 0.2],
    tint: 1,
    turn: [0.02, 0, 0],
  });
  headset(made);
};

const hoodie: Wear = (made) => {
  const { m } = made;

  torso(made, WHITE, 0x54_68_80, 1);
  m.ball(1, 0xe4_e4_e4, {
    at: [0, CHEST.middle + 0.17, -0.13],
    rings: 4,
    scale: [0.2, 0.12, 0.12],
    sides: 9,
    tint: 1,
  });

  for (const side of [-1, 1]) {
    m.bar(
      [side * 0.05, CHEST.middle + 0.15, 0.17],
      [side * 0.06, CHEST.middle - 0.02, 0.215],
      0.012,
      SHIRT,
      { sides: 3 }
    );
  }
};

const labCoat: Wear = (made) => {
  const { m, middle, reach } = made;

  torso(made, WHITE, SHIRT, 1, SHIRT);

  for (const side of [-1, 1]) {
    m.ball(1, SHIRT, {
      at: [side * 0.13, CHEST.middle - 0.05, 0.005],
      rings: 6,
      scale: [0.165, 0.28, 0.215],
      sides: 9,
    });
    m.box([0.08, 0.13, 0.02], shade(SHIRT, 0.86), {
      at: [side * 0.09, CHEST.middle + 0.1, 0.19],
      turn: [-0.3, side * 0.3, side * 0.4],
    });
  }

  m.box([0.03, 0.09, 0.02], ROOM.amber, {
    at: [0.14, CHEST.middle + 0.02, 0.215],
  });
  m.bar(
    [reach[0] * 0.98, middle + 0.06, 0.16],
    [reach[0] * 0.9, middle + 0.14, -0.14],
    0.02,
    ROOM.amber,
    { sides: 5 }
  );
};

const ground: Wear = (made) => {
  const { m, middle, reach } = made;

  torso(made, ROOM.sage, 0x4c_5c_54, 0);
  m.ball(1, ROOM.amber, {
    at: [0, CHEST.middle - 0.01, 0],
    rings: 5,
    scale: [0.279, 0.22, 0.208],
    sides: 10,
  });
  m.box([0.05, 0.36, 0.02], 0xfa_f6_d8, {
    at: [0.1, CHEST.middle - 0.02, 0.196],
    glow: 0.5,
  });
  m.box([0.05, 0.36, 0.02], 0xfa_f6_d8, {
    at: [-0.1, CHEST.middle - 0.02, 0.196],
    glow: 0.5,
  });
  m.ball(1, WHITE, {
    at: [0, middle + reach[1] * 0.5, -0.02],
    rings: 5,
    scale: [reach[0] * 0.8, 0.2, reach[2] * 0.86],
    sides: 12,
    tint: 1,
  });
  m.box([0.34, 0.025, 0.2], WHITE, {
    at: [0, middle + reach[1] * 0.56, 0.33],
    bevel: 0.01,
    tint: 1,
    turn: [0.16, 0, 0],
  });
};

const engineer: Wear = (made) => {
  const { m, middle, reach } = made;
  const suit = 0xf0_7c_34;

  torso(made, 0x3c_78_8c, 0x3c_78_8c, 0);
  m.box([0.27, 0.05, 0.42], ROOM.coal, {
    at: [0, CHEST.middle - 0.13, 0],
    bevel: 0.01,
  });
  m.box([0.1, 0.07, 0.02], WHITE, {
    at: [0.1, CHEST.middle + 0.06, 0.2],
    tint: 1,
  });
  collar(made, suit);
  m.ball(1, ROOM.amber, {
    at: [0, middle + reach[1] * 0.42, 0],
    rings: 6,
    scale: [reach[0] * 0.92, 0.27, reach[2] * 0.98],
    sides: 14,
  });
  m.cyl(reach[0] * 1.02, 0.03, ROOM.amber, {
    at: [0, middle + reach[1] * 0.44, 0.03],
    sides: 14,
  });
  m.box([0.08, 0.05, 0.5], shade(ROOM.amber, 1.12), {
    at: [0, middle + reach[1] * 0.42 + 0.23, -0.01],
    bevel: 0.02,
  });
};

const cardigan: Wear = (made) => {
  const { m, middle, reach } = made;

  torso(made, 0xd8_9a_44, 0x4c_44_40, 0);
  m.ball(1, SHIRT, {
    at: [0, CHEST.middle + 0.04, 0.045],
    rings: 5,
    scale: [0.12, 0.2, 0.17],
    sides: 8,
  });

  for (const y of [-0.1, -0.02, 0.06]) {
    m.ball(0.02, ROOM.walnutDark, {
      at: [0.09, CHEST.middle + y, 0.2],
      rings: 3,
      sides: 5,
    });
  }

  m.ball(1, WHITE, {
    at: [0, middle + reach[1] * 0.42, -0.03],
    rings: 5,
    scale: [reach[0] * 0.86, 0.29, reach[2] * 0.92],
    sides: 12,
    tint: 1,
  });
  m.lathe(
    [
      [reach[0] * 0.9, 0],
      [reach[0] * 0.92, 0.08],
    ],
    12,
    0xe8_e8_e8,
    { at: [0, middle + reach[1] * 0.4, -0.03], tint: 1 }
  );
  m.ball(0.08, SHIRT, {
    at: [0, middle + reach[1] * 0.42 + 0.3, -0.03],
    rings: 4,
    sides: 7,
  });
};

const OUTFITS = [
  { hasGlasses: false, wear: director },
  { hasGlasses: true, wear: hoodie },
  { hasGlasses: true, wear: labCoat },
  { hasGlasses: false, wear: ground },
  { hasGlasses: false, wear: engineer },
  { hasGlasses: false, wear: cardigan },
] as const;

const LOOKS = 12;
const cast = new WeakMap<ControlAtlas, Map<string, Character>>();

/** One of the staff. `seed` says which of its kind: what it wears, how large its head is and its shade. */
export const characterOf = (
  staff: Staff,
  seed: number,
  atlas: ControlAtlas
): Character => {
  const look = Math.floor(seed * 7919) % LOOKS;
  const id = `${staff}:${look}`;
  const known = cast.get(atlas) ?? new Map<string, Character>();
  const had = known.get(id);

  if (had !== undefined) {
    return had;
  }

  const furs = FURS[staff];
  const fur = furs[look % furs.length] ?? furs[0];
  const { hasGlasses, wear } = OUTFITS[look % OUTFITS.length] ?? OUTFITS[0];
  const by = 0.95 + chance(look * 13 + 5) * 0.12;
  const [x, y, z] = REACH[staff];
  const muzzle = MUZZLE[staff];

  const build = {
    chest: CHEST,
    limb: fur,
    middle: 0.92,
    reach: [x * by, y * (2 - by), z * by],
    tall: 1.28,
  } satisfies Build;

  const mask =
    muzzle === null ? undefined : hasGlasses ? `${muzzle}+glasses` : muzzle;

  const character = {
    build,
    id,
    mask,
    geometry: (isFine) => {
      const m = createMesher(atlas.white);

      const made = {
        fur,
        isFine,
        m,
        middle: build.middle,
        reach: build.reach,
      } satisfies Made;

      wear(made);
      m.ball(1, fur, {
        at: [0, build.middle, 0],
        rings: isFine ? 8 : 5,
        scale: build.reach,
        sides: isFine ? 14 : 8,
      });
      HEADS[staff](made);

      return m.build();
    },
  } satisfies Character;

  known.set(id, character);
  cast.set(atlas, known);

  return character;
};

/** An arm with its sleeve turned up, in the colour of whose it is. */
export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 7 : 4;

  m.bar([0, 0.02, 0], [0, -0.36, 0], 0.056, WHITE, {
    end: 0.05,
    sides,
    tint: 1,
  });
  m.ball(0.072, WHITE, {
    sides,
    at: [0, -0.4, 0.01],
    rings: isFine ? 5 : 3,
    tint: 1,
  });

  return m.build();
};

export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.04, 0], [0, -0.16, 0], 0.08, WHITE, {
    end: 0.07,
    sides: isFine ? 7 : 4,
    tint: 1,
  });
  m.box([0.15, 0.08, 0.24], 0x3a_40_4c, {
    at: [0, -0.19, 0.045],
    bevel: isFine ? 0.03 : 0,
  });
  m.box([0.155, 0.025, 0.245], SHIRT, { at: [0, -0.222, 0.045] });

  return m.build();
};
