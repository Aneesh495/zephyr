import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";
import { QueryOptimizer } from "../../src/sql/optimizer.js";

function plan(sql) {
  return new QueryOptimizer().optimize(new Parser(new Lexer(sql).tokenize()).parse());
}

describe("NOT operator", () => {
  it("parses NOT in the select list", () => {
    const expr = plan("SELECT NOT flag FROM s").scalarProjections[0].expr;
    assert.equal(expr.type, "UNARY_OP");
    assert.equal(expr.operator, "NOT");
    assert.equal(expr.expression.name, "flag");
  });

  it("applies NOT to the whole comparison", () => {
    const where = plan("SELECT a FROM s WHERE NOT a = 1").pushedPredicates[0];
    assert.equal(where.type, "UNARY_OP");
    assert.equal(where.operator, "NOT");
    assert.equal(where.expression.type, "BINARY_OP");
    assert.equal(where.expression.operator, "=");
  });

  it("binds NOT tighter than AND", () => {
    const where = plan("SELECT a FROM s WHERE NOT a = 1 AND b = 2").pushedPredicates;
    assert.equal(where.length, 2);
    assert.equal(where[0].type, "UNARY_OP");
    assert.equal(where[1].operator, "=");
  });

  it("accepts repeated NOT, parentheses, and lowercase not", () => {
    const twice = plan("SELECT NOT NOT a FROM s").scalarProjections[0].expr;
    assert.equal(twice.expression.type, "UNARY_OP");
    const grouped = plan("SELECT a FROM s WHERE NOT (a > 1)").pushedPredicates[0];
    assert.equal(grouped.operator, "NOT");
    assert.equal(grouped.expression.operator, ">");
    assert.equal(plan("SELECT a FROM s WHERE not a = 1").pushedPredicates[0].operator, "NOT");
  });

  it("reports columns inside NOT and still parses plain comparisons", () => {
    assert.deepEqual([...plan("SELECT a FROM s WHERE NOT active = 1").requiredColumns].sort(), ["a", "active"]);
    assert.equal(plan("SELECT a FROM s WHERE a = 1").pushedPredicates[0].operator, "=");
  });
});
