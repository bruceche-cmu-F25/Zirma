/** What the browser panes open, and where a page opened by a page goes (docs/design/dev-terminal-browser.md §5.4). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf, mayOpen, popupSize, siteTitle, whereToOpen } from "../src/web-address.ts";

const OWN = "http://127.0.0.1:7520";

test("an address as typed", () => {
  assert.equal(addressOf(" localhost:5173 "), "http://localhost:5173/");
  assert.equal(addressOf("example.com/a"), "https://example.com/a");
  assert.equal(addressOf("http://example.com"), "http://example.com/");
  for (const bad of ["", "  ", "file:///etc/hosts", "ftp://example.com"]) assert.equal(addressOf(bad), null, bad);
});

test("http and https only, and never Zirma's own address", () => {
  assert.equal(mayOpen("https://example.com/", OWN), true);
  assert.equal(mayOpen("http://127.0.0.1:5173/", OWN), true);
  for (const bad of [`${OWN}/`, `${OWN}/api/state`, "file:///etc/hosts", "javascript:alert(1)", "data:text/html,x", "zoommtg://join", "about:blank", ""]) assert.equal(mayOpen(bad, OWN), false, bad);
});

test("a sign-in pop-up is a window of its own; a new-tab link opens in the pane", () => {
  const signIn = { url: "https://accounts.example.com/signin", features: "width=500,height=600", disposition: "new-window" };
  assert.equal(whereToOpen(signIn, OWN), "window");
  // Opened empty, and given its address after.
  assert.equal(whereToOpen({ ...signIn, url: "about:blank" }, OWN), "window");
  assert.equal(whereToOpen({ ...signIn, features: "popup" }, OWN), "window");
  // A link for a new tab, a window.open without a size, a link pressed with ⌘ or ⇧.
  for (const disposition of ["foreground-tab", "background-tab", "new-window"]) assert.equal(whereToOpen({ url: "https://example.com/next", features: "", disposition }, OWN), "pane", disposition);
});

test("a pop-up is held to the same addresses", () => {
  for (const url of [`${OWN}/`, "file:///etc/hosts", "javascript:alert(1)", "zoommtg://join"]) {
    assert.equal(whereToOpen({ url, features: "width=500,height=600", disposition: "new-window" }, OWN), "nowhere", url);
    assert.equal(whereToOpen({ url, features: "", disposition: "foreground-tab" }, OWN), "nowhere", url);
  }
  assert.equal(whereToOpen({ url: "about:blank", features: "", disposition: "foreground-tab" }, OWN), "nowhere");
});

test("a pop-up has the size it asked for, as long as that is a small window", () => {
  assert.deepEqual(popupSize("width=520,height=610,left=100"), { width: 520, height: 610 });
  assert.deepEqual(popupSize("innerWidth=520, innerHeight=610"), { width: 520, height: 610 });
  assert.deepEqual(popupSize("popup"), { width: 500, height: 640 });
  assert.deepEqual(popupSize("width=1,height=1"), { width: 360, height: 420 }, "never too small to see its address");
  assert.deepEqual(popupSize("width=9999,height=9999"), { width: 900, height: 800 });
});

test("a pop-up is titled with the site it is on", () => {
  assert.equal(siteTitle("https://accounts.example.com/signin?next=https://bank.example"), "https://accounts.example.com");
  assert.equal(siteTitle("http://localhost:8080/x"), "http://localhost:8080");
  assert.equal(siteTitle("about:blank"), "");
});
