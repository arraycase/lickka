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
      // Fixed/sticky overlays (cookie banners, modals) are not page sections; fixed nav bars are.
      if (styleOf(c).position === "fixed" && r.h > 200) return false;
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

  // Each section is { el, r }: r can differ from el's own box when blocks are merged or trimmed.
  const sections = [];
  // A section heading is a visibly large one: small h2s inside product screenshots don't count.
  const hasHeading = (el) =>
    Array.from(el.querySelectorAll("h1,h2,h3,[role=heading]")).some(
      (h) => isVisible(h) && parseFloat(styleOf(h).fontSize) >= 24,
    );
  const visit = (el, depth) => {
    for (const child of blockKids(el)) {
      const r = rectOf(child);
      // Look through wrappers that hold a single block (e.g. <main><div>…whole page…</div></main>).
      const inner = findContainer(child);
      const kids = blockKids(inner);
      const kidsH = kids.reduce((s, k) => s + rectOf(k).h, 0);
      const tag = child.tagName.toLowerCase();
      const isFooter = tag === "footer" || child.getAttribute("role") === "contentinfo";
      const isLandmark = ["header", "footer", "nav", "section", "article", "aside"].includes(tag);
      const shouldSplit =
        depth < 5 &&
        kids.length >= 2 &&
        kidsH >= r.h * 0.6 &&
        (tag === "main" ||
          (!isLandmark && r.h > vh * 1.6) ||
          (tag !== "section" && !isFooter && r.h > vh * 3) ||
          // Very tall block made of several headed parts: those parts are the sections.
          (r.h > vh * 3 && kids.filter((k) => rectOf(k).h > vh * 0.4 && hasHeading(k)).length >= 2));
      if (shouldSplit) {
        visit(inner, depth + 1);
        continue;
      }
      // A tall footer often opens with a call to action ("Get started today"): keep that as its own section.
      if (isFooter && kids.length >= 2 && r.h > vh) {
        const first = findContainer(kids[0]);
        const fr = rectOf(kids[0]);
        if (hasHeading(first) && first.querySelector("a,button") && fr.h < r.h * 0.6 && fr.y - r.y < 40) {
          sections.push({ el: kids[0], r: fr });
          const restY = fr.y + fr.h;
          sections.push({ el: child, r: { x: r.x, y: restY, w: r.w, h: r.y + r.h - restY } });
          continue;
        }
      }
      sections.push({ el: child, r });
    }
  };
  visit(findContainer(document.body), 0);

  // Merge neighbours into bigger, meaningful sections.
  const union = (a, b) => {
    const y = Math.min(a.y, b.y);
    return { x: Math.min(a.x, b.x), y, w: Math.max(a.w, b.w), h: Math.max(a.y + a.h, b.y + b.h) - y };
  };
  sections.sort((a, b) => a.r.y - b.r.y);
  const merged = [];
  for (const s of sections) {
    const prev = merged[merged.length - 1];
    if (prev) {
      // Thin bars stacked at the top (announcement bar + nav) form one header.
      const topBars = prev.r.y + prev.r.h <= vh * 0.3 && prev.r.h < 140 && s.r.h < 140 && s.r.y < vh * 0.3;
      // A block with no heading right after the hero (product shot, demo) belongs to the hero.
      const heroBody =
        !prev.heroJoined && !!prev.el.querySelector("h1") && hasHeading(prev.el) && !hasHeading(s.el) && prev.r.y < vh * 1.5;
      if (topBars || heroBody) {
        prev.r = union(prev.r, s.r);
        if (heroBody) prev.heroJoined = true;
        if (topBars && s.el.querySelector("nav")) prev.el = s.el; // classify the merged bar by its nav
        continue;
      }
    }
    // A short strip that is only a heading introduces the block below it: join them.
    if (prev?.intro) {
      prev.r = union(prev.r, s.r);
      prev.el = s.el;
      prev.intro = false;
      continue;
    }
    const intro = s.r.h < 200 && hasHeading(s.el) && s.el.querySelectorAll("img,video,canvas,picture,a,button,input").length <= 1;
    merged.push({ ...s, intro });
  }

  /* ------------------------------------------------- section analysis */
  const toHex = (c) => {
    const m = (c || "").match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    return "#" + m.slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("");
  };
  const lum = (c) => {
    const m = (c || "").match(/[\d.]+/g);
    if (!m) return 1;
    const [r, g, b] = m.map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  const effectiveBg = (el) => {
    for (let cur = el; cur && cur !== document.documentElement; cur = cur.parentElement) {
      const cs = styleOf(cur);
      const gradient = /gradient/.test(cs.backgroundImage || "");
      const image = /url\(/.test(cs.backgroundImage || "");
      if (gradient || image || !transparent(cs.backgroundColor))
        return { color: transparent(cs.backgroundColor) ? null : cs.backgroundColor, gradient, image };
    }
    const root = styleOf(document.documentElement).backgroundColor;
    return { color: transparent(root) ? "rgb(255, 255, 255)" : root, gradient: false, image: false };
  };
  // Largest set of same-width siblings: card grids, feature columns, logo rows.
  const gridInfo = (root) => {
    let best = { cols: 1, items: 0 };
    const els = [root, ...root.querySelectorAll("div,ul,ol,section,dl")].slice(0, 600);
    for (const el of els) {
      if (el.children.length < 2 || el.children.length > 60) continue;
      const rs = Array.from(el.children)
        .map((k) => k.getBoundingClientRect())
        .filter((r) => r.width >= 90 && r.height >= 36);
      if (rs.length < 2) continue;
      const w0 = rs[0].width;
      const similar = rs.filter((r) => Math.abs(r.width - w0) <= w0 * 0.15);
      if (similar.length < 2) continue;
      const cols = similar.filter((r) => Math.abs(r.top - similar[0].top) < 12).length;
      if (similar.length > best.items || (similar.length === best.items && cols > best.cols)) best = { cols, items: similar.length };
    }
    return best;
  };
  const buttonsIn = (el) =>
    Array.from(el.querySelectorAll("button, [role=button], a, input[type=submit]")).filter(
      (b) => b.tagName !== "A" || looksLikeButtonEl(b),
    ).length;
  const looksLikeButtonEl = (el) => {
    const cs = styleOf(el);
    const r = el.getBoundingClientRect();
    const filled = !transparent(cs.backgroundColor) || cs.backgroundImage !== "none";
    const bordered = parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== "none";
    return (filled || bordered) && r.height >= 24 && r.height <= 88 && r.width <= 420;
  };

  const analyse = (el, r, index, total) => {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute("role");
    const h = el.querySelector("h1,h2,h3,[role=heading]");
    const hs = h ? styleOf(h) : null;
    const headingSize = hs ? parseFloat(hs.fontSize) : 0;
    let sub = null;
    if (h) {
      let n = h.nextElementSibling;
      for (let i = 0; n && i < 3; i++, n = n.nextElementSibling)
        if (/^(P|DIV|SPAN)$/.test(n.tagName) && clean(n.innerText, 300).length > 20) { sub = clean(n.innerText, 300); break; }
    }
    const text = clean(el.innerText, 2000);
    const lower = (text + " " + (el.id || "") + " " + (el.getAttribute("aria-label") || "") + " " + (typeof el.className === "string" ? el.className : "")).toLowerCase();
    const media = Array.from(el.querySelectorAll("img, picture, video, canvas, svg")).filter((m) => {
      const mr = m.getBoundingClientRect();
      return mr.width >= 24 && mr.height >= 16 && isVisible(m);
    });
    const bigMedia = media.filter((m) => m.getBoundingClientRect().width >= r.w * 0.3);
    const smallLogos = media.filter((m) => {
      const mr = m.getBoundingClientRect();
      return mr.height <= 80 && mr.width <= 240;
    });
    const avatars = media.filter((m) => {
      const mr = m.getBoundingClientRect();
      const cs = styleOf(m);
      return mr.width <= 120 && Math.abs(mr.width - mr.height) < 6 && (cs.borderRadius.includes("50%") || parseFloat(cs.borderRadius) >= mr.width / 2 - 1);
    });
    const grid = gridInfo(el);
    const bg = effectiveBg(el);
    const bigNumbers = Array.from(el.querySelectorAll("*")).slice(0, 800).filter((x) => {
      if (x.children.length > 0) return false;
      const t = clean(x.textContent, 20);
      return /^[$€£]?\d[\d,.]*\s?(%|[kKmMbB]\+?|x|\+|ms|s|h)?$/.test(t) && parseFloat(styleOf(x).fontSize) >= 28;
    }).length;
    const counts = {
      headings: el.querySelectorAll("h1,h2,h3,h4").length,
      buttons: buttonsIn(el),
      links: el.querySelectorAll("a").length,
      media: media.length,
      inputs: el.querySelectorAll("input:not([type=hidden]),textarea,select").length,
      textareas: el.querySelectorAll("textarea").length,
      tables: el.querySelectorAll("table").length,
      details: el.querySelectorAll("details").length,
      articles: el.querySelectorAll("article").length,
      quotes: el.querySelectorAll("blockquote, q, figure > blockquote").length + (text.match(/[“”"]/g) || []).length / 2,
    };
    const centered = hs ? hs.textAlign === "center" || (h.getBoundingClientRect().left + h.getBoundingClientRect().width / 2 - (r.x + r.w / 2)) ** 2 < 900 : false;
    const split = bigMedia.some((m) => {
      const mr = m.getBoundingClientRect();
      return mr.width < r.w * 0.7 && h && Math.abs(mr.top - h.getBoundingClientRect().top) < Math.max(mr.height, 200);
    });
    const layout = grid.cols >= 3 ? "grid" : split ? "split" : centered ? "centered" : grid.cols === 2 ? "two-column" : "stack";

    let guess = "content";
    const is = (re) => re.test(lower);
    if (tag === "nav" || role === "navigation" || role === "banner" || tag === "header" || (index === 0 && r.h < 160)) guess = "navigation";
    else if (tag === "footer" || role === "contentinfo" || (index === total - 1 && counts.links >= 8 && headingSize < 28)) guess = "footer";
    else if (index <= 2 && r.y < vh * 1.2 && (el.querySelector("h1") || headingSize >= 40)) guess = "hero";
    else if (is(/pricing|per month|\/mo\b|\/month|billed (annually|monthly)|per seat|per user/)) guess = "pricing";
    else if (is(/\bfaqs?\b|frequently asked|questions\?/) || counts.details >= 3) guess = "faq";
    else if (counts.tables && el.querySelector("table tr:nth-child(4)") || is(/\bcompare\b|comparison|\bvs\.?\b/)) guess = "comparison";
    else if (is(/testimonial|what (our )?(customers|users|people) (say|are saying)|loved by|wall of love/) || (counts.quotes >= 2 && avatars.length >= 2)) guess = "testimonials";
    else if (is(/integrat|works with|connects? (with|to) your/) && smallLogos.length >= 4) guess = "integrations";
    else if ((smallLogos.length >= 4 || is(/trusted by|used by|loved by teams|customers include|backed by/)) && r.h < 420 && text.length < 260 && counts.headings <= 1) guess = "logo-cloud";
    else if (bigNumbers >= 3 && text.length < 700) guess = "stats";
    else if (is(/\bour team\b|meet the|founders|leadership|our people/) && avatars.length + bigMedia.length >= 3) guess = "team";
    else if (is(/\bblog\b|articles|latest posts|read more|from the journal|news/) && (counts.articles >= 2 || grid.items >= 3)) guess = "blog-list";
    else if (counts.textareas || (is(/contact us|get in touch|talk to (sales|us)/) && counts.inputs >= 2)) guess = "contact";
    else if (el.querySelector("input[type=email]") && r.h < 600) guess = "newsletter";
    else if (is(/how it works|step 1|\b(three|3|four|4) (simple |easy )?steps\b|get started in/)) guess = "how-it-works";
    else if (is(/\brated\b|★|\bstars?\b|\bg2\b|capterra|trustpilot|\d[\d,.]*\+? (customers|teams|companies|users)/)) guess = "social-proof";
    else if (r.h < vh * 0.9 && counts.headings >= 1 && counts.headings <= 2 && counts.buttons >= 1 && text.length < 420 && grid.items < 3) guess = "cta";
    else if (grid.items >= 3 && counts.headings >= 3) guess = "features";
    else if (split) guess = "feature-detail";

    const bgColor = bg.color || "rgb(255, 255, 255)";
    const styleTags = [lum(bgColor) < 0.45 ? "dark" : "light"];
    if (bg.gradient) styleTags.push("gradient");
    if (bg.image || bigMedia.some((m) => m.tagName === "IMG" || m.tagName === "VIDEO")) styleTags.push("photographic");

    return {
      guess,
      heading: h ? clean(h.innerText, 160) : null,
      text: clean(text, 600),
      info: {
        layout,
        columns: grid.cols,
        repeats: grid.items,
        align: centered ? "center" : "left",
        background: toHex(bgColor),
        theme: styleTags[0],
        gradient: bg.gradient,
        backgroundImage: bg.image,
        heading: h ? clean(h.innerText, 160) : null,
        headingSize: headingSize ? Math.round(headingSize) : null,
        headingFont: hs ? hs.fontFamily.split(",")[0].replace(/["']/g, "").trim() : null,
        subheading: sub,
        counts,
        height: Math.round(r.h),
      },
      styleTags,
    };
  };

  // Drop slivers and invisible blocks, then classify what is left.
  const kept = merged.filter(({ r }) => r.h >= 32 && r.y < docH);
  const sectionOut = [];
  kept.forEach(({ el, r }, index) => {
    const a = analyse(el, r, index, kept.length);
    sectionOut.push({
      x: 0,
      y: Math.max(0, r.y),
      w: Math.min(vw, Math.max(r.w, vw)),
      h: Math.min(r.h, docH - Math.max(0, r.y)),
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute("role"),
      id: el.id || null,
      heading: a.heading,
      guess: a.guess,
      text: a.text,
      info: a.info,
      styleTags: a.styleTags,
      html: cleanHtml(el, 20000),
    });
  });
  // Fallback: no usable structure → viewport-sized slices.
  if (sectionOut.length < 2 && docH > vh * 1.5) {
    sectionOut.length = 0;
    for (let y = 0; y < docH; y += vh)
      sectionOut.push({ x: 0, y, w: vw, h: Math.min(vh, docH - y), tag: "slice", role: null, id: null, heading: null, guess: "content", text: "", info: null, styleTags: [], html: "" });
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
    if (chosen.length >= (opts.maxComponents ?? 60)) break;
    if (chosen.some((o) => o.type === c.type && (o.el.contains(c.el) || c.el.contains(o.el)))) continue;
    const st = pickStyles(c.el);
    const sig = [c.type, st.backgroundColor, st.color, st.borderRadius, st.fontSize, Math.round(c.r.w / 16), Math.round(c.r.h / 8)].join("|");
    const n = seen.get(sig) || 0;
    if (n >= 2) continue;
    seen.set(sig, n + 1);
    chosen.push({ ...c, styles: st });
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
