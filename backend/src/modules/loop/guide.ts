import { AppError } from "../../shared/errors.js";

/** 首局弱引导的顺序。客户端文案按这些编号展示，不要在这里改战斗或修为。 */
export const GUIDE_STEPS = ["cultivate", "adventure", "report", "bag", "breakthrough", "cave"] as const;

export type GuideStep = (typeof GUIDE_STEPS)[number];

export type GuideRecord = {
  status: "active" | "done";
  step: GuideStep | "done";
  completed: GuideStep[];
};

export const ACTIVE_GUIDE: GuideRecord = { status: "active", step: "cultivate", completed: [] };

function isStep(value: unknown): value is GuideStep {
  return typeof value === "string" && (GUIDE_STEPS as readonly string[]).includes(value);
}

function completedOf(value: unknown): GuideStep[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const completed: GuideStep[] = [];
  for (const item of value) {
    if (isStep(item) && !completed.includes(item)) {
      completed.push(item);
    }
  }
  return completed;
}

/** 没有记录或认不出的旧数据视为已结束，避免老玩家被重新拦住。 */
export function normalizeGuide(raw: unknown): GuideRecord {
  if (!raw || typeof raw !== "object") {
    return { status: "done", step: "done", completed: [] };
  }
  const row = raw as { status?: unknown; step?: unknown; completed?: unknown };
  const completed = completedOf(row.completed);
  if (row.status === "done" || row.step === "done") {
    return { status: "done", step: "done", completed };
  }
  if (row.status === "active" && isStep(row.step)) {
    return { status: "active", step: row.step, completed };
  }
  return { status: "done", step: "done", completed: [] };
}

/** complete 只接受当前这一步。skip 结束。replay 从头再看。都不改修为、物品或战斗。 */
export function applyGuide(current: GuideRecord, op: string, step?: string): GuideRecord {
  if (op === "replay") {
    return { status: "active", step: "cultivate", completed: [] };
  }
  if (op === "skip") {
    return { status: "done", step: "done", completed: [...current.completed] };
  }
  if (op !== "complete") {
    throw new AppError("INVALID_INPUT", "请选择完成、跳过或再看一次");
  }
  if (current.status !== "active" || !isStep(current.step) || step !== current.step) {
    return current;
  }
  const completed = current.completed.includes(current.step) ? [...current.completed] : [...current.completed, current.step];
  const next = GUIDE_STEPS[GUIDE_STEPS.indexOf(current.step) + 1];
  if (!next) {
    return { status: "done", step: "done", completed };
  }
  return { status: "active", step: next, completed };
}
