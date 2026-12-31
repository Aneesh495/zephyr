/**
 * test/unit/sql/optimizer.test.js
 *
 * Verifies QueryOptimizer constant folding, projection pruning,
 * filter pushdown conjunct extraction, and physical execution plan compilation.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../../src/sql/lexer.js";
import { Parser } from "../../../src/sql/parser.js";
import { QueryOptimizer } from "../../../src/sql/optimizer.js";
import { BinaryOpNode, IdentifierNode, LiteralNode, QueryNode, SelectItemNode } from "../../../src/sql/ast.js";

function optimizeSql(sql) {
  const tokens = new Lexer(sql).tokenize();
  const ast = new Parser(tokens).parse();
  const opt = new QueryOptimizer();
  return opt.optimize(ast);
}

describe("Stream-SQL Query Optimizer & Logical Planner", () => {
  it("folds constant mathematical expressions during optimization pass", () => {
    const sql = "SELECT price, 10 * 5 AS multiplier FROM trades WHERE price > 20 + 5;";
    const plan = optimizeSql(sql);

    // 10 * 5 must fold to 50
    const proj = plan.scalarProjections.find((p) => p.alias === "multiplier");
    assert.ok(proj.expr instanceof LiteralNode);
    assert.strictEqual(proj.expr.value, 50);

    // 20 + 5 must fold to 25
    const pred = plan.pushedPredicates[0];
    assert.strictEqual(pred.right.value, 25);
  });

  it("extracts exact minimal set of required columns for projection pruning", () => {
    const sql = `
      SELECT symbol, AVG(price) AS avg_price
      FROM trades
      WHERE volume > 1000
      GROUP BY symbol, WINDOW(TUMBLING, SIZE 5 SECONDS);
    `;
    const plan = optimizeSql(sql);

    // Required columns must be: symbol, price, volume
    assert.ok(plan.requiredColumns.has("symbol"));
    assert.ok(plan.requiredColumns.has("price"));
    assert.ok(plan.requiredColumns.has("volume"));
    assert.strictEqual(plan.requiredColumns.size, 3);
  });

  it("splits multiple AND predicates into distinct pushed down filters", () => {
    const sql = "SELECT * FROM orders WHERE status = 'COMPLETED' AND amount >= 500 AND country = 'US';";
    const plan = optimizeSql(sql);

    assert.strictEqual(plan.pushedPredicates.length, 3);
    assert.strictEqual(plan.pushedPredicates[0].left.name, "status");
    assert.strictEqual(plan.pushedPredicates[1].left.name, "amount");
    assert.strictEqual(plan.pushedPredicates[2].left.name, "country");
  });
});

function predicate(i) {
  // Repeated columns and nested non-AND operators exercise required-column
  // insertion order and ensure OR is never moved across the predicate boundary.
  const col = new IdentifierNode("c" + (i % 31));
  const sum = new BinaryOpNode(new LiteralNode(i, "NUMBER"), "+", new LiteralNode(2, "NUMBER"));
  const cmp = new BinaryOpNode(col, ">", sum);
  return i % 7 === 0
    ? new BinaryOpNode(cmp, "OR", new BinaryOpNode(new IdentifierNode("alt"), "=", new LiteralNode(i, "NUMBER")))
    : cmp;
}

function treeFor(leaves, shape) {
  if (shape === "left") return leaves.reduce((a, b) => new BinaryOpNode(a, "AND", b));
  if (shape === "right") return leaves.reduceRight((b, a) => new BinaryOpNode(a, "AND", b));
  if (leaves.length === 1) return leaves[0];
  const mid = Math.floor(leaves.length / 2);
  return new BinaryOpNode(treeFor(leaves.slice(0, mid), shape), "AND", treeFor(leaves.slice(mid), shape));
}

function queryFor(leaves, shape) {
  return new QueryNode({from: "events", selectList: [new SelectItemNode(new IdentifierNode("result"))],
    where: treeFor(leaves, shape)});
}

function checkPlan(plan, n) {
  assert.equal(plan.pushedPredicates.length, n);
  const columns = new Set(["result"]);
  for (let i = 0; i < n; i++) {
    const row = plan.pushedPredicates[i];
    const cmp = i % 7 === 0 ? row.left : row;
    columns.add("c" + (i % 31));
    if (i % 7 === 0) {
      columns.add("alt");
      assert.equal(row.operator, "OR");
      assert.equal(row.right.left.name, "alt");
      assert.equal(row.right.right.value, i);
    }
    assert.equal(cmp.operator, ">");
    assert.equal(cmp.left.name, "c" + (i % 31));
    assert.ok(cmp.right instanceof LiteralNode);
    assert.equal(cmp.right.value, i + 2);
  }
  assert.deepEqual([...plan.requiredColumns], [...columns]);
}

it("prepares deep conjunction spines in stable literal order without exhausting the stack", () => {
  for (const shape of ["left", "right", "balanced"]) {
    for (const n of [1, 8, 127, 16384]) {
      const leaves = Array.from({length: n}, (_, i) => predicate(i));
      checkPlan(new QueryOptimizer().optimize(queryFor(leaves, shape)), n);
    }
  }
});
