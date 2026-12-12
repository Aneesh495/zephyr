import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";
import { QueryOptimizer } from "../../src/sql/optimizer.js";

function plan(sql) {
  return new QueryOptimizer().optimize(new Parser(new Lexer(sql).tokenize()).parse());
}

describe("unary minus and plus", () => {
  it("folds a negated numeric literal", () => {
    const expr = plan("SELECT -5 FROM s").scalarProjections[0].expr;
    assert.equal(expr.type, "LITERAL");
    assert.equal(expr.value, -5);
  });

  it("keeps a negated column as a unary operation", () => {
    const expr = plan("SELECT -a FROM s").scalarProjections[0].expr;
    assert.equal(expr.type, "UNARY_OP");
    assert.equal(expr.operator, "-");
    assert.equal(expr.expression.name, "a");
  });

  it("accepts a negative operand after a binary operator or comparison", () => {
    const sum = plan("SELECT a + -1 FROM s").scalarProjections[0].expr;
    assert.equal(sum.operator, "+");
    assert.equal(sum.right.value, -1);
    const where = plan("SELECT a FROM s WHERE a > -3").pushedPredicates[0];
    assert.equal(where.operator, ">");
    assert.equal(where.right.value, -3);
  });

  it("binds unary minus tighter than multiplication", () => {
    const expr = plan("SELECT -(a + 1) * 2 FROM s").scalarProjections[0].expr;
    assert.equal(expr.type, "BINARY_OP");
    assert.equal(expr.operator, "*");
    assert.equal(expr.left.type, "UNARY_OP");
    const product = plan("SELECT a * -b FROM s").scalarProjections[0].expr;
    assert.equal(product.operator, "*");
    assert.equal(product.right.type, "UNARY_OP");
  });

  it("applies repeated signs and unary plus", () => {
    assert.equal(plan("SELECT - -5 FROM s").scalarProjections[0].expr.value, 5);
    assert.equal(plan("SELECT 2 - -3 FROM s").scalarProjections[0].expr.value, 5);
    assert.equal(plan("SELECT +5 FROM s").scalarProjections[0].expr.value, 5);
  });

  it("still subtracts and reports columns inside a negation", () => {
    const expr = plan("SELECT a - 1 FROM s").scalarProjections[0].expr;
    assert.equal(expr.type, "BINARY_OP");
    assert.equal(expr.operator, "-");
    assert.deepEqual([...plan("SELECT -amount FROM s").requiredColumns], ["amount"]);
  });
});
