"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icon";

const key = "chatwiz.theme";

export function ThemePicker() {
  const [theme, setTheme] = useState<"light" | "dark" | "system">("light");
  function apply(value: string | null) {
    const choice = value === "dark" || value === "system" ? value : "light";
    document.documentElement.dataset.theme = choice;
    setTheme(choice);
  }
  useEffect(() => {
    try { apply(localStorage.getItem(key)); } catch { apply(null); }
    function update(event: StorageEvent) {
      if (event.key === key) apply(event.newValue);
    }
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, []);
  return <div className="theme-control">
    <Icon name={theme === "dark" ? "Dark" : theme === "system" ? "System" : "Light"} />
    <select aria-label="Color theme" className="theme-picker" value={theme} onChange={event => {
      const value = event.target.value;
      apply(value);
      try { localStorage.setItem(key, value); } catch { /* The current tab can still switch themes. */ }
    }}>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
      <option value="system">System</option>
    </select>
    <Icon name="Down" size={14} />
  </div>;
}
