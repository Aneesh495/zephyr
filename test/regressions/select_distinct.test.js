import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";

function parse(sql) {
  return new Parser(new Lexer(sql).tokenize()).parse();
}

describe("SELECT DISTINCT", () => {
  it("treats DISTINCT as a modifier instead of a column with an alias", () => {
    const ast = parse("SELECT DISTINCT a FROM s");
    assert.equal(ast.distinct, true);
    assert.equal(ast.selectList.length, 1);
    assert.equal(ast.selectList[0].expression.name, "a");
    assert.equal(ast.selectList[0].alias, null);
  });

  it("accepts lowercase distinct, multiple items, star, and function calls", () => {
    assert.deepEqual(parse("SELECT distinct a, b FROM s").selectList.map((i) => i.expression.name), ["a", "b"]);
    assert.equal(parse("SELECT DISTINCT * FROM s").distinct, true);
    assert.equal(parse("SELECT DISTINCT COUNT(*) FROM s").selectList[0].expression.name, "COUNT");
  });

  it("keeps a column named distinct when no expression follows it", () => {
    for (const sql of ["SELECT distinct FROM s", "SELECT DISTINCT, a FROM s"]) {
      const ast = parse(sql);
      assert.equal(ast.distinct, false, sql);
      assert.equal(ast.selectList[0].expression.name.toUpperCase(), "DISTINCT");
    }
  });

  it("leaves ordinary queries not distinct", () => {
    assert.equal(parse("SELECT a FROM s").distinct, false);
  });
});
