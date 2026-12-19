import assert from "node:assert/strict";
import { test } from "node:test";
import { homeNodeConfig, plistFor } from "../src/home-node.ts";

const config = (env: NodeJS.ProcessEnv) => homeNodeConfig({ runtime: "/Apps/Zirma", cli: "/src/cli.ts", env });

test("a trial world of its own keeps its secrets in a file, so its node never reads the development keychain", () => {
  const trial = config({ ZIRMA_ENV: "development", ZIRMA_DATA_DIR: "/tmp/trial" });
  assert.equal(trial.env.ZIRMA_SECRETS, "file");
  assert.match(plistFor(trial), /<key>ZIRMA_SECRETS<\/key><string>file<\/string>/);
  assert.match(plistFor(trial), /<string>--data-dir<\/string>\n {4}<string>\/tmp\/trial<\/string>/);
});

test("ZIRMA_SECRETS and ZIRMA_UI_DIR reach the node when they are set", () => {
  const trial = config({ ZIRMA_DATA_DIR: "/tmp/trial", ZIRMA_SECRETS: "file", ZIRMA_UI_DIR: "/tmp/ui" });
  assert.equal(trial.env.ZIRMA_SECRETS, "file");
  assert.equal(trial.env.ZIRMA_UI_DIR, "/tmp/ui");
  assert.match(plistFor(trial), /<key>ZIRMA_UI_DIR<\/key><string>\/tmp\/ui<\/string>/);
});

test("a trial may still ask for a keychain on purpose", () => {
  assert.equal(config({ ZIRMA_DATA_DIR: "/tmp/trial", ZIRMA_SECRETS: "keychain" }).env.ZIRMA_SECRETS, "keychain");
  const named = config({ ZIRMA_DATA_DIR: "/tmp/trial", ZIRMA_KEYCHAIN_SERVICE: "Zirma Trial" });
  assert.equal(named.env.ZIRMA_SECRETS, undefined);
  assert.equal(named.env.ZIRMA_KEYCHAIN_SERVICE, "Zirma Trial");
});

test("production and the development stage's own world keep their keychains and their agents unchanged", () => {
  const production = config({ ZIRMA_ENV: "production" });
  assert.deepEqual(production.env, { ZIRMA_ENV: "production" });
  assert.equal(production.label, "zirma.home-node");
  assert.equal(production.port, 7480);
  assert.doesNotMatch(plistFor(production), /ZIRMA_SECRETS|--data-dir/);
  const development = config({});
  assert.deepEqual(development.env, { ZIRMA_ENV: "development" });
  assert.equal(development.label, "zirma.home-node.dev");
  assert.equal(development.port, 7491);
});
