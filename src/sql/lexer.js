/**
 * src/sql/lexer.js
 *
 * Stream-SQL lexical analyzer supporting SQL-92 baseline constructs,
 * streaming window expressions, temporal intervals, and pattern recognition syntax.
 */

import { TokenType, Token } from "./token.js";

const KEYWORDS = new Map([
  ["SELECT", TokenType.SELECT],
  ["FROM", TokenType.FROM],
  ["WHERE", TokenType.WHERE],
  ["GROUP", TokenType.GROUP],
  ["BY", TokenType.BY],
  ["HAVING", TokenType.HAVING],
  ["WINDOW", TokenType.WINDOW],
  ["TUMBLING", TokenType.TUMBLING],
  ["SLIDING", TokenType.SLIDING],
  ["HOPPING", TokenType.HOPPING],
  ["SESSION", TokenType.SESSION],
  ["SIZE", TokenType.SIZE],
  ["ADVANCE", TokenType.ADVANCE],
  ["TIMEOUT", TokenType.TIMEOUT],
  ["WATERMARK", TokenType.WATERMARK],
  ["DELAY", TokenType.DELAY],
  ["EMIT", TokenType.EMIT],
  ["CHANGES", TokenType.CHANGES],
  ["FINAL", TokenType.FINAL],
  ["AS", TokenType.AS],
  ["AND", TokenType.AND],
  ["OR", TokenType.OR],
  ["NOT", TokenType.NOT],
  ["JOIN", TokenType.JOIN],
  ["ON", TokenType.ON],
  ["INNER", TokenType.INNER],
  ["LEFT", TokenType.LEFT],
  ["WITHIN", TokenType.WITHIN],
  ["SECOND", TokenType.SECOND],
  ["SECONDS", TokenType.SECONDS],
  ["MINUTE", TokenType.MINUTE],
  ["MINUTES", TokenType.MINUTES],
  ["HOUR", TokenType.HOUR],
  ["HOURS", TokenType.HOURS],
  ["MILLIS", TokenType.MILLIS],
  ["TRUE", TokenType.TRUE],
  ["FALSE", TokenType.FALSE],
  ["NULL", TokenType.NULL],
  ["PATTERN", TokenType.PATTERN],
  ["MATCH_RECOGNIZE", TokenType.MATCH_RECOGNIZE],
]);

export class Lexer {
  /**
   * @param {string} input Source SQL query text
   */
  constructor(input) {
    this.input = input;
    this.pos = 0;
    this.line = 1;
    this.column = 1;
    this.len = input.length;
  }

  _peek() {
    return this.pos < this.len ? this.input[this.pos] : null;
  }

  _advance() {
    if (this.pos >= this.len) return null;
    const ch = this.input[this.pos++];
    if (ch === "\n") {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }
    return ch;
  }

  _skipWhitespaceAndComments() {
    while (this.pos < this.len) {
      const ch = this._peek();
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        this._advance();
      } else if (ch === "-" && this.pos + 1 < this.len && this.input[this.pos + 1] === "-") {
        // Line comment
        while (this.pos < this.len && this._peek() !== "\n") {
          this._advance();
        }
      } else if (ch === "/" && this.pos + 1 < this.len && this.input[this.pos + 1] === "*") {
        // Block comment
        const commentLine = this.line;
        const commentCol = this.column;
        this._advance(); // /
        this._advance(); // *
        while (this.pos + 1 < this.len && !(this.input[this.pos] === "*" && this.input[this.pos + 1] === "/")) {
          this._advance();
        }
        if (!(this.pos + 1 < this.len && this.input[this.pos] === "*" && this.input[this.pos + 1] === "/")) {
          throw new Error(`Unterminated block comment at line ${commentLine}, col ${commentCol}`);
        }
        this._advance(); // *
        this._advance(); // /
      } else {
        break;
      }
    }
  }

  /**
   * Tokenizes the complete source input into a Token array.
   *
   * @returns {Array<Token>}
   */
  tokenize() {
    const tokens = [];

    while (this.pos < this.len) {
      this._skipWhitespaceAndComments();
      if (this.pos >= this.len) break;

      const startLine = this.line;
      const startCol = this.column;
      const ch = this._peek();

      // Number
      if (/[0-9]/.test(ch)) {
        let numStr = "";
        let dots = 0;
        while (this.pos < this.len && /[0-9.]/.test(this._peek())) {
          if (this._peek() === ".") dots++;
          numStr += this._advance();
        }
        // A second decimal point (1.2.3) or a letter glued to the digits (12abc, 1e3)
        // used to be truncated or split into an alias, silently changing the query.
        const glued = this.pos < this.len && /[a-zA-Z_]/.test(this._peek());
        if (dots > 1 || glued) {
          let bad = numStr;
          while (this.pos < this.len && /[a-zA-Z0-9_.]/.test(this._peek())) {
            bad += this._advance();
          }
          throw new Error(`Malformed numeric literal '${bad}' at line ${startLine}, col ${startCol}`);
        }
        tokens.push(new Token(TokenType.NUMBER, numStr, startLine, startCol));
        continue;
      }

      // Identifier or Keyword
      if (/[a-zA-Z_]/.test(ch)) {
        let ident = "";
        while (this.pos < this.len && /[a-zA-Z0-9_]/.test(this._peek())) {
          ident += this._advance();
        }
        const upper = ident.toUpperCase();
        const type = KEYWORDS.get(upper) || TokenType.IDENTIFIER;
        tokens.push(new Token(type, ident, startLine, startCol));
        continue;
      }

      // String literal ('single quote' or "double quote")
      if (ch === "'" || ch === '"') {
        const quote = this._advance();
        let str = "";
        let closed = false;
        while (this.pos < this.len) {
          if (this._peek() === quote) {
            // SQL escape: a doubled quote inside the literal stands for one quote.
            if (this.pos + 1 < this.len && this.input[this.pos + 1] === quote) {
              str += quote;
              this._advance();
              this._advance();
              continue;
            }
            this._advance(); // closing quote
            closed = true;
            break;
          }
          if (this._peek() === "\\") {
            this._advance();
            if (this.pos >= this.len) break;
            str += this._advance();
          } else {
            str += this._advance();
          }
        }
        if (!closed) {
          throw new Error(`Unterminated string literal at line ${startLine}, col ${startCol}`);
        }
        tokens.push(new Token(TokenType.STRING, str, startLine, startCol));
        continue;
      }

      // Operators and punctuation
      this._advance();
      switch (ch) {
        case ",": tokens.push(new Token(TokenType.COMMA, ",", startLine, startCol)); break;
        case ".":
          // A decimal can start with the point, as in ".5". A dot followed by
          // anything else stays member access, as in "s.a".
          if (this.pos < this.len && /[0-9]/.test(this._peek())) {
            let numStr = ".";
            while (this.pos < this.len && /[0-9.]/.test(this._peek())) {
              numStr += this._advance();
            }
            const glued = this.pos < this.len && /[a-zA-Z_]/.test(this._peek());
            if (numStr.slice(1).includes(".") || glued) {
              let bad = numStr;
              while (this.pos < this.len && /[a-zA-Z0-9_.]/.test(this._peek())) {
                bad += this._advance();
              }
              throw new Error("Malformed numeric literal '" + bad + "' at line " + startLine + ", col " + startCol);
            }
            tokens.push(new Token(TokenType.NUMBER, numStr, startLine, startCol));
            break;
          }
          tokens.push(new Token(TokenType.DOT, ".", startLine, startCol));
          break;
        case "(": tokens.push(new Token(TokenType.LPAREN, "(", startLine, startCol)); break;
        case ")": tokens.push(new Token(TokenType.RPAREN, ")", startLine, startCol)); break;
        case ";": tokens.push(new Token(TokenType.SEMICOLON, ";", startLine, startCol)); break;
        case "+": tokens.push(new Token(TokenType.PLUS, "+", startLine, startCol)); break;
        case "*": tokens.push(new Token(TokenType.STAR, "*", startLine, startCol)); break;
        case "/": tokens.push(new Token(TokenType.SLASH, "/", startLine, startCol)); break;
        case "-":
          if (this._peek() === ">") {
            this._advance();
            tokens.push(new Token(TokenType.ARROW, "->", startLine, startCol));
          } else {
            tokens.push(new Token(TokenType.MINUS, "-", startLine, startCol));
          }
          break;
        case "=": tokens.push(new Token(TokenType.EQ, "=", startLine, startCol)); break;
        case "!":
          if (this._peek() === "=") {
            this._advance();
            tokens.push(new Token(TokenType.NEQ, "!=", startLine, startCol));
          } else {
            throw new Error(`Unexpected character '!' at line ${startLine}, col ${startCol}`);
          }
          break;
        case "<":
          if (this._peek() === "=") {
            this._advance();
            tokens.push(new Token(TokenType.LTE, "<=", startLine, startCol));
          } else if (this._peek() === ">") {
            this._advance();
            tokens.push(new Token(TokenType.NEQ, "<>", startLine, startCol));
          } else {
            tokens.push(new Token(TokenType.LT, "<", startLine, startCol));
          }
          break;
        case ">":
          if (this._peek() === "=") {
            this._advance();
            tokens.push(new Token(TokenType.GTE, ">=", startLine, startCol));
          } else {
            tokens.push(new Token(TokenType.GT, ">", startLine, startCol));
          }
          break;
        default:
          throw new Error(`Unrecognized token character '${ch}' at line ${startLine}, col ${startCol}`);
      }
    }

    tokens.push(new Token(TokenType.EOF, "", this.line, this.column));
    return tokens;
  }
}
