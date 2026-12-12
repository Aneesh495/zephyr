import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";
import { QueryOptimizer } from "../../src/sql/optimizer.js";

function parse(sql) {
  return new Parser(new Lexer(sql).tokenize()).parse();
}

describe("HAVING clause", () => {
  it("parses HAVING after GROUP BY", () => {
    const ast = parse("SELECT a, COUNT(*) FROM s GROUP BY a HAVING COUNT(*) > 2");
    assert.equal(ast.having.type, "BINARY_OP");
    assert.equal(ast.having.operator, ">");
    assert.equal(ast.having.right.value, 2);
    assert.deepEqual(ast.groupBy, ["a"]);
  });

  it("parses HAVING after a window and before EMIT", () => {
    const ast = parse("SELECT a FROM s GROUP BY a, WINDOW(TUMBLING, SIZE 5 SECONDS) HAVING COUNT(*) > 1 EMIT FINAL");
    assert.equal(ast.having.operator, ">");
    assert.equal(ast.window.windowType, "TUMBLING");
    assert.equal(ast.emitMode, "FINAL");
  });

  it("keeps having null when the clause is absent", () => {
    assert.equal(parse("SELECT a FROM s GROUP BY a").having, null);
  });

  it("still rejects tokens after a complete HAVING clause", () => {
    assert.throws(() => parse("SELECT a FROM s GROUP BY a HAVING a > 1 bogus"), /after end of query/);
  });

  it("optimizes a query with HAVING", () => {
    const plan = new QueryOptimizer().optimize(parse("SELECT a FROM s GROUP BY a HAVING COUNT(*) > 2"));
    assert.equal(plan.source, "s");
  });
});
