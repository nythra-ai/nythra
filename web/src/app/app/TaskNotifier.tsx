"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { TaskStatus, TasksResponse } from "@nythra/shared";
import { apiGet } from "@/lib/api";
import { isActive, notificationsOn } from "@/lib/tasks";

/**
 * Shows a browser notification when one of your tasks finishes or fails, while a Nythra tab is
 * open and you turned notifications on. (Email covers the rest, for signed-in people.)
 */
export function TaskNotifier() {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let known = new Map<string, TaskStatus>();
    let first = true;

    const poll = async () => {
      if (stopped) return;
      if (!notificationsOn()) {
        known = new Map();
        first = true;
        timer = setTimeout(poll, 10_000);
        return;
      }
      const result = await apiGet<TasksResponse>("/tasks");
      let busy = false;
      let waiting = false;
      if (result.ok) {
        for (const task of result.data.tasks) {
          const before = known.get(task.id);
          const finished = task.status === "done" || task.status === "failed";
          const wasOpen = before !== undefined && !["done", "failed", "cancelled"].includes(before);
          if (!first && wasOpen && finished) {
            const note = new Notification(task.status === "done" ? "Task done" : "Task stopped", {
              body: task.title,
              tag: `nythra-task-${task.id}`,
            });
            note.onclick = () => {
              window.focus();
              router.push(`/app/tasks?id=${task.id}`);
            };
          }
          busy ||= isActive(task.status);
          waiting ||= task.status === "proposed";
        }
        known = new Map(result.data.tasks.map((task) => [task.id, task.status]));
        first = false;
      }
      timer = setTimeout(poll, busy ? 4000 : waiting ? 8000 : 20_000);
    };

    const restart = () => {
      clearTimeout(timer);
      void poll();
    };
    window.addEventListener("nythra:task-notify", restart);
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("nythra:task-notify", restart);
    };
  }, [router]);
  return null;
}
