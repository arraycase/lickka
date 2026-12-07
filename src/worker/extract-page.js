/*
 * Runs inside the captured page (plain JS on purpose: it is sent to the browser as a string).
 * Returns sections, components, design tokens and text, with boxes in CSS pixels relative
 * to the top-left of the document.
 */
(function extractPage(opts) {
  const maxHeight = opts.maxHeight || 15000;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const sx = window.scrollX;
  const sy = window.scrollY;
  const docH = Math.min(document.documentElement.scrollHeight, maxHeight);

  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
  };
  const styleOf = (el) => getComputedStyle(el);
  const isVisible = (el) => {
    const cs = styleOf(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const transparent = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c);
  const clean = (s, n) => (s || "").replace(/\s+/g, " ").trim().slice(0, n);
  const cleanHtml = (el, n) => {
    const c = el.cloneNode(true);
    c.querySelectorAll("script,style,noscript,iframe,svg *:not(path):not(g):not(circle):not(rect)").forEach((x) => x.remove());
    let html = c.outerHTML.replace(/\s(data-[\w-]+|on\w+)="[^"]*"/g, "").replace(/\s{2,}/g, " ");
    return html.length > n ? html.slice(0, n) + "<!-- truncated -->" : html;
  };

  /* ---------------------------------------------------------- sections */
  const blockKids = (el) =>
    Array.from(el.children).filter((c) => {
      if (!isVisible(c)) return false;
      const r = rectOf(c);
      return r.h >= 24 && r.w >= vw * 0.5 && r.y < docH;
    });

  const findContainer = (el) => {
    let cur = el;
    for (let i = 0; i < 12; i++) {
      const kids = blockKids(cur);
      if (kids.length === 1 && rectOf(kids[0]).h >= rectOf(cur).h * 0.7) cur = kids[0];
      else break;
    }
    return cur;
  };

  const sections = [];
  const visit = (el, depth) => {
    for (const child of blockKids(el)) {
      const r = rectOf(child);
      const kids = blockKids(child);
      const kidsH = kids.reduce((s, k) => s + rectOf(k).h, 0);
      const tag = child.tagName.toLowerCase();
      const isLandmark = ["header", "footer", "nav", "section", "article", "aside"].includes(tag);
      const shouldSplit =
        depth < 5 &&
        kids.length >= 2 &&
        kidsH >= r.h * 0.6 &&
        (tag === "main" || (!isLandmark && r.h > vh * 1.6) || (tag !== "section" && r.h > vh * 3));
      if (shouldSplit) visit(child, depth + 1);
      else sections.push(child);
    }
  };
  visit(findContainer(document.body), 0);

  // Merge tiny slivers into the previous section and drop invisible ones.
  const sectionOut = [];
  for (const el of sections) {
    const r = rectOf(el);
    if (r.h < 32 || r.y >= docH) continue;
    const tag = el.tagName.toLowerCase();
    const heading = el.querySelector("h1,h2,h3");
    const text = clean(el.innerText, 600);
    const lower = (text + " " + (el.id || "") + " " + (typeof el.className === "string" ? el.className : "")).toLowerCase();
    let guess = "content";
    if (tag === "nav" || el.getAttribute("role") === "navigation") guess = "navigation";
    else if (tag === "header" || (sectionOut.length === 0 && r.h < 140)) guess = "navigation";
    else if (tag === "footer" || el.getAttribute("role") === "contentinfo") guess = "footer";
    else if (el.querySelector("h1") && r.y < vh * 1.2) guess = "hero";
    else if (/pricing|per month|\/mo\b|\/month|billed/.test(lower)) guess = "pricing";
    else if (/faq|frequently asked/.test(lower) || el.querySelectorAll("details").length >= 3) guess = "faq";
    else if (/testimonial|what (our )?customers|loved by|reviews?\b/.test(lower)) guess = "testimonials";
    else if (/trusted by|used by|logos?/.test(lower) && el.querySelectorAll("img,svg").length >= 4 && r.h < 400) guess = "logo-cloud";
    else if (el.querySelector("form input[type=email]") && r.h < 600) guess = "newsletter";
    sectionOut.push({
      x: 0,
      y: Math.max(0, r.y),
      w: Math.min(vw, Math.max(r.w, vw)),
      h: Math.min(r.h, docH - Math.max(0, r.y)),
      tag,
      role: el.getAttribute("role"),
      id: el.id || null,
      heading: heading ? clean(heading.innerText, 160) : null,
      guess,
      text,
      html: cleanHtml(el, 20000),
    });
  }
  // Fallback: no usable structure → viewport-sized slices.
  if (sectionOut.length < 2 && docH > vh * 1.5) {
    sectionOut.length = 0;
    for (let y = 0; y < docH; y += vh)
      sectionOut.push({ x: 0, y, w: vw, h: Math.min(vh, docH - y), tag: "slice", role: null, id: null, heading: null, guess: "content", text: "", html: "" });
  }

  /* -------------------------------------------------------- components */
  const STYLE_KEYS = [
    "color", "backgroundColor", "backgroundImage", "fontFamily", "fontSize", "fontWeight",
    "lineHeight", "letterSpacing", "textTransform", "borderRadius", "borderTopWidth",
    "borderTopColor", "borderTopStyle", "boxShadow", "paddingTop", "paddingRight",
    "paddingBottom", "paddingLeft", "gap", "opacity", "backdropFilter",
  ];
  const pickStyles = (el) => {
    const cs = styleOf(el);
    const out = {};
    for (const k of STYLE_KEYS) {
      const v = cs[k];
      if (v && v !== "none" && v !== "normal" && v !== "0px" && !(k === "backgroundColor" && transparent(v)) && !(k === "opacity" && v === "1"))
        out[k] = v;
    }
    return out;
  };

  const candidates = [];
  const add = (el, type) => {
    if (!isVisible(el)) return;
    const r = rectOf(el);
    if (r.y >= docH || r.w < 8 || r.h < 8) return;
    candidates.push({ el, type, r });
  };
  const looksLikeButton = (el) => {
    const cs = styleOf(el);
    const r = el.getBoundingClientRect();
    const filled = !transparent(cs.backgroundColor) || cs.backgroundImage !== "none";
    const bordered = parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== "none";
    return (filled || bordered) && r.height >= 24 && r.height <= 88 && r.width <= 420 && clean(el.innerText, 60).length > 0;
  };

  document.querySelectorAll("button, [role=button], a, input[type=submit], input[type=button]").forEach((el) => {
    if (el.tagName === "A" && !looksLikeButton(el)) return;
    const hasText = clean(el.innerText || el.value, 40).length > 0;
    add(el, hasText ? "button" : "icon-button");
  });
  document.querySelectorAll("input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select").forEach((el) => {
    const t = (el.getAttribute("type") || "").toLowerCase();
    const type =
      el.tagName === "TEXTAREA" ? "text-field" :
      el.tagName === "SELECT" ? "select" :
      t === "checkbox" ? (el.getAttribute("role") === "switch" ? "switch" : "checkbox") :
      t === "radio" ? "radio-button" : t === "range" ? "slider" : t === "search" ? "search-bar" : "text-field";
    add(el, type);
  });
  document.querySelectorAll("[role=switch]").forEach((el) => add(el, "switch"));
  document.querySelectorAll("nav, [role=navigation]").forEach((el) => add(el, "top-navigation-bar"));
  document.querySelectorAll("[role=tablist]").forEach((el) => add(el, "tab"));
  document.querySelectorAll("table").forEach((el) => add(el, "table"));
  document.querySelectorAll("form").forEach((el) => add(el, "form"));
  document.querySelectorAll("details").forEach((el) => add(el, "accordion"));
  document.querySelectorAll("dialog[open], [role=dialog]").forEach((el) => add(el, "dialog"));
  document.querySelectorAll("[aria-label*=breadcrumb i], nav ol").forEach((el) => add(el, "breadcrumbs"));
  document.querySelectorAll("progress, [role=progressbar]").forEach((el) => add(el, "progress-indicator"));
  document.querySelectorAll("img").forEach((el) => {
    const cs = styleOf(el);
    const r = el.getBoundingClientRect();
    if (r.width <= 96 && Math.abs(r.width - r.height) < 4 && (cs.borderRadius.includes("50%") || parseFloat(cs.borderRadius) >= r.width / 2 - 1))
      add(el, "avatar");
  });
  // Cards and badges: walk generic containers.
  const all = document.body.querySelectorAll("div, li, article, span, a");
  let scanned = 0;
  for (const el of all) {
    if (++scanned > 6000) break;
    const cs = styleOf(el);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const r = el.getBoundingClientRect();
    if (r.width === 0) continue;
    const filled = !transparent(cs.backgroundColor);
    const bordered = parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== "none";
    const shadow = cs.boxShadow && cs.boxShadow !== "none";
    if (radius >= 4 && (filled || bordered || shadow)) {
      if (r.width >= 140 && r.width <= vw * 0.66 && r.height >= 90 && r.height <= 900 && el.children.length >= 1) add(el, "card");
      else if (r.height <= 32 && r.width <= 200 && clean(el.innerText, 30).length > 0 && el.children.length <= 2) add(el, "badge");
    }
  }

  // Remove nested duplicates of the same type and cap repeats per visual signature.
  const chosen = [];
  const seen = new Map();
  for (const c of candidates) {
    if (chosen.some((o) => o.type === c.type && (o.el.contains(c.el) || c.el.contains(o.el)))) continue;
    const st = pickStyles(c.el);
    const sig = [c.type, st.backgroundColor, st.color, st.borderRadius, st.fontSize, Math.round(c.r.w / 16), Math.round(c.r.h / 8)].join("|");
    const n = seen.get(sig) || 0;
    if (n >= 2) continue;
    seen.set(sig, n + 1);
    chosen.push({ ...c, styles: st });
    if (chosen.length >= (opts.maxComponents || 60)) break;
  }
  const components = chosen.map((c) => ({
    type: c.type,
    x: c.r.x, y: c.r.y, w: c.r.w, h: c.r.h,
    text: clean(c.el.innerText || c.el.value || c.el.getAttribute("aria-label") || c.el.getAttribute("placeholder"), 120),
    styles: c.styles,
    html: cleanHtml(c.el, 6000),
  }));

  /* ------------------------------------------------------------ tokens */
  const counter = () => new Map();
  const inc = (m, k) => k && m.set(k, (m.get(k) || 0) + 1);
  const textColors = counter(), bgColors = counter(), borderColors = counter(), fonts = counter(),
    sizes = counter(), weights = counter(), lineHeights = counter(), radii = counter(),
    shadows = counter(), spacing = counter();
  let n = 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (++n > 8000) break;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.top + sy > docH) continue;
    const cs = styleOf(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const hasOwnText = Array.from(el.childNodes).some((x) => x.nodeType === 3 && x.textContent.trim());
    if (hasOwnText) {
      inc(textColors, cs.color);
      inc(fonts, cs.fontFamily.split(",")[0].replace(/["']/g, "").trim());
      inc(sizes, cs.fontSize);
      inc(weights, cs.fontWeight);
      inc(lineHeights, cs.lineHeight);
    }
    if (!transparent(cs.backgroundColor)) inc(bgColors, cs.backgroundColor);
    if (parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== "none") inc(borderColors, cs.borderTopColor);
    if (parseFloat(cs.borderTopLeftRadius) > 0) inc(radii, cs.borderTopLeftRadius);
    if (cs.boxShadow !== "none") inc(shadows, cs.boxShadow);
    for (const k of ["paddingTop", "paddingLeft", "marginTop", "rowGap", "columnGap"]) {
      const v = cs[k];
      if (v && v !== "0px" && v !== "normal" && v !== "auto") inc(spacing, v);
    }
  }
  const top = (m, k) =>
    Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, k).map(([value, count]) => ({ value, count }));

  const cssVariables = {};
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try { rules = sheet.cssRules; } catch (e) { continue; }
      for (const rule of Array.from(rules || [])) {
        if (!rule.selectorText || !/^(:root|html|body)\b/.test(rule.selectorText)) continue;
        for (const prop of Array.from(rule.style)) {
          if (prop.startsWith("--") && Object.keys(cssVariables).length < 300)
            cssVariables[prop] = rule.style.getPropertyValue(prop).trim();
        }
      }
    }
  } catch (e) {}

  const metaContent = (sel) => document.querySelector(sel)?.getAttribute("content") || null;
  return {
    title: document.title,
    url: location.href,
    viewport: { w: vw, h: vh },
    docWidth: document.documentElement.scrollWidth,
    docHeight: document.documentElement.scrollHeight,
    meta: {
      description: metaContent("meta[name=description]") || metaContent("meta[property='og:description']"),
      themeColor: metaContent("meta[name=theme-color]"),
      ogImage: metaContent("meta[property='og:image']"),
      lang: document.documentElement.lang || null,
      siteName: metaContent("meta[property='og:site_name']") || metaContent("meta[name=application-name]"),
      icons: [...document.querySelectorAll("link[rel~=icon], link[rel~=apple-touch-icon], link[rel~=apple-touch-icon-precomposed], link[rel~=mask-icon]")]
        .map((l) => ({
          href: l.href,
          rel: l.getAttribute("rel"),
          size: parseInt((l.getAttribute("sizes") || "0").split(/x/i)[0], 10) || 0,
          type: l.getAttribute("type") || "",
        }))
        .filter((i) => i.href && !i.href.startsWith("data:text")),
    },
    sections: sectionOut.slice(0, 40),
    components,
    tokens: {
      colors: { text: top(textColors, 12), background: top(bgColors, 12), border: top(borderColors, 8) },
      fonts: top(fonts, 6),
      fontSizes: top(sizes, 14),
      fontWeights: top(weights, 6),
      lineHeights: top(lineHeights, 8),
      radii: top(radii, 8),
      shadows: top(shadows, 6),
      spacing: top(spacing, 14),
      cssVariables,
    },
    text: clean(document.body.innerText, 5000),
  };
})
