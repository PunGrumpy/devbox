import { z } from "zod";

/** What an answer of the hub is before the page knows its shape. */
export type Json = z.core.util.JSONType;

interface Fields {
  [name: string]: Json;
}

/** Takes an answer as it came, to be read by a schema later. */
export const jsonSchema = z.custom<Json>(() => true);

const isFields = (value: Json | undefined): value is Fields =>
  value instanceof Object && !Array.isArray(value);

type Keep = (had: Json | undefined, next: Json) => Json;

const keepItems = (had: Json[], next: Json[]) => {
  let isSame = had.length === next.length;

  for (const [index, item] of next.entries()) {
    const kept = keepSame(had[index], item);

    next[index] = kept;
    isSame &&= kept === had[index];
  }

  return isSame ? had : next;
};

const keepFields = (had: Fields, next: Fields) => {
  const fields = Object.entries(next);
  let isSame = Object.keys(had).length === fields.length;

  for (const [name, field] of fields) {
    const before = Object.hasOwn(had, name) ? had[name] : undefined;
    const kept = keepSame(before, field);

    next[name] = kept;
    isSame &&= kept === before;
  }

  return isSame ? had : next;
};

/**
 * The answer `next` with every part that says what `had` said put back as the very object `had`
 * holds, so what was made from that part need not be made again. `next` is changed in place.
 */
export const keepSame: Keep = (had, next) => {
  if (Array.isArray(had) && Array.isArray(next)) {
    return keepItems(had, next);
  }

  return isFields(had) && isFields(next) ? keepFields(had, next) : next;
};

/** `schema` that hands back what it made of an object the first time, each time it is given it. */
export const readOnce = <Schema extends z.ZodType>(schema: Schema) => {
  const known = new WeakMap<object, z.output<Schema>>();

  return jsonSchema.transform((raw, context) => {
    const source = raw instanceof Object ? raw : null;
    const before = source === null ? undefined : known.get(source);

    if (before !== undefined) {
      return before;
    }

    const read = schema.safeParse(raw);

    if (!read.success) {
      for (const { message, path } of read.error.issues) {
        context.addIssue({ code: "custom", message, path });
      }

      return z.NEVER;
    }

    if (source !== null) {
      known.set(source, read.data);
    }

    return read.data;
  });
};

/**
 * For `memo`: whether a row drawn again as the clock moves says what it said before. Its other props
 * are the very ones it had, and `ages`, the words it makes of the time, read the same.
 */
export const saysTheSame =
  <Props extends { readonly now: number }>(
    ages: (props: Props) => readonly (string | null)[]
  ) =>
  (had: Props, next: Props) => {
    const before = new Map(Object.entries({ ...had, now: next.now }));

    return (
      Object.entries(next).every(([name, prop]) =>
        Object.is(before.get(name), prop)
      ) && ages(had).join("\n") === ages(next).join("\n")
    );
  };

interface Remembered<Inputs, Value> {
  readonly inputs: Inputs;
  readonly value: Value;
}

/**
 * `make` that works out what it makes of an object once, and hands that back until one of the other
 * things it is given is not the one it was given last.
 */
export const remember = <
  Of extends object,
  Inputs extends readonly unknown[],
  Value,
>(
  make: (of: Of, ...inputs: Inputs) => Value
) => {
  const known = new WeakMap<Of, Remembered<Inputs, Value>>();

  return (of: Of, ...inputs: Inputs) => {
    const before = known.get(of);

    if (
      before?.inputs.every((input, at) => Object.is(input, inputs[at])) === true
    ) {
      return before.value;
    }

    const value = make(of, ...inputs);

    known.set(of, { inputs, value });

    return value;
  };
};
