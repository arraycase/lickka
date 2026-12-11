/**
 * Tells whether something on screen actually moved during an interaction, so we only keep clips
 * worth watching (like a gallery would). Installed into every page before its scripts run.
 *
 * It counts, among elements visible in the viewport:
 * - elements whose style/class/state attributes changed (JS animation libraries, reveal classes),
 * - nodes added (menus, dropdowns, modals),
 * - CSS animations, transitions and Web Animations that started running.
 * A short "baseline" before each clip records what moves on its own (marquees, tickers, looping
 * videos' wrappers) so those don't make every clip look interesting.
 */
import type { Page } from "playwright";

export const MOTION_SCRIPT = `(() => {
  if (window.__motion) return;
  let idle = new WeakSet(), seen = new WeakSet(), anims = new WeakSet();
  let baselining = false, elements = 0, added = 0, animations = 0, mutations = 0;
  const visible = (el) => {
    if (!el || !el.getBoundingClientRect || el.id === "__rec_cursor") return false;
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width * r.height > 100;
  };
  const hit = (el) => {
    if (baselining) { idle.add(el); return; }
    if (idle.has(el)) return;
    mutations++;
    if (!seen.has(el)) { seen.add(el); elements++; }
  };
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!visible(el)) continue;
      if (m.type === "childList") {
        for (const n of m.addedNodes) if (n.nodeType === 1 && visible(n)) { if (!baselining) added++; hit(n); }
      } else hit(el);
    }
  });
  const start = () => mo.observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["style", "class", "data-state", "aria-expanded", "aria-selected", "hidden", "open", "data-active"],
  });
  if (document.documentElement) start(); else addEventListener("DOMContentLoaded", start);
  setInterval(() => {
    for (const a of (document.getAnimations ? document.getAnimations() : [])) {
      if (a.playState !== "running" || anims.has(a)) continue;
      const t = a.effect && a.effect.target;
      if (!visible(t)) continue;
      anims.add(a);
      if (baselining) idle.add(t); else if (!idle.has(t)) animations++;
    }
  }, 100);
  window.__motion = {
    baseline(on) { baselining = on; },
    reset() { seen = new WeakSet(); elements = 0; added = 0; animations = 0; mutations = 0; },
    read() { return { elements, added, animations, mutations }; },
  };
})();`;

export interface Motion {
  elements: number;
  added: number;
  animations: number;
  mutations: number;
}

const NONE: Motion = { elements: 0, added: 0, animations: 0, mutations: 0 };

/** Watch what moves on its own for a moment, then start counting from zero. */
export async function motionBaseline(page: Page, ms = 600) {
  await page.evaluate(() => (window as unknown as { __motion?: { baseline(on: boolean): void } }).__motion?.baseline(true)).catch(() => {});
  await page.waitForTimeout(ms);
  await page
    .evaluate(() => {
      const m = (window as unknown as { __motion?: { baseline(on: boolean): void; reset(): void } }).__motion;
      m?.baseline(false);
      m?.reset();
    })
    .catch(() => {});
}

export async function motionReset(page: Page) {
  await page.evaluate(() => (window as unknown as { __motion?: { reset(): void } }).__motion?.reset()).catch(() => {});
}

export async function motionRead(page: Page): Promise<Motion> {
  return (
    (await page.evaluate(() => (window as unknown as { __motion?: { read(): Motion } }).__motion?.read() ?? null).catch(() => null)) ?? NONE
  );
}

/** Something worth a clip happened: several elements changed, something appeared, or animations ran. */
export function moved(m: Motion, strict = false) {
  // Strict (hover, cursor, scroll reveals): visible elements themselves must change, not just
  // animations ticking somewhere.
  return strict
    ? m.elements >= 4 || m.added >= 2 || (m.elements >= 2 && m.animations >= 3)
    : m.elements >= 3 || m.added >= 1 || (m.elements >= 1 && m.animations >= 2);
}
