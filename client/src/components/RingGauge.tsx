interface RingGaugeProps {
  title: string;
  percent: number;
  centerLabel?: string;
  subtitle: string;
  detail?: string;
  warnAt?: number;
  critAt?: number;
}

export function RingGauge({
  title,
  percent,
  centerLabel,
  subtitle,
  detail,
  warnAt = 70,
  critAt = 85,
}: RingGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const size = 98;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  let color = '#10b981'; // emerald-500
  let badgeClass = 'text-emerald-400';
  if (clamped >= critAt) {
    color = '#f43f5e'; // rose-500
    badgeClass = 'text-rose-400';
  } else if (clamped >= warnAt) {
    color = '#f59e0b'; // amber-500
    badgeClass = 'text-amber-400';
  }

  return (
    <div className="flex flex-col items-center rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 shadow-sm transition hover:border-slate-700/90">
      <div className="relative flex items-center justify-center">
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#1e293b"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`text-lg font-bold tracking-tight ${badgeClass}`}>
            {centerLabel ?? `${Math.round(clamped)}%`}
          </span>
        </div>
      </div>

      <h3 className="mt-3 text-sm font-semibold text-slate-200">{title}</h3>
      <p className="mt-0.5 text-xs font-medium text-slate-400">{subtitle}</p>
      {detail && <p className="mt-1 text-[11px] text-slate-500">{detail}</p>}
    </div>
  );
}
