import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Building2, Plus, Search } from 'lucide-react';
import { MainActions, Page, TopBar } from '../app/shell';
import { useLedger } from '../app/ledger';
import { useSettings } from '../app/settings';
import { Button, Chip, EmptyState, IconButton, Money, Segmented, TextInput, useFormat } from '../ui/core';
import { CompanyCard } from '../features/rows';
import { companyMatches } from '../features/search';

type Sort = 'name' | 'due' | 'activity';

export default function Companies() {
  const l = useLedger();
  const { t } = useSettings();
  const f = useFormat();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('due');
  const [archived, setArchived] = useState(false);

  const list = useMemo(() => {
    if (!l) return [];
    const arr = [...l.summaries.values()].filter((s) => (archived ? s.company.archived === 1 : s.company.archived === 0) && companyMatches(s.company, q));
    arr.sort((a, b) => (sort === 'name' ? a.company.name.localeCompare(b.company.name) : sort === 'due' ? b.due - a.due || a.company.name.localeCompare(b.company.name) : a.lastActivity < b.lastActivity ? 1 : -1));
    return arr;
  }, [l, q, sort, archived]);

  if (!l) return null;
  const archivedCount = l.companies.filter((c) => c.archived).length;
  const totalDue = list.reduce((s, x) => s + x.due, 0);

  return (
    <>
      <TopBar title={t('companies')} large actions={<><IconButton icon={Plus} label={t('newCompany')} onClick={() => nav('/companies/new')} /><MainActions /></>} />
      <Page>
        {l.companies.length === 0 ? (
          <div className="card mt-2">
            <EmptyState icon={Building2} title={t('noCompanies')} text={t('noCompaniesText')} action={<Button icon={Plus} onClick={() => nav('/companies/new')}>{t('newCompany')}</Button>} />
          </div>
        ) : (
          <>
            <div className="relative">
              <Search size={19} className="pointer-events-none absolute inset-y-0 start-3.5 my-auto text-ink-3" aria-hidden />
              <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchCompanies')} className="h-[50px] rounded-2xl ps-11" type="search" aria-label={t('search')} />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Segmented<Sort>
                className="flex-1"
                size="sm"
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'due', label: t('sortDue') },
                  { value: 'name', label: t('sortName') },
                  { value: 'activity', label: t('sortActivity') },
                ]}
              />
            </div>
            {archivedCount > 0 && (
              <div className="mt-3">
                <Chip active={archived} onClick={() => setArchived((a) => !a)} count={archivedCount}>{t('showArchived')}</Chip>
              </div>
            )}
            <div className="mb-2 mt-4 px-1 text-[12.5px] text-ink-3">
              <span className="num font-semibold text-ink-2">{t('results', { n: f.num(list.length) })}</span> · {t('remaining')} <Money v={totalDue} unit={false} className="font-semibold text-ink-2" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {list.map((s) => <CompanyCard key={s.company.id} s={s} />)}
            </div>
            {list.length === 0 && <EmptyState icon={Search} title={t('noResults')} compact />}
          </>
        )}
      </Page>
    </>
  );
}
