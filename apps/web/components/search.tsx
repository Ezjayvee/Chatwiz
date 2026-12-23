"use client";
import { Icon } from "./icon";

export function Search({ label, value, onChange, compact }: {
  label: string; value: string; onChange: (query: string) => void; compact?: boolean;
}) {
  return <form role="search" className={compact ? "compact-search" : "inline-form"} onSubmit={event => {
    event.preventDefault();
    onChange(String(new FormData(event.currentTarget).get("q")).trim());
  }}>
    <input type="search" aria-label={label} placeholder={label} name="q" maxLength={100} defaultValue={value} />
    <button className={compact ? "icon-control" : "secondary"} aria-label="Search">{compact ? <Icon name="Search" size={20} /> : "Search"}</button>
    {value && <button type="button" className="text-link" onClick={event => {
      const input = event.currentTarget.form?.querySelector("input");
      if (input) input.value = "";
      onChange("");
    }}>Clear</button>}
  </form>;
}
