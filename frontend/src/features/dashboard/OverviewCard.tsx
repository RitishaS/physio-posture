interface OverviewCardProps {
  label: string
  value: number
  icon: string
}

export default function OverviewCard({ label, value, icon }: OverviewCardProps) {
  return (
    <div className="metric dashboard-surface">
      <dt>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d={icon} />
        </svg>
        {label}
      </dt>
      <dd>{value}</dd>
    </div>
  )
}
