/** The app's mark: a ticked circle, drawn like the tick of a task row. */
export function BrandMark() {
  return (
    <div className="brand" aria-hidden>
      <svg viewBox="0 0 48 48" width="48" height="48" fill="none">
        <circle cx="24" cy="24" r="21" fill="currentColor" />
        <path
          d="m14.5 24.5 6.5 6.5 12.5-13"
          stroke="var(--bg)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>Chores</span>
    </div>
  );
}
