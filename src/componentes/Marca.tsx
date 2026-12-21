export function Marca({ feita }: { feita?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={feita ? '#16a34a' : '#b45309'} strokeWidth="2.5" style={{ flex: 'none' }} role="img" aria-label={feita ? 'Concluído' : 'Pendente'}>
      {feita ? <path d="M5 12l4 4 10-10" /> : <circle cx="12" cy="12" r="8" />}
    </svg>
  )
}
