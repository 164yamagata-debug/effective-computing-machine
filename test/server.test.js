import { test } from "node:test";
import assert from "node:assert/strict";
import { compare } from "../lib/compare.js";
import { analyze } from "../lib/analyze.js";

// Importing the server modules catches syntax errors that would stop the app from starting.
test("server modules load", () => {
  assert.equal(typeof compare, "function");
  assert.equal(typeof analyze, "function");
});
