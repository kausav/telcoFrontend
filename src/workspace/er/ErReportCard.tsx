import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ErCheckItem, ErDataReport } from '../../api/types';
import { rateText } from '../../lib/erData';

const TONE = { pass: 'text-[#1F7A3E]', fail: 'text-[#B4122B]', none: 'text-[#0B0B0C]/45' } as const;

/**
 * The data-quality scorecard: one tile per kind of check (foreign keys, keys, children per parent, rules, date order) with the share of
 * what was checked that passed, and the individual checks underneath, failures first, each with a few offending rows. It is measured from
 * the rows, so it can disagree with what the generator intended; that is the point.
 */
export function ErReportCard({ report }: { report: ErDataReport }) {
  const [showAll, setShowAll] = useState(false);
  const failed = report.checks.filter(c => c.status === 'fail');
  const others = report.checks.filter(c => c.status !== 'fail');
  const shown = showAll ? [...failed, ...others] : failed;
  return (
    <section aria-label="Data quality" className="bg-white border border-[#D3D2CE] rounded-xs">
      <div className="px-2.5 py-2 border-b border-[#D3D2CE] flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-medium">Data quality</h3>
        <span className="wb-cap text-[#0B0B0C]/55">measured from the rows · {report.checks.filter(c => c.status === 'pass').length} of {report.checks.filter(c => c.status === 'pass' || c.status === 'fail').length} checks passed</span>
      </div>
      <ul className="grid gap-px bg-[#ECEBE7] sm:grid-cols-3 xl:grid-cols-5">
        {report.categories.map(c => (
          <li key={c.category} className="bg-white px-2.5 py-2" title={c.evaluated ? `${c.evaluated.toLocaleString()} checked, ${c.violations.toLocaleString()} failed` : 'Nothing in the model to check here'}>
            <p className="wb-cap text-[#0B0B0C]/60">{c.label}</p>
            <p className={`text-[17px] font-medium tabular-nums ${TONE[c.status]}`}>{rateText(c)}</p>
            <p className="text-[11px] text-[#0B0B0C]/55 tabular-nums">{c.evaluated ? `${c.violations.toLocaleString()} of ${c.evaluated.toLocaleString()} failed` : 'no checks apply'}</p>
          </li>
        ))}
      </ul>
      {shown.length > 0 && (
        <ul aria-label="Checks" className="divide-y divide-[#ECEBE7] border-t border-[#D3D2CE]">
          {shown.map(item => <CheckRow key={item.id} item={item} />)}
        </ul>
      )}
      {failed.length === 0 && !showAll && <p className="px-2.5 py-2 text-[12px] text-[#0B0B0C]/65 border-t border-[#D3D2CE]">Every check that applies passed.</p>}
      <div className="px-2.5 py-1.5 border-t border-[#D3D2CE]">
        <button type="button" onClick={() => setShowAll(v => !v)} aria-expanded={showAll} className="wb-link focus-techm">{showAll ? 'Show only failures' : `Show all ${report.checks.length} checks`}</button>
      </div>
    </section>
  );
}

function CheckRow({ item }: { item: ErCheckItem }) {
  const Icon = item.status === 'pass' ? CheckCircle2 : item.status === 'fail' ? AlertTriangle : Info;
  const tone = item.status === 'pass' ? 'text-[#1F7A3E]' : item.status === 'fail' ? 'text-[#B4122B]' : 'text-[#0B0B0C]/45';
  return (
    <li className="flex items-start gap-2 px-2.5 py-1.5 text-[12px]">
      <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${tone}`} aria-label={item.status} />
      <span className="min-w-0 flex-1">
        <span className="font-medium break-words">{item.name}</span>
        {item.status !== 'info' && item.status !== 'skipped' && item.evaluated > 0 && (
          <span className="text-[#0B0B0C]/60 tabular-nums"> · {item.violations.toLocaleString()} of {item.evaluated.toLocaleString()} failed</span>
        )}
        {item.detail && <span className="block text-[#0B0B0C]/60">{item.detail}</span>}
        {item.samples.length > 0 && (
          <ul className="mt-0.5 list-disc pl-4 text-[#0B0B0C]/70">
            {item.samples.map((sample, i) => <li key={i} className="break-words">{sample}</li>)}
          </ul>
        )}
      </span>
    </li>
  );
}
