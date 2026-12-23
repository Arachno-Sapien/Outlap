// Compiles the physics for the browser. Run it with `npm run wasm`.
//
// Rust writes down which file each error message comes from, with the whole path.
// That would publish the name of whoever built it, so their folders are left out.
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../..", import.meta.url)).replace(
  /[\\/]$/,
  "",
);
const TARGET = "wasm32-unknown-unknown";
// The last one that fits is used, so the longer path comes last.
const flags = [
  `--remap-path-prefix=${homedir()}=home`,
  `--remap-path-prefix=${REPO}=outlap`,
];

const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, {
    cwd: REPO,
    stdio: "inherit",
    // Separated like this, a path can have spaces in it.
    env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
  });

run("cargo", "build", "--release", "-p", "outlap-wasm", "--target", TARGET);
run(
  "wasm-bindgen",
  "--target",
  "web",
  "--out-dir",
  "web/src/wasm",
  `target/${TARGET}/release/outlap_wasm.wasm`,
);
