/**
 * What the page's HTML cannot know, set before the browser first paints it: the theme, whether the
 * sidebar is folded, that the address is not Home's, and which areas a person took out of the
 * sidebar. The rule for those holds only for the HTML's guess at the sidebar, so it ends once the
 * page has read the choice itself.
 */
export const SET_SHELL = `try{const theme=localStorage.getItem("devbox.theme");if(theme==="light"||theme==="dark")document.documentElement.dataset.theme=theme}catch{}let side="shown",gone;try{if(localStorage.getItem("devbox.side")==="folded")side="folded";gone=(localStorage.getItem("devbox.hidden")||"").split(" ").filter(to=>to&&!location.hash.startsWith(to)).map(to=>\`[href="\${to}"]\`).join()}catch{}if(gone){const style=document.createElement("style");style.textContent=\`.side [data-guess] a:is(\${gone}),.side [data-guess]>div:not(:has(a:not(\${gone}))){display:none}\`;document.head.append(style)}const shell=document.querySelector(".shell");shell?.setAttribute("data-side",side);const at=location.hash.match(/^#\\/?([^/?]+)/);if(at)shell?.setAttribute("data-elsewhere",at[1])`;
