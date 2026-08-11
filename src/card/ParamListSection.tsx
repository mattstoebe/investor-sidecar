import type { ReactNode } from 'react';
import { ParamField } from '../fields';
import type { SectionDef } from '../modes';
import type { GlobalParameters, ParamKey } from '../types';

/** Generic mode section; specialized comp controls are supplied by the card shell. */
export default function ParamListSection({
  section,
  globalParams,
  valueAt,
  setParam,
  commit,
  saleComps
}: {
  section: SectionDef;
  globalParams: GlobalParameters;
  valueAt: (key: ParamKey) => number | null;
  setParam: (key: ParamKey, value: number | null) => void;
  commit: () => Promise<void>;
  saleComps?: ReactNode;
}) {
  return (
    <div className="mt-4 pl-4 border-l-2 border-gray-200 dark:border-gray-600 space-y-3">
      {section.params.map((key) => (
        <ParamField
          key={key}
          paramKey={key}
          value={valueAt(key)}
          globals={globalParams}
          onChange={(value) => setParam(key, value)}
          onCommit={commit}
        />
      ))}
      {section.params.includes('arv') && saleComps}
    </div>
  );
}
