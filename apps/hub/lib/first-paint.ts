import { AREA_GROUPS, currentOf } from "@/lib/nav";
import { FIRST_WORDS, hrefOf, parseRoute } from "@/lib/route";

const AREAS = AREA_GROUPS.flatMap(({ areas }) => areas);

const HELD_BY = Object.fromEntries(
  FIRST_WORDS.flatMap((word) => {
    const open = parseRoute(word);
    const area = AREAS.find(({ to }) => currentOf(open, to) !== undefined);
    const href = area === undefined ? "" : hrefOf(area.to);

    return href === `#/${word}` ? [] : [[word, href]];
  })
);

/**
 * What the page's HTML cannot know, set before the browser first paints it: the theme, whether the
 * sidebar is folded, that the address is not Home's or is one thing's, and which areas a person took out of the
 * sidebar. The rule for those holds only for the HTML's guess at the sidebar, so it ends once the
 * page has read the choice itself. The area that holds the open page stays, also where the address
 * starts with another word than the area's own.
 */
export const SET_SHELL = `try{const theme=localStorage.getItem("devbox.theme");if(theme==="light"||theme==="dark")document.documentElement.dataset.theme=theme}catch{}let side="shown",gone;const at=location.hash.match(/^#\\/?([^/?]+)/)?.[1];try{if(localStorage.getItem("devbox.side")==="folded")side="folded";gone=(localStorage.getItem("devbox.hidden")||"").split(" ").filter(to=>to&&to!==(${JSON.stringify(HELD_BY)}[at]??"#/"+at)).map(to=>\`[href="\${to}"]\`).join()}catch{}if(gone){const style=document.createElement("style");style.textContent=\`.side [data-guess] a:is(\${gone}),.side [data-guess]>div:not(:has(a:not(\${gone}))){display:none}\`;document.head.append(style)}const shell=document.querySelector(".shell");shell?.setAttribute("data-side",side);if(at)shell?.setAttribute("data-elsewhere",/^#\\/?(machines\\/[^?]|(databases|projects)\\/[^/?]+\\/[^/?]+(?![^/?]|\\/change(?![^/?])))/.test(location.hash)?"places":at)`;
