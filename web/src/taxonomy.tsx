import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Taxonomy } from "./api";

const Ctx = createContext<Taxonomy | null>(null);
const labels = new Map<string, string>();

export function TaxonomyProvider({ children }: { children: ReactNode }) {
  const [tax, setTax] = useState<Taxonomy | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    api<Taxonomy>("/api/taxonomy")
      .then((t) => {
        for (const g of [...t.screenPatterns, ...t.uiElements, ...t.flowTypes])
          for (const i of g.items) if (!labels.has(i.slug)) labels.set(i.slug, i.label);
        for (const d of t.designTypes ?? []) labels.set(d.slug, d.label);
        labels.set("3d", "3D");
        setTax(t);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);
  // label() reads a plain map, so render only once it is filled.
  return <Ctx.Provider value={tax}>{ready ? children : null}</Ctx.Provider>;
}

export const useTaxonomy = () => useContext(Ctx);

/** Display label for a pattern / element / flow slug ("forgot-password" → "Forgot Password"). */
export function label(slug: string | null | undefined): string {
  if (!slug) return "";
  return labels.get(slug) ?? slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export const PLATFORM_LABEL: Record<string, string> = { ios: "iOS", android: "Android", web: "Web", unknown: "Other" };
