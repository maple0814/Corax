import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  taskTypes,
  scheduleLimit,
  type DeskResult,
  type TaskType,
  type DeskRequest,
} from "@corax/protocol";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { StudioProps } from "./types.js";
export function Tasks({ call, t, fail, launch, controls }: StudioProps) {
  const [data, set] = useState<Extract<DeskResult, { kind: "schedules" }>>(),
    [minutes, interval] = useState("60"),
    [task, select] = useState<TaskType>("changes"),
    [pending, wait] = useState(false),
    [epoch, bump] = useState(0);
  useEffect(() => {
    let active = true;
    function load() {
      void call({ kind: "schedules" })
        .then((v) => {
          if (active) set(v);
        })
        .catch(() => {
          if (active) fail("studioFailure");
        });
    }
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [epoch, call, fail]);
  async function save(
    q: Extract<DeskRequest, { kind: "schedule" | "changeSchedule" }>,
  ) {
    if (pending) return;
    wait(true);
    try {
      await call(q);
      fail();
    } catch (e) {
      fail(
        e instanceof Error && e.message === "desk_limit"
          ? "studioScheduleFull"
          : e instanceof Error && e.message === "desk_conflict"
            ? "deskConflict"
            : "studioFailure",
      );
    } finally {
      controls.refreshTasks();
      wait(false);
      bump((n) => n + 1);
    }
  }
  return (
    <>
      <strong>{t("studioQuick")}</strong>
      <small>{t("studioTaskRoutes")}</small>
      <div className="studio-bar">
        {taskTypes.map((k) => (
          <Button key={k} onClick={() => launch(k)}>
            {t(`studio${k}`)}
          </Button>
        ))}
      </div>
      <strong>{t("studioSchedule")}</strong>
      <small>{t("studioWhen")}</small>
      <div className="studio-bar">
        <Dropdown
          label={t("studioSchedule")}
          value={task}
          options={taskTypes.map((value) => ({
            value,
            label: t(`studio${value}`),
          }))}
          onChange={select}
        />
        <label>
          {t("studioMinutes")}{" "}
          <Input
            className="studio-number"
            type="number"
            min="1"
            max="43200"
            value={minutes}
            onChange={(e) => interval(e.target.value)}
          />
        </label>
        <Button
          disabled={
            !data ||
            data.items.length >= scheduleLimit ||
            pending ||
            !Number.isInteger(+minutes) ||
            +minutes < 1 ||
            +minutes > 43200
          }
          onClick={() =>
            data &&
            void save({
              kind: "schedule",
              revision: data.revision,
              minutes: +minutes,
              task,
            })
          }
        >
          {t("studioAdd")}
        </Button>
      </div>
      {data && data.items.length >= scheduleLimit && (
        <small role="status">{t("studioScheduleFull")}</small>
      )}
      {data?.items.map((r) => (
        <section key={r.id}>
          <strong>
            {t(`studio${r.task}`)} · {r.minutes} {t("studioMin")}
          </strong>
          <small>
            {r.paused
              ? t("studioPause")
              : t("studioNext") + " · " + new Date(r.next).toLocaleString()}
          </small>
          <div className="studio-bar">
            <Button onClick={() => launch(r.task)}>
              {t(`studio${r.task}`)}
            </Button>
            {r.history[0]?.state === "waiting" && (
              <Button
                disabled={pending}
                onClick={() =>
                  void save({
                    kind: "changeSchedule",
                    id: r.id,
                    revision: data.revision,
                    action: "ack",
                  })
                }
              >
                {t("studioAck")}
              </Button>
            )}
            {([r.paused ? "resume" : "pause", "check", "remove"] as const).map(
              (action) => (
                <Button
                  key={action}
                  disabled={pending}
                  onClick={() =>
                    void save({
                      kind: "changeSchedule",
                      revision: data.revision,
                      id: r.id,
                      action,
                    })
                  }
                >
                  {t(
                    action === "pause"
                      ? "studioPause"
                      : action === "resume"
                        ? "studioResume"
                        : action === "check"
                          ? "studioCheck"
                          : "studioRemove",
                  )}
                </Button>
              ),
            )}
          </div>
          {r.history.map((h, i) => (
            <small key={i}>
              {new Date(h.at).toLocaleString()} ·{" "}
              {h.state === "done"
                ? t("deskReview") + " " + h.detail
                : t(
                    h.state === "acknowledged"
                      ? "studioHandled"
                      : h.state === "waiting"
                        ? "studioWaiting"
                        : "deskNotGit",
                  )}
            </small>
          ))}
        </section>
      ))}
    </>
  );
}
