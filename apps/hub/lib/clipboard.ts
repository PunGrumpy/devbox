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
