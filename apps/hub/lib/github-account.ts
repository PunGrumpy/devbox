/**
 * GitHub's address with its account picker, for somebody signed in there as another account.
 * `login` is the one to offer first, if any.
 */
export const pickingAccount = (address: string, login: string | null) => {
  const url = new URL(address);
  url.searchParams.set("prompt", "select_account");

  if (login !== null) {
    url.searchParams.set("login", login);
  }

  return url.href;
};
