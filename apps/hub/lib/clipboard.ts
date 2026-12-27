const fallbackCopy = (text: string) => {
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(area);
  area.select();
  // oxlint-disable-next-line typescript/no-deprecated -- the only copy that works on plain http
  const copied = document.execCommand("copy");

  area.remove();

  return copied;
};

/**
 * `navigator.clipboard` needs a secure context, and a hub on a Tailscale address is plain http.
 * Says whether the text was copied, since a browser can refuse either way.
 */
export const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return fallbackCopy(text);
  }
};

const plain = async (coming: Promise<string | null>) => {
  const text = await coming;

  if (text === null) {
    throw new Error("Nothing came to copy.");
  }

  return new Blob([text], { type: "text/plain" });
};

const write = async (blob: Promise<Blob>) => {
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
};

/**
 * Copies a text the hub is still to answer with, or nothing when it is null. Safari copies only
 * during the press itself, so the clipboard gets the promise and not the text.
 */
export const copyComing = async (coming: Promise<string | null>) => {
  const blob = plain(coming);

  try {
    await Promise.all([blob, write(blob)]);

    return true;
  } catch {
    const text = await coming;

    return text !== null && (await copyText(text));
  }
};
