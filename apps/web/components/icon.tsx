const paths = {
  Plus: "M12 5v14M5 12h14",
  Close: "M6 6l12 12M6 18 18 6",
  Search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
  Pin: "m14 3 7 7-2 1-5 4-1 5-9-9 5-1 4-5zM8.5 15.5 3 21",
  Arrow: "M4 12h16m-7-7 7 7-7 7",
  Write: "M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M18 3l3 3-10 10-4 1 1-4z",
  LIKE: "M3 10h4v11H3zM7 10l4-5V2c3 0 4 2 3 7h5a2 2 0 0 1 2 2.5l-2 8a2 2 0 0 1-2 1.5H7",
  SUPPORT: "M12 21 4 13C-2 6 6 0 12 7c6-7 14-1 8 6z",
  CELEBRATE: "M8 7 3 21l14-5ZM13 9l3-3m2 6 3-1M11 4l1-2m6 1h3m-1.5-1.5v3M20 17l1 1",
  Posts: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 8h10M7 12h10M7 16h5",
  Messages: "M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 10 10 0 0 1-4-.9L3 21l1.7-5A8.7 8.7 0 1 1 20.5 11.5ZM8.4 11.5h.1m3.4 0h.1m3.4 0h.1",
  Events: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4M16 3v4M3 10h18M8 14h2M14 14h2M8 17h2",
  Members: "M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM16 4.3a3.5 3.5 0 0 1 0 6.5M17 14a5 5 0 0 1 5 5v1",
  Location: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  Admin: "M12 2 4 5v6c0 5 3 8.5 8 11 5-2.5 8-6 8-11V5ZM8.5 11.5 11 14l4.5-5",
  Account: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 6 0 0 1 16 0",
  More: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  Notifications: "M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20q2 2 4 0",
  Back: "M20 12H4m7-7-7 7 7 7",
  Down: "m6 9 6 6 6-6",
  Light: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  Dark: "M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z",
  System: "M3 4h18v13H3zM12 17v3m-4 0h8"
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={paths[name]} /></svg>;
}
