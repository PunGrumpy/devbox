import "./fetch";
import { createRoot } from "react-dom/client";

import { Hub } from "@/components/hub";
import { PopupStyles } from "@/components/popup-styles";

createRoot(document.querySelector("#root")!).render(
  <>
    <Hub />
    <PopupStyles />
  </>
);
