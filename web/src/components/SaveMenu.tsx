import { useState } from "react";
import { api, type Collection } from "../api";
import { useApi } from "../hooks";
import { BookmarkIcon, PlusIcon } from "./icons";
import { Menu, MenuItem, cx, toast } from "./ui";

/** "Save" button with a collections menu (create a collection inline). */
export function SaveMenu({
  itemId,
  saved = [],
  onSaved,
  variant = "button",
  align = "right",
}: {
  itemId: string;
  saved?: string[];
  onSaved?: () => void;
  variant?: "button" | "icon";
  align?: "left" | "right";
}) {
  const { data: collections, refresh } = useApi<Collection[]>("/api/collections");
  const [name, setName] = useState("");

  const save = async (collectionId: string, collectionName: string) => {
    await api(`/api/collections/${collectionId}/items`, { method: "POST", body: JSON.stringify({ itemId }) });
    toast(`Saved to ${collectionName}`);
    onSaved?.();
  };

  return (
    <Menu
      width={260}
      align={align}
      trigger={(open) =>
        variant === "icon" ? (
          <button
            onClick={(e) => e.stopPropagation()}
            title="Save"
            className={cx(
              "grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink shadow-[0_1px_4px_rgba(0,0,0,0.18)] hover:bg-white",
              open && "bg-white",
            )}
          >
            <BookmarkIcon size={16} />
          </button>
        ) : (
          <button
            className={cx(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors",
              saved.length ? "bg-ink text-white" : "bg-surface text-ink hover:bg-surface-2",
            )}
          >
            <BookmarkIcon size={16} />
            {saved.length ? "Saved" : "Save"}
          </button>
        )
      }
    >
      {(close) => (
        <div onClick={(e) => e.stopPropagation()}>
          <div className="px-3 pb-1.5 pt-1 text-xs font-medium text-muted">Save to collection</div>
          {collections?.map((c) => (
            <MenuItem
              key={c.id}
              checked={saved.includes(c.id)}
              onClick={async () => {
                close();
                await save(c.id, c.name);
              }}
            >
              {c.name}
            </MenuItem>
          ))}
          <form
            className="mt-1 flex items-center gap-1.5 border-t border-line p-1.5 pt-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              const c = await api<{ id: string; name: string }>("/api/collections", {
                method: "POST",
                body: JSON.stringify({ name: name.trim() }),
              });
              setName("");
              refresh();
              close();
              await save(c.id, c.name);
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New collection"
              className="h-8 min-w-0 flex-1 rounded-lg bg-surface px-2.5 text-[13px] outline-none placeholder:text-faint"
            />
            <button className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white disabled:opacity-40" disabled={!name.trim()}>
              <PlusIcon size={16} />
            </button>
          </form>
        </div>
      )}
    </Menu>
  );
}
