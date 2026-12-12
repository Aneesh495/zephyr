import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";
import { QueryOptimizer } from "../../src/sql/optimizer.js";

function plan(sql) {
  return new QueryOptimizer().optimize(new Parser(new Lexer(sql).tokenize()).parse());
}

describe("TRUE, FALSE, and NULL literals", () => {
  it("parses TRUE and FALSE as boolean literals regardless of case", () => {
    for (const [sql, value] of [["SELECT TRUE FROM s", true], ["SELECT true FROM s", true], ["SELECT False FROM s", false]]) {
      const expr = plan(sql).scalarProjections[0].expr;
      assert.equal(expr.type, "LITERAL", sql);
      assert.equal(expr.literalType, "BOOLEAN", sql);
      assert.equal(expr.value, value, sql);
    }
  });

  it("parses NULL as a null literal", () => {
    const expr = plan("SELECT NULL FROM s").scalarProjections[0].expr;
    assert.equal(expr.type, "LITERAL");
    assert.equal(expr.literalType, "NULL");
    assert.equal(expr.value, null);
  });

  it("parses boolean literals in WHERE comparisons", () => {
    const predicate = plan("SELECT a FROM s WHERE flag = FALSE").pushedPredicates[0];
    assert.equal(predicate.right.type, "LITERAL");
    assert.equal(predicate.right.literalType, "BOOLEAN");
    assert.equal(predicate.right.value, false);
  });

  it("keeps quoted true as a string and similar names as identifiers", () => {
    const quoted = plan('SELECT "true" FROM s').scalarProjections[0].expr;
    assert.equal(quoted.literalType, "STRING");
    assert.equal(quoted.value, "true");
    const name = plan("SELECT nullable FROM s").scalarProjections[0].expr;
    assert.equal(name.type, "IDENTIFIER");
    assert.equal(name.name, "nullable");
  });
});
