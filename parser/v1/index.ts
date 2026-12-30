/**
 * Pine Script v1 parser entry point — the base of the parser hierarchy.
 *
 * The parse procedure itself (wire up the token source, collect lexer AND parser
 * diagnostics, run the entry rule) is identical for every version. It lives here
 * as `createParser`, and each later version applies it to its own generated
 * classes. See parser/v2/index.ts and parser/v3/index.ts.
 */
import { CharStream, CommonTokenStream, Token, BaseErrorListener, Lexer, Parser } from "antlr4ng";
import { PineV1Parser } from "./generated/PineV1Parser.js";
import { PineV1TokenSource } from "../../lexer/v1/PineV1TokenSource.js";

export interface ParserError {
  line: number;
  column: number;
  message: string;
  /** The parser's own text, when `message` was rewritten to say what is wrong. */
  original?: string;
}

/**
 * Collects diagnostics from either a lexer or a parser.
 *
 * The parameters are `any` because antlr4ng types this callback against the
 * recogniser's ATN simulator, which differs between the two — one listener class
 * cannot satisfy both signatures nominally, and only `line`/`column`/`msg` are
 * read here.
 */
export class ErrorCollector extends BaseErrorListener {
  errors: ParserError[] = [];

  override syntaxError(
    recognizer: any,
    offendingSymbol: any,
    line: number,
    charPositionInLine: number,
    msg: string,
    e: any,
  ): void {
    this.errors.push({ line, column: charPositionInLine, message: msg });
  }
}

/**
 * Unicode space characters in a line's LEADING whitespace read as ordinary spaces.
 *
 * TradingView loads scripts with a no-break space (U+00A0) or an em space
 * (U+2003) alone on a line, as indentation, or between the indentation and a
 * comment (parity set 2026-12: 8d56fdc3, 172b2700, 3eceb03b). Anywhere else it
 * refuses them ("no viable alternative at character '\u2003'"): between tokens,
 * after the last token, before a trailing comment (probes uc_*, utrail_*,
 * vprobe-errorsAB-2026-12). So only the run of spaces, tabs and Unicode spaces
 * at the start of each line is converted; any other one is left for the lexer to
 * refuse. The lexer knows only ' ' and tab. One character for one, so every line
 * and column stays where it was.
 */
const UNICODE_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/;
const LEADING_UNICODE_SPACES = /^[ \t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/gm;
export function unicodeSpacesToSpaces(source: string): string {
  if (!UNICODE_SPACES.test(source)) return source;
  return source.replace(LEADING_UNICODE_SPACES, run => run.replace(/[^ \t]/g, " "));
}

export interface ParseResult<TTree> {
  tree: TTree;
  errorCount: number;
  errors: ParserError[];
}

/**
 * Builds a `parse(source)` for one version, from that version's token source
 * and parser. `entry` names the grammar's start rule.
 */
export function createParser<TParser extends Parser, TTree>(
  TokenSourceCtor: new (input: any) => Lexer,
  ParserCtor: new (input: CommonTokenStream) => TParser,
  entry: (parser: TParser) => TTree,
): (source: string) => ParseResult<TTree> {
  return function parse(source: string): ParseResult<TTree> {
    const inputStream = CharStream.fromString(unicodeSpacesToSpaces(source));

    // The custom token source wraps the generated lexer and turns indentation
    // into the virtual BEGIN/END/LEND tokens the grammar expects.
    const lexer = new TokenSourceCtor(inputStream);

    lexer.removeErrorListeners();
    const lexerListener = new ErrorCollector();
    lexer.addErrorListener(lexerListener);

    const tokenStream = new CommonTokenStream(lexer);
    const parser = new ParserCtor(tokenStream);

    parser.removeErrorListeners();
    const parserListener = new ErrorCollector();
    parser.addErrorListener(parserListener);

    const tree = entry(parser);

    // A token reads its text from the input on every `getText()`, and the transpiler's walks read the same identifiers
    // many times over; fix each token's text once.
    for (const t of tokenStream.getTokens()) if (t.type !== Token.EOF) t.text = t.text;

    // Lexer and parser diagnostics are reported together — a bad token and the
    // syntax error it causes are one problem to the caller.
    //
    // `indentErrors` comes from IndentTokenSource, which cannot reach the error
    // listeners: it rewrites the token stream rather than failing to read a
    // character, so ANTLR never learns anything went wrong. A mismatched
    // unindent used to be written to the console and ignored, letting the parser
    // run over a stream the lexer knew was broken.
    const indentErrors = (lexer as any).indentErrors ?? [];
    const allErrors = [...lexerListener.errors, ...indentErrors, ...parserListener.errors];

    return { tree, errorCount: allErrors.length, errors: allErrors };
  };
}

export const parse = createParser(PineV1TokenSource, PineV1Parser, p => p.pine_script());
