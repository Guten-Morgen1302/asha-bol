// Demo reset: clears saved records and counters. Usage: npm run reset  (or DATA_DIR=/data node scripts/reset.js)
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "../src/store.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dir = process.env.DATA_DIR || join(root, "runtime-data");
new Store(dir).reset();
console.log(`Demo data cleared in ${dir}`);
