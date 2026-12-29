import { seedOf } from "@/world/engine/motion";

const APPS = new Map(
  Object.entries({
    cursor: 0xe0_dc_cf,
    herdr: 0x2c_8f_63,
    orca: 0x1f_86_b8,
    rex: 0x8a_5b_d1,
    t3: 0x24_30_4f,
    terminal: 0x4c_56_70,
    tmux: 0x2f_9d_8f,
    vscode: 0x2c_7b_d0,
    warp: 0x5a_78_d8,
    zellij: 0xd9_9a_25,
  })
);

const OTHER_APPS = [0x3f_7d_6a, 0x7d_6b_b0, 0xb9_8a_3a, 0x3f_6f_a8];

/** The colour of an app, for the bench where its agents work and for what each of them wears. */
export const appInk = (host: string) =>
  APPS.get(host) ??
  OTHER_APPS[Math.floor(seedOf(host) * OTHER_APPS.length)] ??
  0x4c_56_70;
