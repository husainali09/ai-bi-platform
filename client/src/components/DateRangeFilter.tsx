export const YEARS = [2024, 2025, 2026];

/** Year selector used by analytics views ("" = all time). */
export function YearFilter({ value, onChange }: { value: number | ''; onChange: (year: number | '') => void }) {
  return (
    <label>
      Period{' '}
      <select value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>
        <option value="">All time</option>
        {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </label>
  );
}
