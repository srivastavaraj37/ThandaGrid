"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DiscomRole } from "@/lib/discom-roles";
import { Field, Problem, RolePicker } from "./fields";
import { StaffPass } from "./staff-pass";

export type PersonTask = { kind: "add" } | { kind: "reset"; id: string; name: string; login: string; role: DiscomRole };
interface Props {
  busy: boolean;
  problem: string | null;
  /** the new password, or null when nothing was changed */
  onSend: (body: object) => Promise<string | null>;
  onClose: () => void;
}

/** Adds a person, or gives one a new password. The pass beside the form fills in as you type, and then shows the password once. */
export function PersonSheet({ task, ...rest }: { task: PersonTask | null } & Props) {
  return task && <Sheet task={task} {...rest} />;
}

function Sheet({ task, busy, problem, onSend, onClose }: { task: PersonTask } & Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(task.kind === "reset" ? task.name : "");
  const [login, setLogin] = useState(task.kind === "reset" ? task.login : "");
  const [role, setRole] = useState<DiscomRole>(task.kind === "reset" ? task.role : "operator");
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const made = await onSend(task.kind === "add" ? { action: "add", name, login, role } : { action: "reset", id: task.id });
    if (made) setPassword(made);
  };
  const title = password ? "Give them this password" : task.kind === "add" ? "Add a person" : `New password for ${name}?`;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="person-title"
      className="sheet m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-4xl overflow-y-auto rounded-2xl bg-surface p-0 text-ink backdrop:bg-[rgba(8,10,12,0.6)]"
    >
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,23rem)]">
        <form onSubmit={send} noValidate className="flex flex-col gap-5 p-6 sm:p-9">
          <h2 id="person-title" className="m-0 pr-10 text-3xl leading-tight font-semibold md:pr-0">
            {title}
          </h2>
          {password ? (
            <>
              <p className="m-0 text-ink-soft">You see it only now. Tell them in person or by phone.</p>
              <output className="block rounded-lg border border-line-strong px-4 py-4 text-2xl font-semibold break-all select-all">{password}</output>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard.writeText(password).then(
                      () => setCopied(true),
                      () => {},
                    )
                  }
                  className="btn"
                >
                  {copied ? "Copied" : "Copy password"}
                </button>
                <button type="button" onClick={() => ref.current?.close()} className="btn btn-main">
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              {task.kind === "add" ? (
                <>
                  <Field label="Name" autoComplete="off" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
                  <Field label="User ID" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={60} value={login} onChange={(e) => setLogin(e.target.value)} />
                  <RolePicker value={role} onChange={setRole} />
                </>
              ) : (
                <p className="m-0">The old password stops working at once. You will see the new one here.</p>
              )}
              {problem && <Problem>{problem}</Problem>}
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className="btn btn-main disabled:opacity-60">
                  {busy ? "One moment…" : task.kind === "add" ? "Add this person" : "Make a new password"}
                </button>
                <button type="button" onClick={() => ref.current?.close()} className="btn">
                  Cancel
                </button>
              </div>
            </>
          )}
        </form>
        <div className="flex items-center justify-center bg-surface-2 px-6 pt-16 pb-8 max-md:order-first sm:px-8 md:pb-16">
          <StaffPass name={name} login={login.toLowerCase()} role={role} />
        </div>
      </div>
      <button
        type="button"
        onClick={() => ref.current?.close()}
        aria-label="Close"
        className="absolute top-3 right-3 z-10 flex h-11 w-11 items-center justify-center rounded-md transition-colors hover:bg-surface-2 md:hover:bg-surface"
      >
        <X size={22} aria-hidden />
      </button>
    </dialog>
  );
}
