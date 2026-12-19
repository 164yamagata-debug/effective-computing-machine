import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { saveImage } from "../lib/save-image.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]).toString("base64");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "mieru-"));

test("saves a png and never overwrites", async () => {
  const dir = path.join(tmp(), "ミエール");
  assert.equal(await saveImage(PNG, "ミエール_A.png", dir), "ミエール_A.png");
  assert.equal(await saveImage(PNG, "ミエール_A.png", dir), "ミエール_A_2.png");
  assert.equal(fs.readdirSync(dir).length, 2);
});

test("file name cannot leave the folder", async () => {
  const dir = path.join(tmp(), "in");
  const file = await saveImage(PNG, "../../evil.png", dir);
  assert.ok(!file.includes("/"));
  assert.deepEqual(fs.readdirSync(dir), [file]);
  assert.deepEqual(fs.readdirSync(path.dirname(dir)), ["in"]);
});

test("only png data is accepted", async () => {
  await assert.rejects(saveImage(Buffer.from("hello").toString("base64"), "x", tmp()), { code: "bad_images" });
});
