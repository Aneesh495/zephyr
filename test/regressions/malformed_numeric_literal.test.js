import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";

function parse(sql) {
  return new Parser(new Lexer(sql).tokenize()).parse();
}

describe("malformed numeric literals", () => {
  for (const sql of [
    "SELECT 1.2.3 FROM s",
    "SELECT 12abc FROM s",
    "SELECT 1e3 FROM s",
    "SELECT 0x10 FROM s",
    "SELECT a FROM s WHERE a = 1.2.3",
  ]) {
    it("rejects " + sql, () => {
      assert.throws(() => parse(sql), /Malformed numeric literal/);
    });
  }

  it("still accepts integers, decimals, and a trailing decimal point", () => {
    assert.equal(parse("SELECT 42 FROM s").selectList[0].expression.value, 42);
    assert.equal(parse("SELECT 1.5 FROM s").selectList[0].expression.value, 1.5);
    assert.equal(parse("SELECT 2. FROM s").selectList[0].expression.value, 2);
    assert.equal(parse("SELECT 007 FROM s").selectList[0].expression.value, 7);
  });

  it("still accepts a spaced alias after a number", () => {
    const ast = parse("SELECT 12 abc FROM s");
    assert.equal(ast.selectList[0].expression.value, 12);
    assert.equal(ast.selectList[0].alias, "abc");
  });
});
