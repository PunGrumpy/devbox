/**
 * What `record` holds under `name`, a name that came from a machine. Undefined for one it was never
 * given, `constructor` and `__proto__` among them, which every object answers to.
 */
export const own = <V>(
  record: Readonly<Record<string, V>> | undefined,
  name: string
) =>
  record !== undefined && Object.hasOwn(record, name)
    ? record[name]
    : undefined;
