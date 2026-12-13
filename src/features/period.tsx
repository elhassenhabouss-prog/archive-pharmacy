import { useMemo, useState } from 'react';
import { addDays, endOfMonth, endOfYear, startOfMonth, startOfYear, todayISO, type Period } from '../lib/dates';
import { useSettings } from '../app/settings';
import { Chip, TextInput } from '../ui/core';

export type PeriodPreset = 'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'all' | 'custom';

export function presetPeriod(p: PeriodPreset, custom: Period, today = todayISO()): Period {
  switch (p) {
    case 'thisMonth':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'lastMonth': {
      const d = addDays(startOfMonth(today), -1);
      return { from: startOfMonth(d), to: endOfMonth(d) };
    }
    case 'thisYear':
      return { from: startOfYear(today), to: endOfYear(today) };
    case 'lastYear': {
      const y = String(Number(today.slice(0, 4)) - 1);
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case 'all':
      return { from: null, to: null };
    case 'custom':
      return custom;
  }
}

export function usePeriod(initial: PeriodPreset = 'thisMonth') {
  const [preset, setPreset] = useState<PeriodPreset>(initial);
  const [custom, setCustom] = useState<Period>({ from: startOfMonth(todayISO()), to: todayISO() });
  const period = useMemo(() => presetPeriod(preset, custom), [preset, custom]);
  return { preset, setPreset, custom, setCustom, period };
}

export function PeriodPicker({ state, presets = ['thisMonth', 'lastMonth', 'thisYear', 'lastYear', 'all', 'custom'] }: { state: ReturnType<typeof usePeriod>; presets?: PeriodPreset[] }) {
  const { t } = useSettings();
  const label: Record<PeriodPreset, string> = {
    thisMonth: t('pThisMonth'),
    lastMonth: t('pLastMonth'),
    thisYear: t('pThisYear'),
    lastYear: t('pLastYear'),
    all: t('pAll'),
    custom: t('pCustom'),
  };
  return (
    <div>
      <div className="scroll-x -mx-4 flex gap-2 px-4 pb-1">
        {presets.map((p) => (
          <Chip key={p} active={state.preset === p} onClick={() => state.setPreset(p)}>
            {label[p]}
          </Chip>
        ))}
      </div>
      {state.preset === 'custom' && (
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="label">{t('from')}</span>
            <TextInput type="date" value={state.custom.from ?? ''} max={state.custom.to ?? undefined} onChange={(e) => state.setCustom({ ...state.custom, from: e.target.value || null })} />
          </label>
          <label className="block">
            <span className="label">{t('to')}</span>
            <TextInput type="date" value={state.custom.to ?? ''} min={state.custom.from ?? undefined} onChange={(e) => state.setCustom({ ...state.custom, to: e.target.value || null })} />
          </label>
        </div>
      )}
    </div>
  );
}
