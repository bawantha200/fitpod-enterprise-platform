import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Boxes, ClipboardList, Coffee, Folder, Search, Shield, X } from 'lucide-react';
import { action, field } from './ManagementFields';
import {
  isAssignable, permissionLabel, permissionType, selectedPermissionGroups,
  updatePermissionSelection, visiblePermissions,
} from '../viewmodels/permissionSelection.js';

const types = {
  Read: 'text-adm-muted', Write: 'text-adm-lime', Management: 'text-white', Sensitive: 'text-adm-red',
};
const icons = { cafe: Coffee, inventory: Boxes, operations: ClipboardList, admin: Shield };
const statusLabels = {
  reserved: 'Reserved', policy_pending: 'Policy approval required', protected: 'Protected Admin', retired: 'Retired',
};
const tabs = ['Modules', 'Permissions', 'Selected'];
const scroll = 'portal-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain';
const panel = 'min-h-0 min-w-0 flex-col';

function BulkSelection({ items, value, onChange }) {
  const input = useRef(null);
  const count = items.filter(item => value.includes(item.code)).length;
  const mixed = count > 0 && count < items.length;
  useLayoutEffect(() => { input.current.indeterminate = mixed; }, [mixed]);
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
    <label className="flex min-h-8 items-center gap-2">
      <input ref={input} type="checkbox" className="size-4 accent-adm-lime"
        checked={items.length > 0 && count === items.length} disabled={!items.length}
        onChange={event => onChange(updatePermissionSelection(value, items, event.target.checked))} />
      Select all shown
    </label>
    <button type="button" disabled={!count} className="rounded py-1 text-adm-muted underline focus-visible:outline-2 focus-visible:outline-adm-lime disabled:opacity-45"
      onClick={() => onChange(updatePermissionSelection(value, items, false))}>Deselect all shown</button>
  </div>;
}

export function SelectedPermissions({ groups, onNavigate, onRemove }) {
  return groups.size === 0 ? <p className="p-3 text-sm text-adm-muted">No permissions selected.</p> :
    <div className="space-y-3 p-3">
      {[...groups].map(([module, items]) => <section key={module}>
        <h4 className="mb-1 text-xs font-semibold text-adm-muted">
          {module && onNavigate ? <button type="button" className="rounded text-left underline decoration-adm-line underline-offset-2 hover:text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime"
            onClick={() => onNavigate(module)}>{permissionLabel(module)} ({items.length})</button> :
            <span>{module ? permissionLabel(module) : 'Outside catalogue'} ({items.length})</span>}
        </h4>
        <ul className="divide-y divide-adm-line/70">
          {items.map(item => <li key={item.code} className="flex min-h-8 items-center justify-between gap-2 py-1 text-xs">
            <span className="min-w-0 wrap-anywhere">{item.name}</span>
            {onRemove && isAssignable(item) && <button type="button" aria-label={'Remove ' + item.name}
              className="grid size-7 shrink-0 place-items-center rounded text-adm-muted hover:bg-adm-chip hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime"
              onClick={() => onRemove(item)}><X aria-hidden="true" size={14} /></button>}
          </li>)}
        </ul>
      </section>)}
    </div>;
}

function ModuleLink({ items, active, label, onClick, icon: Icon, selected }) {
  const count = items.filter(item => selected.has(item.code)).length;
  return (
    <button type="button" aria-current={active ? 'true' : undefined} onClick={onClick}
      className={'flex min-h-8 w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs focus-visible:outline-2 focus-visible:outline-adm-lime ' +
        (active ? 'bg-adm-lime/10 text-adm-lime' : 'text-adm-muted hover:bg-adm-chip hover:text-white')}>
      {Icon && <Icon size={14} aria-hidden="true" className="shrink-0" />}
      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
      <span className="shrink-0 tabular-nums" aria-label={count + ' selected of ' + items.length}>
        {count}/{items.length}
      </span>
    </button>
  )
}

export default function PermissionPicker({ catalogue, value, onChange, readOnly = false }) {
  const id = useId();
  const modules = Map.groupBy(catalogue, item => item.module);
  const [module, setModule] = useState(() => modules.keys().next().value);
  const [resource, setResource] = useState('');
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const tabRefs = useRef([]);
  const searchRef = useRef(null);
  const clearRef = useRef(null);
  const confirmRef = useRef(null);
  const focusTarget = useRef(null);
  const current = modules.has(module) ? module : modules.keys().next().value;
  const items = modules.get(current) ?? [];
  const visible = visiblePermissions(items.filter(item => !resource || resource === item.resource), search, type);
  const groups = selectedPermissionGroups(catalogue, value);
  const selected = new Set(value);
  const editable = visible.filter(isAssignable);

  useLayoutEffect(() => {
    if (confirmClear) confirmRef.current?.focus();
    else if (focusTarget.current === 'clear') {
      if (clearRef.current?.disabled) searchRef.current?.focus();
      else clearRef.current?.focus();
      focusTarget.current = null;
    }
    if (focusTarget.current === 'permissions') {
      searchRef.current?.focus();
      focusTarget.current = null;
    }
  });

  function navigate(nextModule, nextResource = '', focus = false) {
    setModule(nextModule);
    setResource(nextResource);
    setTab(1);
    if (focus) focusTarget.current = 'permissions';
    else if (tabRefs.current[0]?.getClientRects().length) tabRefs.current[1]?.focus();
  }

  function tabKey(event) {
    const next = { ArrowRight: (tab + 1) % 3, ArrowLeft: (tab + 2) % 3, Home: 0, End: 2 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return <section aria-label="Permission workspace"
    className={'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-adm-line bg-adm-side ' + (readOnly ? 'h-72' : 'flex-1')}>
    <div className={'grid shrink-0 grid-cols-3 gap-0.5 border-b border-adm-line p-1 ' + (!readOnly ? 'lg:hidden' : '')}
      role="tablist" aria-label="Permission panels">
      {tabs.map((label, index) => <button key={label} id={id + '-tab-' + index} role="tab" type="button"
        ref={node => { tabRefs.current[index] = node; }} aria-selected={tab === index}
        aria-controls={id + '-panel-' + index} tabIndex={tab === index ? 0 : -1} onKeyDown={tabKey} onClick={() => setTab(index)}
        className={'min-h-9 rounded px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-adm-lime ' +
          (tab === index ? 'bg-adm-lime/10 text-adm-lime' : 'text-adm-muted')}>{label}{index === 2 ? ' (' + value.length + ')' : ''}</button>)}
    </div>
    <div className={'min-h-0 min-w-0 flex-1 ' + (!readOnly ? 'lg:grid lg:grid-cols-[minmax(0,23fr)_minmax(0,50fr)_minmax(0,27fr)]' : '')}>
      {tabs.map((label, index) => (
        <section key={label} role="tabpanel" id={id + '-panel-' + index} aria-labelledby={id + '-tab-' + index}
          className={panel + (tab === index ? ' flex h-full' : ' hidden') +
            (!readOnly ? ' lg:flex lg:h-auto' + (index ? ' lg:border-l lg:border-adm-line' : '') : '')}>
          {index === 0 && <>
            <h3 className="shrink-0 border-b border-adm-line px-3 py-2 text-xs font-semibold">Modules <span className="font-normal text-adm-muted">· selected / available</span></h3>
            <nav aria-label="Permission modules" className={scroll + ' space-y-2 p-2'}>
              {[...modules].map(([key, entries]) => <div key={key}>
                <ModuleLink items={entries} selected={selected} active={key === current && !resource}
                  label={permissionLabel(key)} icon={icons[key] ?? Folder} onClick={() => navigate(key)} />
                <div className="ml-4 border-l border-adm-line pl-1">
                  {[...Map.groupBy(entries, item => item.resource)].map(([sub, list]) =>
                    <ModuleLink key={sub} items={list} selected={selected} active={key === current && sub === resource}
                      label={permissionLabel(sub)} onClick={() => navigate(key, sub)} />)}
                </div>
              </div>)}
            </nav>
          </>}
          {index === 1 && <>
            <div className="shrink-0 space-y-1.5 border-b border-adm-line p-2.5">
              <h3 className="text-xs font-semibold">{current ? permissionLabel(current) : 'Permissions'}{resource && ' / ' + permissionLabel(resource)}</h3>
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2">
                <div className="relative"><Search aria-hidden="true" size={14} className="pointer-events-none absolute top-2.5 left-2.5 text-adm-muted" />
                  <input ref={searchRef} type="search" aria-label="Search permissions" placeholder="Search permissions" value={search}
                    onChange={event => setSearch(event.target.value)} className={field + ' py-1.5 pl-8'} /></div>
                <select aria-label="Access type" className={field + ' py-1.5'} value={type} onChange={event => setType(event.target.value)}>
                  <option value="">All types</option>
                  {Object.keys(types).map(name => <option key={name}>{name}</option>)}
                </select>
              </div>
              {!readOnly && <BulkSelection items={editable} value={value} onChange={onChange} />}
            </div>
            <div key={current + '/' + resource} role="region" tabIndex={0} aria-label="Permission results" className={scroll + ' divide-y divide-adm-line/70'}>
              {!visible.length && <p className="p-3 text-sm text-adm-muted">{items.length ? 'No permissions match your filters.' : 'No permissions available.'}</p>}
              {visible.map(item => {
                const category = permissionType(item);
                const editableRow = !readOnly && isAssignable(item);
                return <label key={item.code} className={'grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 px-3 py-2 text-xs focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-adm-lime ' +
                  (selected.has(item.code) ? 'bg-adm-lime/8 ' : '') + (editableRow ? 'cursor-pointer hover:bg-adm-chip' : '')}>
                  <input type="checkbox" className="mt-0.5 size-4 accent-adm-lime" checked={selected.has(item.code)} disabled={!editableRow}
                    onChange={event => onChange(updatePermissionSelection(value, [item], event.target.checked))} />
                  <span className="min-w-0 wrap-anywhere"><span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold">{item.name}</span><span className={types[category]}>{category}</span>
                    {statusLabels[item.classification] && <span className="text-adm-muted">{statusLabels[item.classification]}</span>}
                  </span>
                    {item.description && <span className="block leading-snug text-adm-muted">{item.description}</span>}
                  </span>
                </label>;
              })}
            </div>
          </>}
          {index === 2 && <>
            <div className="shrink-0 border-b border-adm-line p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h3 className="text-xs font-semibold">{value.length} selected · {[...groups.keys()].filter(Boolean).length} modules</h3>
                {!readOnly && !confirmClear && <button ref={clearRef} type="button" disabled={!catalogue.some(item => selected.has(item.code) && isAssignable(item))}
                  className={action + ' px-2 py-1 text-xs'} onClick={() => setConfirmClear(true)}>Clear all</button>}
              </div>
              {confirmClear && <div className="mt-2 flex flex-wrap items-center gap-2">
                <p role="status" className="w-full text-xs">Clear all editable selections?</p>
                <button ref={confirmRef} type="button" className={action + ' py-1 text-xs'} onClick={() => {
                  focusTarget.current = 'clear'; setConfirmClear(false);
                }}>Keep selections</button>
                <button type="button" className={action + ' py-1 text-xs text-adm-red'} onClick={() => {
                  onChange(updatePermissionSelection(value, catalogue, false));
                  focusTarget.current = 'permissions'; setTab(1); setConfirmClear(false);
                }}>Confirm clear</button>
              </div>}
            </div>
            <div className={scroll} role="region" aria-label="Selected permissions" tabIndex={0}>
              <SelectedPermissions groups={groups} onNavigate={key => navigate(key, '', true)}
                onRemove={readOnly ? undefined : item => onChange(updatePermissionSelection(value, [item], false))} />
            </div>
          </>}
        </section>
      ))}
    </div>
  </section>;
}
