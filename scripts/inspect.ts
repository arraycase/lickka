import { getDb, closeDb } from "../src/db/client.js";
import { sql } from "drizzle-orm";
const db = await getDb();
const r = await db.execute(sql`select kind, type, title, width, height, scale, status, (embedding is not null) as emb, left(coalesce(text_content,''),40) as txt, bbox from items order by created_at, position`);
for (const row of r.rows as any[]) console.log(row.kind.padEnd(10), String(row.type).padEnd(12), String(row.title).slice(0,40).padEnd(42), `${row.width}x${row.height}@${row.scale}`, row.status, row.emb ? 'emb' : '-', JSON.stringify(row.bbox));
const t = await db.execute(sql`select tokens->'fonts' as f, tokens->'colors'->'background' as bg, tokens->'cssVariables' as v from items where kind='screen' limit 1`);
console.log(JSON.stringify(t.rows[0]).slice(0, 900));
await closeDb();
