/**
 * Parse errors a person can act on.
 *
 * ANTLR's messages describe the parser's state — `token recognition error at:
 * '$'`, `no viable alternative at input 'if…<BEGIN>…'` — and say nothing about
 * what went wrong in the script. Four causes are common enough to name:
 *
 *   - a string literal broken across two lines
 *   - `$` in a name
 *   - a script with no `//@version` line whose body is newer than v1
 *   - a file that ends in the middle of a statement (a truncated paste)
 *   - a divider line (`=======`) written without `//`
 *   - a function declared inside a block, and a block whose body is not indented
 *   - text pasted from a chat or web page: `@version=6` without `//`, HTML
 *     escapes (`&lt;`), a Markdown fence (```), a `;` between statements
 *
 * The parser's own text is kept in `original`; `line` and `column` are never
 * touched. The visitor's errors get the same treatment for the one case that
 * is about the end of the file: see `explainEndOfFile`.
 */
import type { ParserError } from "../../parser/v1";

export interface ParseErrorContext {
  /** The source has no `//@version` line at all. */
  noVersionLine: boolean;
  /** True when the body parses as v5 or v6, evaluated only if asked. */
  parsesAsNewer: () => boolean;
  /** The Pine version being parsed, when it changes the wording. */
  version?: number;
}

/** Offset of a 1-based line and 0-based column, or -1 past the end. */
function offsetOf(source: string, line: number, col: number): number {
  let at = 0;
  for (let l = 1; l < line; l++) {
    const nl = source.indexOf("\n", at);
    if (nl < 0) return -1;
    at = nl + 1;
  }
  return at + col;
}

/** Where the code ends: just after the last character that is not whitespace. */
function codeEnd(source: string): number {
  return source.trimEnd().length;
}

/** The line the code ends on: a trailing newline does not start a new one. */
function lastCodeLine(source: string): number {
  return source.trimEnd().split("\n").length;
}

function endOfFileSentence(line: number): string {
  return `The script ends in the middle of a statement at line ${line} — was it pasted completely?`;
}

export function explainParseErrors(
  source: string, errors: readonly ParserError[], ctx: ParseErrorContext,
): ParserError[] {
  const end = codeEnd(source);
  const out = errors.map((e, i): ParserError => {
    const m = e.message;
    const text = /^token recognition error at: '([\s\S]*)'$/.exec(m)?.[1];
    if (text !== undefined) {
      // Only the first: the rest of a broken string is lexed as more code, and
      // each piece of it fails too.
      if (i === 0 && /^["']/.test(text) && text.includes("\n")) {
        return { ...e, original: `${m} — TradingView: mismatched character '\\n' expecting '\"'`,
          message: `A string can't continue onto the next line — close the quote on line ${e.line}, or join the lines.` };
      }
      if (text === "$") {
        const at = offsetOf(source, e.line, e.column);
        const touchesName = at >= 0 && (/\w/.test(source[at - 1] ?? "") || /\w/.test(source[at + 1] ?? ""));
        if (touchesName) {
          return { ...e, original: `${m} — TradingView: no viable alternative at character '$'`,
            message: `\`$\` can't be used in a name (line ${e.line}).` };
        }
      }
      if (i === 0) {
        const lineText = source.split(/\r?\n/)[e.line - 1] ?? "";
        const at = offsetOf(source, e.line, e.column);
        const said = (message: string, tv: string): ParserError => ({ ...e, original: `${m} — TradingView: ${tv}`, message });
        // Prod-errors 2026-12: pasted from a chat or a web page.
        if (text === "@" && /^\s*\/?@version\s*=/.test(lineText)) {
          return said(`The version line must start with two slashes: write \`//${lineText.trim().replace(/^\/?/, "")}\` (line ${e.line}).`,
            "no viable alternative at character '@'");
        }
        if (text === "&" && at >= 0 && /^&(lt|gt|amp|quot|#39);/.test(source.slice(at))) {
          return said(`Line ${e.line} has \`${/^&\w+;|^&#39;/.exec(source.slice(at))![0]}\`, an HTML escape left from copying a web page. ` +
            "Replace `&lt;` with `<`, `&gt;` with `>`, `&amp;` with `&` and `&quot;` with `\"` throughout.",
            "no viable alternative at character '&'");
        }
        if (text === "`" && /^\s*```/.test(lineText)) {
          return said(`Line ${e.line} is a Markdown code fence (three backticks), not Pine code: delete it.`,
            "no viable alternative at character '`'");
        }
        if (text === ";") {
          return said(`Pine has no \`;\`: put each statement on its own line (line ${e.line}).`,
            "no viable alternative at character ';'");
        }
      }
      return e;
    }
    // Two block-shape mistakes (prod-errors 2026-12, six user scripts;
    // TradingView: "Syntax error at input …" / "Mismatched input …" there).
    if (i === 0) {
      const lines = source.split(/\r?\n/);
      const lineText = lines[e.line - 1] ?? "";
      // v4 has no parameter types or qualifiers: TradingView reports the second word of the first such parameter
      // (`f(float a)` and `f(simple a)` at 'a', `f(series float a)` at 'float'; vprobe-plots3-2026-12 ce/a4_param_*).
      if (ctx.version === 4) {
        const head = /^\s*[A-Za-z_]\w*\s*\(([^()]*)\)\s*=>/.exec(lineText);
        const typed = head?.[1].split(",").map(p => p.trim().split(/\s+/)).find(w => w.length > 1 && /^[A-Za-z_]\w*$/.test(w[1]));
        if (typed) {
          return { ...e, original: `${m} — TradingView: Syntax error at input '${typed[1]}'.`,
            message: `Syntax error at input '${typed[1]}'.` };
        }
      }
      const indent = (t: string) => /^[ \t]*/.exec(t)![0].replace(/\t/g, "    ").length;
      // A function declared inside a block: Pine allows them at the top level only.
      const fn = /^[ \t]+(?:method\s+)?([A-Za-z_]\w*)\s*\([^()]*\)\s*=>/.exec(lineText);
      // Not a `switch` arm (`na(src) => 1`) or a call to a built-in: look back for
      // the nearest non-blank line with less indentation.
      let inSwitch = false;
      for (let k = e.line - 2; fn && k >= 0; k--) {
        if (/^\s*(\/\/.*)?$/.test(lines[k]) || indent(lines[k]) >= indent(lineText)) continue;
        inSwitch = /\bswitch\b/.test(lines[k].replace(/\/\/.*$/, ""));
        break;
      }
      if (fn && !inSwitch && !/^(if|for|while|switch|else|na|nz|fixnan|int|float|bool|string|color)$/.test(fn[1])) {
        return { ...e, original: `${m} — TradingView: Syntax error at input`,
          message: `\`${fn[1]}(…) =>\` on line ${e.line} is declared inside a block. Functions can only be ` +
            `declared at the top level: move it out, with no indentation, above where it is used.` };
      }
      // A block header whose next code line is not indented under it.
      const header = /^\s*(if\b|else\b|for\b|while\b|switch\b|type\s+\w+\s*$|(?:method\s+)?[A-Za-z_]\w*\s*\([^()]*\)\s*=>\s*$)/.test(lineText.replace(/\/\/.*$/, ""));
      if (header) {
        let n = e.line;
        while (n < lines.length && /^\s*(\/\/.*)?$/.test(lines[n])) n++;
        if (n < lines.length && indent(lines[n]) <= indent(lineText)) {
          return { ...e, original: `${m} — TradingView: Mismatched input`,
            message: `The lines under line ${e.line} (\`${lineText.trim().slice(0, 40)}\`) must be indented ` +
              `(4 spaces or a tab more than it); line ${n + 1} is not.` };
        }
      }
    }
    // A divider line with no `//`: `=======` (five user scripts, prod-errors
    // 2026-12; TradingView: "Syntax error at input 'new line'" at that line).
    if (i === 0) {
      const lineText = source.split(/\r?\n/)[e.line - 1] ?? "";
      const divider = /^\s*([=\-*#~_<>+])\1{2,}\s*$/.exec(lineText);
      if (divider) {
        return { ...e, original: `${m} — TradingView: Syntax error at input 'new line'`,
          message: `Line ${e.line} is \`${lineText.trim().slice(0, 20)}\`, which is not Pine code. ` +
            `If it is meant as a divider, start it with \`//\` to make it a comment.` };
      }
    }
    // Only the first error can be the cause; later ones at the end are what
    // an earlier mistake leaves behind.
    if (i === 0 && source.trim() !== "") {
      const at = offsetOf(source, e.line, e.column);
      if (m.includes("'<EOF>'") || (at >= 0 && at >= end)) {
        return { ...e, original: `${m} — TradingView: Syntax error at input 'end of line without line continuation'`,
          message: `${endOfFileSentence(lastCodeLine(source))} (${m})` };
      }
    }
    return e;
  });

  if (ctx.noVersionLine && out.length > 0 && ctx.parsesAsNewer()) {
    out[0] = { ...out[0], original: out[0].original ?? out[0].message,
      message: `${out[0].message}${NO_VERSION_HINT}` };
  }
  return out;
}

/**
 * What to add to ANY error in a script with no `//@version` line that parses
 * as v5 or v6: the script was read as v1 and the error is very likely only
 * that. A parse error, a transpile error ("Undeclared identifier 'indicator'")
 * and a built-in the dry run finds missing all start here.
 */
export const NO_VERSION_HINT =
  " This script has no `//@version` line, so it was read as version 1. " +
  "Add `//@version=5` (or 6) as the first line.";

/**
 * The visitor's "Undeclared identifier 'x'" and "'ns' has no member 'x'" are
 * ordinary errors in the middle of a file. At the very end they are a script
 * cut off in the middle of a word: nothing but whitespace follows the name.
 * Returns the sentence to append, or null.
 */
export function explainEndOfFile(source: string, message: string): string | null {
  const at = /@L(\d+):C(\d+)/.exec(message);
  if (!at) return null;
  const line = Number(at[1]);
  const start = offsetOf(source, line, Number(at[2]));
  if (start < 0) return null;
  const tail = source.slice(start);
  const undeclared = /Undeclared identifier '([^']+)'/.exec(message);
  const member = /'([^']+)' has no member '([^']+)'/.exec(message);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const last = undeclared ? new RegExp(`^${esc(undeclared[1])}\\s*$`)
    : member ? new RegExp(`^${esc(member[1])}\\s*\\.\\s*${esc(member[2])}\\s*$`) : null;
  return last && last.test(tail) ? endOfFileSentence(line) : null;
}
