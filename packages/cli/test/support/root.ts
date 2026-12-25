/** What a command did, once it ended. */
export interface Ended {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `argv` in `cwd` with nothing to read, and waits until it ends. */
export const ran = async (
  argv: readonly string[],
  {
    cwd = "/",
    env = process.env,
  }: {
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string | undefined>>;
  } = {}
) => {
  const child = Bun.spawn([...argv], {
    cwd,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { code, stdout, stderr } satisfies Ended;
};

/** Runs a command as root, and fails where sudo would ask for a password. */
export const sudo = async (...args: readonly string[]) =>
  await ran(["sudo", "-n", ...args]);

export const stdoutOf = async (argv: readonly string[]) => {
  const { stdout } = await ran(argv);

  return stdout.trim();
};

/** What a command run as root prints. */
export const sudoSays = async (...args: readonly string[]) =>
  await stdoutOf(["sudo", "-n", ...args]);

/** Whether sudo asks for no password here. */
export const sudoAsksNothing = async () => {
  if (Bun.which("sudo") === null) {
    return false;
  }

  const { code } = await ran(["sudo", "-n", "true"]);

  return code === 0;
};
