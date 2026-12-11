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
            type="button"
            title="Save to collection"
            aria-label="Save to collection"
            className={cx(
              "glass-chip grid h-8 w-8 place-items-center rounded-full text-ink",
              open && "bg-white",
            )}
          >
            <BookmarkIcon size={16} />
          </button>
        ) : (
          <button
            type="button"
            className={cx(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors",
              saved.length ? "btn-ink text-white" : "glass text-ink",
            )}
          >
            <BookmarkIcon size={16} />
            {saved.length ? "Saved" : "Save"}
          </button>
        )
      }
    >
      {(close) => (
        <div>
          <div aria-hidden className="px-3 pb-1.5 pt-1 text-xs font-medium text-muted">Save to collection</div>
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
            className="mt-1 flex items-center gap-1.5 border-t border-black/[0.06] p-1.5 pt-2"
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
              aria-label="New collection name"
              className="glass-well h-8 min-w-0 flex-1 rounded-lg px-2.5 text-[13px] placeholder:text-faint"
            />
            <button type="submit" aria-label="Create collection and save" className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white">
              <PlusIcon size={16} />
            </button>
          </form>
        </div>
      )}
    </Menu>
  );
}
