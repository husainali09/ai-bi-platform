interface Props {
  items: { label: string; color: string }[];
}

/** HTML legend (for two or more series, or pie slices). Names in text colour; the swatch carries identity. */
export function ChartLegend({ items }: Props) {
  if (items.length < 2) return null;
  return (
    <ul className="chart-legend">
      {items.map((it) => (
        <li key={it.label}>
          <span className="chart-swatch" style={{ background: it.color }} />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
