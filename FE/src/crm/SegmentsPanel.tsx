import { useEffect, useState } from 'react';
import { formatDateTime, vnd } from '../commerce/labels';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { errorText } from '../events/event-utils';
import { crmApi } from './crm-api';
import { RULE_FIELDS, SOURCE_LABEL, ruleText } from './labels';
import type { ContactSource, Segment, SegmentField, SegmentRule, SegmentType } from './types';
import { Badge, CrmModal, Field, ModalButtons, SortHead } from './ui';

/** Bảng nhóm khách (tab "Nhóm khách"), cùng kiểu bảng Guest list. */
export function SegmentRows({
  segments,
  onChanged,
  onOpen,
}: {
  segments: Segment[];
  onChanged: () => void;
  onOpen: (id: string) => void;
}) {
  const [editing, setEditing] = useState<Segment | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(s: Segment) {
    if (!window.confirm(`Xóa nhóm "${s.name}"? Khách trong nhóm vẫn giữ nguyên trong danh bạ.`))
      return;
    try {
      await crmApi.removeSegment(s.id);
      onChanged();
    } catch (e) {
      setError(errorText(e, 'Không xóa được'));
    }
  }

  return (
    <>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {segments.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">Chưa có nhóm nào</p>
          <p className="ev-empty__desc">
            Nhóm dùng để chọn người nhận email và mời xem riêng. VD: "Khách VIP" (chọn tay) hoặc
            "Chi trên 10 triệu trong 90 ngày" (theo điều kiện).
          </p>
        </div>
      ) : (
        <div className="crm-table crm-table--segments" role="table" aria-label="Nhóm khách">
          <div className="crm-table__head" role="row">
            <SortHead label="Tên nhóm" />
            <SortHead label="Loại" />
            <SortHead label="Điều kiện" />
            <SortHead label="Số khách" className="crm-num" />
            <SortHead label="Cập nhật" />
            <span role="columnheader" aria-label="Thao tác" />
          </div>
          {segments.map((s) => (
            <div key={s.id} className="crm-table__row" role="row">
              <span role="cell" className="crm-cell-name">
                <button type="button" className="crm-name" onClick={() => onOpen(s.id)}>
                  {s.name}
                </button>
              </span>
              <span role="cell">
                <Badge tone={s.type === 'dynamic' ? 'info' : 'muted'}>
                  {s.type === 'dynamic' ? 'Theo điều kiện' : 'Chọn tay'}
                </Badge>
              </span>
              <span role="cell" className="crm-ellipsis">
                {s.rules ? s.rules.map((r) => ruleText(r, vnd)).join(' · ') : '—'}
              </span>
              <span role="cell" className="crm-num">
                {s.memberCount}
              </span>
              <span role="cell">{s.lastComputedAt ? formatDateTime(s.lastComputedAt) : '—'}</span>
              <span role="cell" className="ev-more">
                <Menu label={`Tùy chọn nhóm ${s.name}`}>
                  {(close) => (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item"
                        onClick={() => {
                          close();
                          onOpen(s.id);
                        }}
                      >
                        <Icon name="userGroup" size={18} /> Xem khách
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item"
                        onClick={() => {
                          close();
                          setEditing(s);
                        }}
                      >
                        <Icon name="edit" size={18} /> Sửa nhóm
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item menu__item--danger"
                        onClick={() => {
                          close();
                          void remove(s);
                        }}
                      >
                        <Icon name="trash" size={18} /> Xóa
                      </button>
                    </>
                  )}
                </Menu>
              </span>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <SegmentModal
          segment={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

const defaultRule = (field: SegmentField = 'total_spent'): SegmentRule => {
  const f = RULE_FIELDS.find((x) => x.field === field)!;
  return {
    field,
    op: f.ops[0].op,
    value: f.kind === 'source' ? 'purchase' : f.kind === 'tag' ? '' : f.kind === 'days' ? 30 : 0,
  };
};

export function SegmentModal({
  segment,
  onClose,
  onSaved,
}: {
  segment: Segment | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(segment?.name ?? '');
  const [type, setType] = useState<SegmentType>(segment?.type ?? 'dynamic');
  const [rules, setRules] = useState<SegmentRule[]>(segment?.rules ?? [defaultRule()]);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Đếm thử số khách khớp mỗi khi đổi điều kiện (chờ 400ms)
  const rulesValid = rules.every((r) => String(r.value).trim() !== '');
  useEffect(() => {
    if (type !== 'dynamic' || !rulesValid) return;
    let alive = true;
    const t = setTimeout(() => {
      crmApi.previewSegment(rules).then(
        (r) => alive && setCount(r.count),
        () => alive && setCount(null),
      );
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [rules, type, rulesValid]);

  const setRule = (i: number, patch: Partial<SegmentRule>) =>
    setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await crmApi.saveSegment(segment?.id ?? null, {
        name: name.trim(),
        type,
        ...(type === 'dynamic' ? { rules } : {}),
      });
      onSaved();
    } catch (e) {
      setError(errorText(e, 'Không lưu được'));
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title={segment ? 'Sửa nhóm' : 'Tạo nhóm khách'}
      wide
      onClose={onClose}
      onSubmit={() => void save()}
      foot={
        <ModalButtons
          onCancel={onClose}
          busy={busy}
          label={segment ? 'Lưu' : 'Tạo nhóm'}
          disabled={!name.trim()}
        />
      }
    >
      <Field label="Tên nhóm" required htmlFor="seg-name">
        <input
          id="seg-name"
          className="ev-input ev-input--pill"
          value={name}
          maxLength={255}
          placeholder="VD: Khách VIP"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Loại nhóm" hint={segment ? 'Không đổi được loại sau khi tạo.' : undefined}>
        <div className="ev-radios">
          <label className="ev-radio">
            <input
              type="radio"
              name="seg-type"
              checked={type === 'dynamic'}
              disabled={!!segment}
              onChange={() => setType('dynamic')}
            />
            Theo điều kiện <small>tự thêm / bớt khách</small>
          </label>
          <label className="ev-radio">
            <input
              type="radio"
              name="seg-type"
              checked={type === 'static'}
              disabled={!!segment}
              onChange={() => setType('static')}
            />
            Chọn tay <small>tích khách ở tab Khách → "Thêm vào nhóm"</small>
          </label>
        </div>
      </Field>
      {type === 'dynamic' && (
        <Field label="Điều kiện" required hint="Khách phải thỏa TẤT CẢ điều kiện.">
          <div className="crm-rules">
            {rules.map((r, i) => {
              const f = RULE_FIELDS.find((x) => x.field === r.field)!;
              return (
                <div key={i} className="crm-rule">
                  <select
                    className="ev-input"
                    aria-label="Điều kiện"
                    value={r.field}
                    onChange={(e) => setRule(i, defaultRule(e.target.value as SegmentField))}
                  >
                    {RULE_FIELDS.map((x) => (
                      <option key={x.field} value={x.field}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="ev-input"
                    aria-label="So sánh"
                    value={r.op}
                    onChange={(e) => setRule(i, { op: e.target.value as SegmentRule['op'] })}
                  >
                    {f.ops.map((o) => (
                      <option key={o.op} value={o.op}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {f.kind === 'source' ? (
                    <select
                      className="ev-input"
                      aria-label="Nguồn"
                      value={String(r.value)}
                      onChange={(e) => setRule(i, { value: e.target.value })}
                    >
                      {(Object.entries(SOURCE_LABEL) as [ContactSource, string][]).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  ) : f.kind === 'tag' ? (
                    <input
                      className="ev-input"
                      aria-label="Nhãn"
                      placeholder="vip"
                      maxLength={50}
                      value={String(r.value)}
                      onChange={(e) => setRule(i, { value: e.target.value })}
                    />
                  ) : (
                    <span className="crm-rule__num">
                      <input
                        className="ev-input"
                        type="number"
                        min={0}
                        step={f.kind === 'money' ? 100000 : 1}
                        aria-label="Giá trị"
                        value={String(r.value)}
                        onChange={(e) =>
                          setRule(i, { value: e.target.value === '' ? '' : Number(e.target.value) })
                        }
                      />
                      <span>{f.kind === 'money' ? '₫' : f.kind === 'days' ? 'ngày' : 'đơn'}</span>
                    </span>
                  )}
                  <button
                    type="button"
                    className="ev-btn ev-btn--icon"
                    aria-label="Bỏ điều kiện"
                    disabled={rules.length <= 1}
                    onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
              );
            })}
            <div className="crm-rules__foot">
              <button
                type="button"
                className="ev-btn"
                disabled={rules.length >= 10}
                onClick={() => setRules((rs) => [...rs, defaultRule('last_order_days')])}
              >
                <Icon name="plus" size={16} aria-hidden /> Thêm điều kiện
              </button>
              <span className="crm-audience" role="status">
                <Icon name="users" size={16} aria-hidden />
                {!rulesValid
                  ? 'Nhập đủ giá trị để đếm'
                  : count === null
                    ? 'Đang đếm…'
                    : `${count} khách khớp`}
              </span>
            </div>
          </div>
        </Field>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}
