// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { createTestDb } from "./setup-db";
import { findUnguardedWrites, maskSql } from "./unguarded-writes";

// Supabase's safeupdate refuses UPDATE and DELETE without WHERE in API
// requests, also inside functions called through rpc (#67). PGlite cannot load
// it, so this scans the source of every function the migrations leave in
// public. Plain migration statements are not checked: db push does not go
// through the API, and a later migration can only replace a function, not
// rewrite an applied file.

async function unguardedFunctions(db: PGlite): Promise<string[]> {
  const { rows } = await db.query<{ name: string; src: string }>(
    `select p.oid::regprocedure::text as name,
            coalesce(nullif(p.prosrc, ''), pg_get_functiondef(p.oid)) as src
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     join pg_language l on l.oid = p.prolang
     where n.nspname = 'public' and l.lanname in ('sql', 'plpgsql')
     order by 1`,
  );
  return rows.flatMap((r) => findUnguardedWrites(r.src).map((s) => `${r.name}: ${s}`));
}

describe("functions under safeupdate", () => {
  it("guard every UPDATE and DELETE with a WHERE", async () => {
    const db = await createTestDb();
    try {
      expect(await unguardedFunctions(db)).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it("would have caught #67 before its fix", async () => {
    const db = await createTestDb({ upTo: "20261130120300_create_apply_room_sync.sql" });
    try {
      expect(await unguardedFunctions(db)).toEqual([
        "apply_room_sync(jsonb,timestamp with time zone): update public.room_sync_state set last_synced_at = p_synced_at",
      ]);
    } finally {
      await db.close();
    }
  });
});

describe("findUnguardedWrites", () => {
  it.each([
    ["update without where", "update t set a = 1", ["update t set a = 1"]],
    ["delete without where", "delete from t", ["delete from t"]],
    ["update with where", "update t set a = 1 where id", []],
    ["delete with where", "delete from t where id = 1", []],
    ["update ... from ... where", "update t set a = s.a from s where t.id = s.id", []],
    ["where only in a subquery", "update t set a = (select max(b) from s where s.c)", [
      "update t set a = (select max(b) from s where s.c)",
    ]],
    ["where only in a subquery of a delete", "delete from t using (select 1 from s where c) x", [
      "delete from t using (select 1 from s where c) x",
    ]],
    ["upsert", "insert into t values (1) on conflict (id) do update set a = excluded.a", []],
    ["row lock", "select * from t where id for update; select 1 from t for no key update", []],
    ["update word in a comment", "-- update t set a = 1\n/* delete from t */ select 1", []],
    ["update word in strings", "select 'update t set a = 1', \"delete from\", $q$update t$q$", []],
    ["multiline, guarded", "update t\n  set a = 1\n  where\n    id", []],
    ["multiline, unguarded", "update t\n  set a = 1;\nselect 1 where true", ["update t set a = 1"]],
    ["write in a CTE", "with x as (delete from t returning *) select * from x where true", [
      "delete from t returning *",
    ]],
    ["plpgsql: the second of two writes", "if f then update t set a = 1 where id; update t set b = 2; end if;", [
      "update t set b = 2",
    ]],
  ])("%s", (_, sql, expected) => {
    expect(findUnguardedWrites(sql)).toEqual(expected);
  });

  it("keeps offsets when masking, so snippets come from the original text", () => {
    const sql = "select 'a''b' -- c\n, $$d$$";
    expect(maskSql(sql)).toHaveLength(sql.length);
  });
});
