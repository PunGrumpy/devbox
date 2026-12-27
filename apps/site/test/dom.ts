import { GlobalRegistrator } from "@happy-dom/global-registrator";

/** Gives the tests a page. Bun runs every file in one process, so whichever comes first makes it. */
export const openPage = () => {
  if (!GlobalRegistrator.isRegistered) {
    GlobalRegistrator.register({ url: "https://devbox.example.com/" });
  }
};
