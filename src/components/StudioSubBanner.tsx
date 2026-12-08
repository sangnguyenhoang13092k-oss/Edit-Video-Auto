import React from 'react';

export type SubBannerTone = 'slate' | 'orange' | 'amber' | 'red';

interface StudioSubBannerProps {
  kicker: string;
  title: string;
  description: string;
  metaText?: string;
  tone?: SubBannerTone;
  actions?: React.ReactNode;
}

export const StudioSubBanner: React.FC<StudioSubBannerProps> = ({
  kicker,
  title,
  description,
  metaText,
  tone = 'slate',
  actions,
}) => {
  const isDarkHero = tone === 'slate';
  const containerClass = isDarkHero
    ? 'bg-slate-900 border-slate-800 text-white'
    : tone === 'orange'
    ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-orange-950 border-slate-800 text-white'
    : tone === 'amber'
    ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950 border-slate-800 text-white'
    : 'bg-gradient-to-r from-slate-900 via-slate-900 to-red-950 border-slate-800 text-white';

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border px-6 py-5 ${containerClass}`}
    >
      {/* Subtle geometric graphic backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-72 opacity-25"
        style={{
          background:
            'radial-gradient(circle at 80% 35%, rgba(234, 88, 12, 0.55), rgba(245, 158, 11, 0.2) 45%, transparent 72%)',
        }}
      />

      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 max-w-2xl space-y-1">
          <div className="text-xs font-semibold text-amber-400 tracking-wide">
            {kicker}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white text-balance">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {description}
          </p>
          {metaText && (
            <div className="pt-1 text-xs font-mono text-orange-300 tabular-nums">
              {metaText}
            </div>
          )}
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </section>
  );
};
