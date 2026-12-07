import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { countApplied, selected, type FilterGroup } from './filters';

interface Props {
  groups: FilterGroup[];
  params: URLSearchParams;
  /** Đổi một nhóm: null = bỏ chọn cả nhóm. */
  onChange: (key: string, value: string | null) => void;
  onClearAll: () => void;
}

/**
 * Nút "Bộ lọc" + popover (Figma "filter menu dropdown"): đầu popover có số bộ lọc đang áp dụng và
 * "Xóa tất cả" (tắt khi chưa chọn gì); mỗi nhóm gập / mở được; đóng khi bấm lại nút, bấm ra ngoài hoặc Esc.
 */
export function FilterPopover({ groups, params, onChange, onClearAll }: Props) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const ref = useRef<HTMLDivElement>(null);
  const applied = countApplied(params, groups);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggle(g: FilterGroup, value: string) {
    const cur = selected(params, g);
    if (g.multi) {
      const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
      onChange(g.key, next.length ? next.join(',') : null);
    } else {
      onChange(g.key, cur[0] === value ? null : value);
    }
  }

  return (
    <div className="filter-pop" ref={ref}>
      <button
        type="button"
        className="filter-pop__trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-active={applied > 0 || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="filters" size={20} />
        Bộ lọc
        {applied > 0 && <span className="filter-pop__count">{applied}</span>}
      </button>
      {open && (
        <div className="filter-pop__panel" role="dialog" aria-label="Bộ lọc">
          <div className="filter-pop__head">
            <span>{applied} bộ lọc đang áp dụng</span>
            <button
              type="button"
              className="filter-pop__clear"
              disabled={applied === 0}
              onClick={onClearAll}
            >
              Xóa tất cả
            </button>
          </div>
          {groups.map((g) => {
            const cur = selected(params, g);
            const isOpen = !collapsed[g.key];
            return (
              <section key={g.key} className="filter-pop__group">
                <button
                  type="button"
                  className="filter-pop__group-head"
                  aria-expanded={isOpen}
                  onClick={() => setCollapsed((c) => ({ ...c, [g.key]: isOpen }))}
                >
                  <span>
                    {g.label}
                    {g.hint && <small> ({g.hint})</small>}
                    {cur.length > 0 && g.key !== 'sort' && (
                      <span className="filter-pop__dot" aria-label={`${cur.length} đã chọn`}>
                        {' '}
                        • {cur.length}
                      </span>
                    )}
                  </span>
                  <Icon
                    name="chevronDown"
                    size={16}
                    style={{ transform: isOpen ? 'rotate(180deg)' : undefined }}
                  />
                </button>
                {isOpen && (
                  <div className="filter-pop__chips" role="group" aria-label={g.label}>
                    {g.options.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        className="f-chip"
                        aria-pressed={cur.includes(o.value)}
                        onClick={() => toggle(g, o.value)}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
