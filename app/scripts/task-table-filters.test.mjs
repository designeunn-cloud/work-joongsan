import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cache = new Map();
function load(filename) {
  const absolute = path.resolve(root, filename);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const mod = new Module(absolute);
  cache.set(absolute, mod);
  mod.require = name => name.startsWith(".")
    ? load(path.resolve(path.dirname(absolute), `${name}.ts`)) : require(name);
  mod._compile(ts.transpileModule(fs.readFileSync(absolute, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, absolute);
  return mod.exports;
}

const { matchesTaskTableView, restoreTaskTableStatus } = load("lib/taskTableFilters.ts");
const period = { basis: "startDate", mode: "month", year: 2026, month: 11, quarter: 4 };
const base = { status: "planned", startDate: null, requestDate: null, dueDate: null, completedAt: null, endDate: null };
const tasks = [
  { ...base, id: "future-request", requestDate: "2026-12-31" },
  { ...base, id: "no-dates" },
  { ...base, id: "past-request", requestDate: "2026-11-26" },
  { ...base, id: "today-request", requestDate: "2026-11-27" },
  { ...base, id: "started-17", status: "in_progress", startDate: "2026-11-17" },
  { ...base, id: "started-26", status: "in_progress", startDate: "2026-11-26" },
  { ...base, id: "done", status: "done", startDate: "2026-11-10", completedAt: "2026-11-25" },
  { ...base, id: "submitted", status: "submitted", startDate: "2026-11-20" },
  { ...base, id: "held", status: "review", startDate: "2026-11-20" },
];

test("the default view shows all four waiting and two ongoing tasks, matching Kanban", () => {
  const status = restoreTaskTableStatus(undefined);
  assert.equal(status, "active");
  assert.deepEqual(tasks.filter(task => matchesTaskTableView(task, status, period)).map(task => task.id),
    tasks.slice(0, 6).map(task => task.id));
});

test("active work stays visible across month/year changes and completion-date filters", () => {
  const old = { ...base, status: "in_progress", startDate: "2025-01-01" };
  assert.equal(matchesTaskTableView(old, "active", period), true);
  for (const basis of ["startDate", "requestDate", "completedAt"]) {
    assert.equal(matchesTaskTableView(base, "active", { ...period, basis, mode: "quarter", year: 2027, quarter: 1 }), true);
  }
});

test("waiting-only view includes every waiting task regardless of missing or out-of-period dates", () => {
  for (const basis of ["startDate", "requestDate", "completedAt"]) {
    for (const mode of ["month", "quarter"]) {
      const selectedPeriod = { ...period, basis, mode, year: 2027, month: 1, quarter: 1 };
      assert.deepEqual(tasks.filter(task => matchesTaskTableView(task, "planned", selectedPeriod)).map(task => task.id),
        tasks.slice(0, 4).map(task => task.id));
    }
  }
  assert.equal(matchesTaskTableView({ ...base, startDate: "2025-01-01" }, "planned", period), true);
});

test("all view retains every open task under any period or date basis", () => {
  const open = tasks.filter(task => task.status !== "done");
  const oldOngoing = { ...base, id: "old-ongoing", status: "in_progress", startDate: "2025-01-01" };
  const candidates = [...tasks, oldOngoing];
  for (const basis of ["startDate", "requestDate", "completedAt"]) {
    for (const mode of ["month", "quarter"]) {
      const outsidePeriod = { ...period, basis, mode, year: 2027, month: 1, quarter: 1 };
      assert.deepEqual(candidates.filter(task => matchesTaskTableView(task, "all", outsidePeriod)).map(task => task.id),
        [...open, oldOngoing].map(task => task.id));
    }
  }
  assert.deepEqual(tasks.filter(task => matchesTaskTableView(task, "all", period)).map(task => task.id), tasks.map(task => task.id));
  const completedPeriod = { ...period, basis: "completedAt" };
  assert.deepEqual(tasks.filter(task => matchesTaskTableView(task, "all", completedPeriod)).map(task => task.id), tasks.map(task => task.id));
});

test("individual open-status queues ignore periods without showing other statuses", () => {
  for (const status of ["planned", "in_progress", "submitted", "review"]) {
    for (const basis of ["startDate", "requestDate", "completedAt"]) {
      const outsidePeriod = { ...period, basis, year: 2027, month: 1 };
      assert.deepEqual(tasks.filter(task => matchesTaskTableView(task, status, outsidePeriod)).map(task => task.id),
        tasks.filter(task => task.status === status).map(task => task.id));
    }
  }
});

test("completed history retains explicit status and date filters", () => {
  assert.equal(matchesTaskTableView(base, "planned", { ...period, year: "all", month: "all" }), true);
  assert.equal(matchesTaskTableView(tasks[4], "in_progress", period), true);
  assert.equal(matchesTaskTableView(tasks[6], "all", { ...period, month: 10 }), false);
  assert.equal(matchesTaskTableView(tasks[6], "all", { ...period, basis: "completedAt", month: 10 }), false);
  assert.equal(matchesTaskTableView(tasks[6], "done", { ...period, basis: "completedAt", month: 10 }), false);
  assert.equal(matchesTaskTableView(tasks[6], "done", { ...period, basis: "completedAt" }), true);
  assert.equal(matchesTaskTableView(tasks[4], "done", { ...period, basis: "completedAt" }), false);
  assert.equal(matchesTaskTableView(base, "done", { ...period, basis: "completedAt" }), false);
});

test("legacy default/progress filters upgrade once while explicit saved views persist", () => {
  assert.equal(restoreTaskTableStatus("all", true), "active");
  assert.equal(restoreTaskTableStatus("in_progress", true), "active");
  for (const status of ["all", "planned", "in_progress", "submitted", "review", "done", "active"]) {
    assert.equal(restoreTaskTableStatus(status), status);
  }
  for (const status of ["planned", "submitted", "review", "done"]) {
    assert.equal(restoreTaskTableStatus(status, true), status);
  }
  for (const value of [null, undefined, "invalid", 1, {}]) assert.equal(restoreTaskTableStatus(value), "active");
});
