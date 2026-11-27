import { STATUS_ORDER, type TaskStatus } from "./statusConfig";
import { matchesTaskPeriod } from "./taskTableCopy";

export type TaskTableStatusFilter = TaskStatus | "active" | "all";

export function restoreTaskTableStatus(value: unknown, legacy = false): TaskTableStatusFilter {
  // Upgrade the old default/progress view once; keep saved historical status views.
  if (legacy && (value === "all" || value === "in_progress")) return "active";
  return value === "active" || value === "all" || STATUS_ORDER.includes(value as TaskStatus)
    ? value as TaskTableStatusFilter
    : "active";
}

export function matchesTaskTableView(
  task: Parameters<typeof matchesTaskPeriod>[0],
  status: TaskTableStatusFilter,
  period: Parameters<typeof matchesTaskPeriod>[1],
) {
  // Match the Kanban work column regardless of missing dates or month boundaries.
  if (status === "active") return task.status === "planned" || task.status === "in_progress";
  if (status !== "all" && task.status !== status) return false;
  // Open queues stay visible in every status view, including All after Done.
  // Period filters restrict completed history only.
  return task.status !== "done" || matchesTaskPeriod(task, period);
}
