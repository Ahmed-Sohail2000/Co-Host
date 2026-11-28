/**
 * Partner Credits & Security Architecture Screen for Co-Host
 *
 * Feature Overview:
 * Lists all six load-bearing hackathon partners (**F13**, **Gemini (Google
 * DeepMind)**, **Gradium**, **Tavily**, **ClickHouse**, and **Aikido**) with a
 * crisp one-line summary of each partner's concrete role in Co-Host, followed by
 * the Aikido security verification checklist built into the app.
 *
 * Use Cases:
 * - Giving judges an instant, transparent overview of how every sponsor track
 *   is genuinely load-bearing in Co-Host.
 */

import { ShieldCheck } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';

/**
 * Render the Credits screen showing all 6 hackathon partners and Aikido
 * security measures.
 *
 * @returns Credits screen layout.
 */
export function CreditsScreen() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
          Partners &amp; credits
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
          Every partner below plays a direct, load-bearing role in Co-Host&apos;s live-shopping pipeline—from F13 vector overlays to secure viewer moderation.
        </p>
      </div>

      {/* Partner Attribution Table */}
      <section
        aria-label="Partner credits"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {APP_CONFIG.partners.map((partner, idx) => (
            <div
              key={partner.name}
              className="grid grid-cols-1 gap-2 px-5 py-4 md:grid-cols-[240px_220px_1fr] md:items-baseline md:gap-6"
            >
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono-tabular text-xs font-medium text-slate-400 dark:text-slate-500">
                  0{idx + 1}.
                </span>
                <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
                  {partner.name}
                </h2>
              </div>
              <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                {partner.role}
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {partner.summary}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Aikido Security Controls */}
      <section
        aria-label="Security safeguards"
        className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold text-slate-950 dark:text-white">
            Security safeguards (Aikido track)
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {APP_CONFIG.securityMeasures.map((measure) => (
            <div
              key={measure.title}
              className="space-y-1 border-t border-slate-100 pt-3 md:border-t-0 md:pt-0 dark:border-slate-800"
            >
              <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                {measure.title}
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {measure.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
