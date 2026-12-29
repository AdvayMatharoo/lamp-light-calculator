import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("print report trigger and report content use unique element IDs", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const button = html.match(/<button\b[^>]*id="([^"]+)"[^>]*>Print one-page report<\/button>/);
  const content = html.match(/<section\b[^>]*id="([^"]+)"[^>]*aria-label="Lighting design report"/);

  assert.ok(button, "print button exists");
  assert.ok(content, "report content section exists");
  assert.notEqual(button[1], content[1]);
  assert.equal(ids.filter((id) => id === button[1]).length, 1);
  assert.equal(ids.filter((id) => id === content[1]).length, 1);
});
