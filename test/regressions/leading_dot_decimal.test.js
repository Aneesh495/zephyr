import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../../src/sql/lexer.js";
import { Parser } from "../../src/sql/parser.js";

function parse(sql) {
  return new Parser(new Lexer(sql).tokenize()).parse();
}

describe("decimals that start with a point", () => {
  it("reads .5 as 0.5 in the select list and in WHERE", () => {
    assert.equal(parse("SELECT .5 FROM s").selectList[0].expression.value, 0.5);
    assert.equal(parse("SELECT a FROM s WHERE a < .75").where.right.value, 0.75);
  });

  it("keeps a dot between identifiers as member access", () => {
    assert.equal(parse("SELECT s.a FROM s").selectList[0].expression.name, "s.a");
  });

  it("rejects malformed leading-dot numbers", () => {
    assert.throws(() => parse("SELECT .5.6 FROM s"), /Malformed numeric literal/);
    assert.throws(() => parse("SELECT .5abc FROM s"), /Malformed numeric literal/);
  });

  it("still rejects a bare point and still accepts ordinary decimals", () => {
    assert.throws(() => parse("SELECT . FROM s"));
    assert.equal(parse("SELECT 1.5 FROM s").selectList[0].expression.value, 1.5);
  });
});
