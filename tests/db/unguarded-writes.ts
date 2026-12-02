// Finds UPDATE and DELETE statements without a WHERE in SQL text (#67).
//
// Supabase loads the safeupdate extension for API (PostgREST) requests. It
// refuses an UPDATE or DELETE whose own WHERE is missing, also inside a
// function called through rpc. PGlite cannot load it, so the database tests
// scan the functions' source with this instead.
//
// Not a full SQL parser: comments, string literals, quoted identifiers and
// dollar-quoted strings are masked, then the words are scanned with a
// parenthesis depth. A WHERE counts only at the statement's own depth, as in
// safeupdate: one inside a subquery does not guard the write.

/** Replaces comments, strings and quoted identifiers with spaces, keeping offsets. */
export function maskSql(sql: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  return sql.replace(
    /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$)[\s\S]*?\1/g,
    blank,
  );
}

/** Words before UPDATE that make it a clause, not a statement. */
const NOT_A_WRITE_BEFORE_UPDATE = new Set(["do", "for", "key"]); // on conflict do update; for [no key] update

/** The UPDATE and DELETE statements in `sql` that have no WHERE of their own, whitespace collapsed. */
export function findUnguardedWrites(sql: string): string[] {
  const masked = maskSql(sql).toLowerCase();
  const found: string[] = [];
  const open: { depth: number; start: number; guarded: boolean }[] = [];
  let depth = 0;
  let previous = "";
  let pendingDelete: number | null = null;

  const close = (end: number, belowDepth: number) => {
    while (open.length > 0 && open[open.length - 1].depth >= belowDepth) {
      const w = open.pop()!;
      if (!w.guarded) found.push(sql.slice(w.start, end).replace(/\s+/g, " ").trim());
    }
  };

  for (const m of masked.matchAll(/[a-z_][a-z0-9_$]*|[();]/g)) {
    const token = m[0];
    const at = m.index;
    if (token === "(") depth++;
    else if (token === ")") close(at, depth--);
    else if (token === ";") close(at, 0);
    else if (token === "update" && !NOT_A_WRITE_BEFORE_UPDATE.has(previous)) {
      open.push({ depth, start: at, guarded: false });
    } else if (token === "from" && pendingDelete !== null) {
      open.push({ depth, start: pendingDelete, guarded: false });
    } else if (token === "where") {
      const w = open[open.length - 1];
      if (w && w.depth === depth) w.guarded = true;
    }
    pendingDelete = token === "delete" ? at : null;
    previous = token;
  }
  close(sql.length, 0);
  return found;
}
