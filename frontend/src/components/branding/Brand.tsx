import './Brand.css'

export default function Brand() {
  return (
    <div className="brand">
      <svg aria-hidden="true" width="38" height="38" viewBox="0 0 40 40" fill="currentColor">
        <rect width="40" height="40" rx="12" />
        <circle cx="20" cy="10" r="3.5" fill="var(--color-on-primary)" />
        <path fill="var(--color-on-primary)" d="M6 13Q20 20 34 13Q25 19 23 24L20 34 17 24Q15 19 6 13" />
        <path fill="var(--color-primary-soft)" d="M7 21Q16 21 16 32Q9 29 7 21M33 21Q24 21 24 32Q31 29 33 21" />
      </svg>
      <span>Physio <strong>AI</strong></span>
    </div>
  )
}
