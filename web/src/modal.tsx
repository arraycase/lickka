import { createContext, useCallback, useContext, useRef, type ReactNode } from "react";
import { useSearchParams } from "react-router";

/**
 * The item overlay (screen / UI element detail) is driven by `?item=<id>` so it works on any
 * page and deep links. Pages pass the ordered list they show, for ← / → navigation.
 */
interface ModalApi {
  open: (id: string, list?: string[]) => void;
  close: () => void;
  list: () => string[];
}

const Ctx = createContext<ModalApi | null>(null);

export function ModalProvider({ children }: { children: ReactNode }) {
  const [, setParams] = useSearchParams();
  const listRef = useRef<string[]>([]);
  const open = useCallback(
    (id: string, list?: string[]) => {
      if (list) listRef.current = list;
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.set("item", id);
          return n;
        },
        { replace: false },
      );
    },
    [setParams],
  );
  const close = useCallback(() => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.delete("item");
      return n;
    });
  }, [setParams]);
  return <Ctx.Provider value={{ open, close, list: () => listRef.current }}>{children}</Ctx.Provider>;
}

export function useModal() {
  const m = useContext(Ctx);
  if (!m) throw new Error("useModal outside ModalProvider");
  return m;
}
