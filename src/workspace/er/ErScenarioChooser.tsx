import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { getCatalogTree } from '../../api/catalogApi';
import { getApiErrorMessage } from '../../api/client';
import type { CatalogTree, ErScenarioRef } from '../../api/types';
import { FIELD } from './ErFields';

const ALL = '*';

/** What the person picked: one scenario, or a whole journey (all its scenarios). */
export interface ScenarioChoice extends ErScenarioRef {
  /** The scenario's own description, shown under the pickers. */
  description?: string;
}

/**
 * Picks a journey and then one of its scenarios (or all of them) from the same catalog that data generation uses. Nothing is listed by
 * hand: the choices come from /catalog/tree. What to do with the choice is up to the caller, which gets it as `children(choice)`.
 */
export function ErScenarioChooser({ disabled, label, name, onChoice, children }: {
  disabled: boolean;
  label: string;
  /** Tells this chooser from another on the page for screen readers: "Example" gives "Example: scenario". */
  name: string;
  /** Called whenever what is picked changes (null when nothing is picked). */
  onChoice?: (choice: ScenarioChoice | null) => void;
  children: (choice: ScenarioChoice | null) => ReactNode;
}) {
  const id = useId();
  const [tree, setTree] = useState<CatalogTree | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [journeyId, setJourneyId] = useState('');
  const [scenarioId, setScenarioId] = useState(ALL);

  useEffect(() => {
    const controller = new AbortController();
    getCatalogTree()
      .then(next => { if (!controller.signal.aborted) setTree(next); })
      .catch(e => { if (!controller.signal.aborted) setTreeError(getApiErrorMessage(e, 'The scenarios could not be loaded.')); });
    return () => controller.abort();
  }, []);

  // Journeys grouped the way data generation groups them: industry, then use case.
  const groups = useMemo(() => (tree?.industries ?? []).flatMap(industry =>
    industry.subDomains.flatMap(sub => sub.useCases.map(useCase => ({
      key: useCase.id, label: `${industry.name} · ${useCase.name}`, journeys: useCase.journeys,
    })))).filter(g => g.journeys.length > 0), [tree]);
  const journey = useMemo(() => groups.flatMap(g => g.journeys).find(j => j.id === journeyId) ?? null, [groups, journeyId]);
  const scenario = journey && scenarioId !== ALL ? journey.scenarios.find(s => s.scenarioId === scenarioId) ?? null : null;

  const choice: ScenarioChoice | null = !journey
    ? null
    : scenario
      ? { id: scenario.scenarioId, label: scenario.label, kind: 'scenario', description: scenario.description || scenario.businessScenario || undefined }
      : { id: journey.id, label: journey.name, kind: 'journey' };

  const choiceKey = choice ? `${choice.kind}:${choice.id}` : '';
  useEffect(() => { onChoice?.(choice); }, [choiceKey]);                   // eslint-disable-line react-hooks/exhaustive-deps -- only a different pick matters

  return (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-journey`} className="wb-cap text-[#0B0B0C]/60 block">{label}</label>
      <select
        id={`${id}-journey`}
        value={journeyId}
        disabled={disabled || !tree}
        onChange={e => { setJourneyId(e.target.value); setScenarioId(ALL); }}
        className={`${FIELD} cursor-pointer`}
      >
        <option value="">{treeError ? 'Scenarios unavailable' : tree ? 'Choose a journey…' : 'Loading scenarios…'}</option>
        {groups.map(g => (
          <optgroup key={g.key} label={g.label}>
            {g.journeys.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}
          </optgroup>
        ))}
      </select>
      {treeError && <p role="alert" className="text-[12px] text-[#9C1936]">{treeError}</p>}

      {journey && (
        <>
          <select aria-label={`${name}: scenario`} value={scenarioId} disabled={disabled} onChange={e => setScenarioId(e.target.value)} className={`${FIELD} cursor-pointer`}>
            <option value={ALL}>All {journey.scenarios.length} scenarios of this journey</option>
            {journey.scenarios.map(s => <option key={s.scenarioId} value={s.scenarioId}>{s.label}</option>)}
          </select>
          {choice?.description && <p className="text-[11px] text-[#4A4A48]">{choice.description}</p>}
        </>
      )}
      {children(choice)}
    </div>
  );
}
