"use client";
export function Search({ label, value, onChange }: { label: string; value: string; onChange: (query: string) => void }) {
  return <form role="search" className="inline-form" onSubmit={event => {
    event.preventDefault();
    onChange(String(new FormData(event.currentTarget).get("q")).trim());
  }}>
    <input type="search" aria-label={label} placeholder={label} name="q" maxLength={100} defaultValue={value} />
    <button className="secondary">Search</button>
    {value && <button type="button" className="text-link" onClick={event => {
      const input = event.currentTarget.form?.querySelector("input");
      if (input) input.value = "";
      onChange("");
    }}>Clear</button>}
  </form>;
}
