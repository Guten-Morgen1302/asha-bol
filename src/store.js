import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";

// Tiny file-backed store so the app runs with zero keys and zero external services.
// One JSON file, atomic writes. Swap for a hosted table later; the interface stays the same.
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, "records.json");
    mkdirSync(dir, { recursive: true });
    this.data = { records: [], counters: {} };
    if (existsSync(this.file)) {
      try {
        this.data = JSON.parse(readFileSync(this.file, "utf8"));
        if (!Array.isArray(this.data.records)) this.data.records = [];
        if (!this.data.counters) this.data.counters = {};
      } catch {
        this.data = { records: [], counters: {} };
      }
    }
  }

  persist() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.file);
  }

  get(clientId) {
    return this.data.records.find((r) => r.client_id === clientId) || null;
  }

  add(rec) {
    this.data.records.push(rec);
    if (this.data.records.length > 2000) this.data.records.shift(); // row cap
    this.persist();
  }

  list(limit = 100) {
    return this.data.records
      .filter((r) => r.is_demo)
      .slice()
      .sort((a, b) => (a.saved_at < b.saved_at ? 1 : -1))
      .slice(0, limit);
  }

  countForWoman(name) {
    return this.data.records.filter((r) => r.record && r.record.woman_name === name).length;
  }

  bump(counter) {
    this.data.counters[counter] = (this.data.counters[counter] || 0) + 1;
    this.persist();
    return this.data.counters[counter];
  }

  counter(counter) {
    return this.data.counters[counter] || 0;
  }

  reset() {
    this.data = { records: [], counters: {} };
    this.persist();
  }
}
