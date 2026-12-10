import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import type { Bindings } from "../lib/config";
import type { EngineContext, TaskParams } from "./engine";
import { beginRun, failRun, finishRun, runStep } from "./engine";
import { taskById } from "./store";

/**
 * One run of one task (Cloudflare Workflows). Each plan step is its own Workflow step, so a step
 * gets fresh CPU time, survives restarts and is retried on infrastructure errors. The real
 * state (status, checkpoints, trail) lives in D1; Workflow step results only say "go on" or "stop".
 */
export class TaskWorkflow extends WorkflowEntrypoint<Bindings, TaskParams> {
  async run(event: Readonly<WorkflowEvent<TaskParams>>, step: WorkflowStep): Promise<void> {
    const params = event.payload;
    const ctx: EngineContext = { env: this.env, waitUntil: (promise) => this.ctx.waitUntil(promise) };
    const retry = { retries: { limit: 2, delay: "2 seconds" as const, backoff: "exponential" as const }, timeout: "10 minutes" as const };

    try {
      const begun = await step.do("begin", retry, () => beginRun(ctx, params));
      if (!begun.ok) return;
      for (let index = 0; index < begun.steps; index++) {
        const outcome = await step.do(`step-${index}`, retry, () => runStep(ctx, params, index));
        if (outcome.stop) return;
      }
      await step.do("finish", retry, () => finishRun(ctx, params));
    } catch (error) {
      console.error("Task run failed", error);
      await step.do("fail", async () => {
        const task = await taskById(this.env.DB, params.taskId);
        if (task && task.run === params.run) await failRun(ctx, task, "The task stopped because of an error. You can resume it.");
        return { ok: true };
      });
    }
  }
}
