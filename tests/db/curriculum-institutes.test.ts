// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { actAs, actAsAdmin, actAsAnon, actAsEmailUser, createTestDb, USER_A, USER_B } from "./setup-db";

// #118: curriculum_institutes, seeded from tlu.ee; signed-in users read it, admins edit it.

const MIGRATION = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "migrations", "20261209120000_create_curriculum_institutes.sql");
const SEED = /insert into public\.curriculum_institutes \(code, university, institute\) values[\s\S]*?do nothing;/.exec(
  readFileSync(MIGRATION, "utf8"),
)![0];
const INSTITUTES = [
  "Balti filmi, meedia ja kunstide instituut",
  "Digitehnoloogiate instituut",
  "Haridusteaduste instituut",
  "Humanitaarteaduste instituut",
  "Loodus- ja terviseteaduste instituut",
  "Ühiskonnateaduste instituut",
  "Haapsalu kolledž",
];

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await actAsAdmin(db);
  await db.exec("delete from public.curriculum_institutes where true");
  await db.exec(SEED);
});

type Row = { code: string; university: string; institute: string };
const all = async () => (await db.query<Row>("select code, university, institute from public.curriculum_institutes order by code")).rows;
const one = async (code: string) => (await all()).find((r) => r.code === code);

const asAdmin = (d: PGlite) => actAsEmailUser(d, USER_A, { role: "admin" });
const notAdmins: [string, (d: PGlite) => Promise<void>][] = [
  ["an anonymous user", (d) => actAs(d, USER_B)],
  ["an email user without a role", (d) => actAsEmailUser(d, USER_B)],
];

describe("curriculum_institutes seed", () => {
  it("maps 139 programme codes to the six institutes and the college only", async () => {
    const rows = await all();
    expect(rows).toHaveLength(139);
    expect(new Set(rows.map((r) => r.institute))).toEqual(new Set(INSTITUTES));
  });

  it("puts only Haapsalu kolledž under the college, and everything else under TLÜ", async () => {
    const college = (await all()).filter((r) => r.university === "Tallinna Ülikooli kolledž");
    expect(college.map((r) => r.code).sort()).toEqual(["HKIFR", "HKKDR", "HKKVM", "HKLOR", "HKTJR"]);
    expect(college.every((r) => r.institute === "Haapsalu kolledž")).toBe(true);
    expect((await all()).filter((r) => r.university !== "Tallinna Ülikooli kolledž").every((r) => r.university === "TLÜ")).toBe(true);
  });

  it.each([
    ["IFIFB", "Digitehnoloogiate instituut"],
    ["KAALB", "Haridusteaduste instituut"],
    ["BFMB", "Balti filmi, meedia ja kunstide instituut"],
    ["PSPSB", "Loodus- ja terviseteaduste instituut"],
    ["RIRIB", "Ühiskonnateaduste instituut"],
    ["AIAJD", "Humanitaarteaduste instituut"],
  ])("places %s in %s, as tlu.ee lists it", async (code, institute) => {
    expect((await one(code))?.institute).toBe(institute);
  });

  it("leaves the university-wide A- codes out", async () => {
    expect((await all()).some((r) => r.code.startsWith("A-") || r.code === "A")).toBe(false);
  });

  it("is idempotent and keeps a changed row", async () => {
    await db.exec("update public.curriculum_institutes set institute = 'Muu' where code = 'IFIFB'");
    await db.exec(SEED);
    expect(await all()).toHaveLength(139);
    expect((await one("IFIFB"))?.institute).toBe("Muu");
  });
});

describe("curriculum_institutes constraints", () => {
  it.each([
    ["an empty code", "insert into public.curriculum_institutes values ('', 'TLÜ', 'X')", "curriculum_institutes_code_format"],
    ["an untrimmed code", "insert into public.curriculum_institutes values (' X', 'TLÜ', 'X')", "curriculum_institutes_code_format"],
    ["a 33-character code", `insert into public.curriculum_institutes values ('${"X".repeat(33)}', 'TLÜ', 'X')`, "curriculum_institutes_code_format"],
    ["an empty university", "insert into public.curriculum_institutes values ('X', '', 'X')", "curriculum_institutes_university_format"],
    ["a 201-character university", `insert into public.curriculum_institutes values ('X', '${"U".repeat(201)}', 'X')`, "curriculum_institutes_university_format"],
    ["an untrimmed institute", "insert into public.curriculum_institutes values ('X', 'TLÜ', 'X ')", "curriculum_institutes_institute_format"],
    ["a null institute", "insert into public.curriculum_institutes values ('X', 'TLÜ', null)", "institute"],
    ["a duplicate code", "insert into public.curriculum_institutes values ('IFIFB', 'TLÜ', 'X')", "curriculum_institutes_pkey"],
  ])("rejects %s", async (_, sql, message) => {
    await expect(db.exec(sql)).rejects.toThrow(message);
  });

  it("accepts a 32-character code and 200-character names", async () => {
    await db.exec(`insert into public.curriculum_institutes values ('${"X".repeat(32)}', '${"U".repeat(200)}', '${"I".repeat(200)}')`);
    expect(await one("X".repeat(32))).toBeDefined();
  });
});

describe("curriculum_institutes access", () => {
  it("lets any signed-in user read it", async () => {
    await actAs(db, USER_B);
    expect(await all()).toHaveLength(139);
  });

  it("hides it from a visitor without a session", async () => {
    await actAsAnon(db);
    await expect(all()).rejects.toThrow("permission denied");
  });

  it.each(notAdmins)("does not let %s change, add or delete a row", async (_, become) => {
    await become(db);
    expect((await db.query("update public.curriculum_institutes set institute = 'Muu' where code = 'IFIFB' returning code")).rows).toHaveLength(0);
    expect((await db.query("delete from public.curriculum_institutes where code = 'IFIFB' returning code")).rows).toHaveLength(0);
    await expect(db.exec("insert into public.curriculum_institutes values ('NEWB', 'TLÜ', 'X')")).rejects.toThrow("row-level security");
    await actAsAdmin(db);
    expect(await one("IFIFB")).toEqual({ code: "IFIFB", university: "TLÜ", institute: "Digitehnoloogiate instituut" });
    expect(await one("NEWB")).toBeUndefined();
  });

  it("lets an admin change, add and delete a row", async () => {
    await asAdmin(db);
    await db.exec("update public.curriculum_institutes set institute = 'Muu' where code = 'IFIFB'");
    await db.exec("insert into public.curriculum_institutes values ('NEWB', 'TLÜ', 'X')");
    await db.exec("delete from public.curriculum_institutes where code = 'KAALB'");
    await actAsAdmin(db);
    expect([(await one("IFIFB"))?.institute, (await one("NEWB"))?.institute, await one("KAALB")]).toEqual(["Muu", "X", undefined]);
  });
});
