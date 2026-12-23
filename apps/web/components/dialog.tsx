"use client";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

export function Dialog({ title, onDismiss, children, hideTitle }: {
  title: string; onDismiss: () => void; children: ReactNode; hideTitle?: boolean;
}) {
  const label = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="panel" ref={ref} aria-labelledby={label} onCancel={onDismiss}>
    <div className="stack">
      <h2 id={label} className={hideTitle ? "sr-only" : undefined}>{title}</h2>
      {children}
    </div>
  </dialog>;
}
