import { useState } from 'react';
import { formatDate, vnd } from '../commerce/labels';
import { errorText } from '../events/event-utils';
import { crmApi } from './crm-api';
import { toImportRows } from './csv';
import { CONTACT_STATUS_LABEL, SOURCE_LABEL, splitTags } from './labels';
import type { Contact, ContactInput } from './types';
import { CrmModal, Field, ModalButtons } from './ui';

/** Thêm / sửa khách. Khách có sẵn hiện thêm chỉ số mua + nhóm, cho hủy đăng ký nhận email và xóa. */
export function ContactModal({
  contact,
  onClose,
  onSaved,
}: {
  contact: Contact | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [email, setEmail] = useState(contact?.email ?? '');
  const [fullName, setFullName] = useState(contact?.fullName ?? '');
  const [phone, setPhone] = useState(contact?.phone ?? '');
  const [tags, setTags] = useState(contact?.tags.join(', ') ?? '');
  const [notes, setNotes] = useState(contact?.notes ?? '');
  const [unsubscribe, setUnsubscribe] = useState(contact?.status === 'unsubscribed');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const body: ContactInput = {
      fullName: fullName.trim() || null,
      phone: phone.trim() || null,
      tags: splitTags(tags),
      notes: notes.trim() || null,
    };
    try {
      if (contact) {
        if (unsubscribe && contact.status === 'active') body.status = 'unsubscribed';
        await crmApi.updateContact(contact.id, body);
      } else {
        await crmApi.createContact({ ...body, email: email.trim() });
      }
      onSaved();
    } catch (e) {
      setError(errorText(e, 'Không lưu được'));
      setBusy(false);
    }
  }

  async function remove() {
    if (!contact || !window.confirm(`Xóa ${contact.fullName ?? contact.email} khỏi danh bạ?`))
      return;
    setBusy(true);
    try {
      await crmApi.removeContact(contact.id);
      onSaved();
    } catch (e) {
      setError(errorText(e, 'Không xóa được'));
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title={contact ? 'Thông tin khách' : 'Thêm khách'}
      onClose={onClose}
      onSubmit={() => void save()}
      foot={
        <ModalButtons
          onCancel={onClose}
          busy={busy}
          label={contact ? 'Lưu' : 'Thêm khách'}
          disabled={!contact && !email.trim()}
        />
      }
    >
      {contact && (
        <div className="crm-facts">
          <div>
            <span>Nguồn</span>
            <strong>{SOURCE_LABEL[contact.source]}</strong>
          </div>
          <div>
            <span>Đơn đã mua</span>
            <strong>{contact.totalOrders}</strong>
          </div>
          <div>
            <span>Tổng chi</span>
            <strong>{contact.totalSpent ? vnd(contact.totalSpent) : '—'}</strong>
          </div>
          <div>
            <span>Mua gần nhất</span>
            <strong>{contact.lastOrderAt ? formatDate(contact.lastOrderAt) : '—'}</strong>
          </div>
        </div>
      )}
      <Field label="Email" required={!contact} htmlFor="ct-email">
        <input
          id="ct-email"
          type="email"
          className="ev-input ev-input--pill"
          value={email}
          maxLength={320}
          disabled={!!contact}
          placeholder="khach@example.com"
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <div className="ev-grid">
        <Field label="Họ tên" htmlFor="ct-name">
          <input
            id="ct-name"
            className="ev-input ev-input--pill"
            value={fullName}
            maxLength={255}
            onChange={(e) => setFullName(e.target.value)}
          />
        </Field>
        <Field label="Số điện thoại" htmlFor="ct-phone">
          <input
            id="ct-phone"
            type="tel"
            className="ev-input ev-input--pill"
            value={phone}
            maxLength={20}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Nhãn" htmlFor="ct-tags" hint="Cách nhau bằng dấu phẩy, VD: vip, sơn mài">
        <input
          id="ct-tags"
          className="ev-input ev-input--pill"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
        />
      </Field>
      <Field label="Ghi chú" htmlFor="ct-notes">
        <textarea
          id="ct-notes"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={5000}
          value={notes}
          placeholder="Sở thích, khổ tranh hay mua, dịp mua…"
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      {contact && (
        <>
          {contact.segments && contact.segments.length > 0 && (
            <Field label="Thuộc nhóm">
              <span className="crm-tags">
                {contact.segments.map((s) => (
                  <span key={s.id} className="crm-tag">
                    {s.name}
                  </span>
                ))}
              </span>
            </Field>
          )}
          <Field label="Email marketing">
            {contact.status === 'active' ? (
              <label className="ev-check">
                <input
                  type="checkbox"
                  checked={unsubscribe}
                  onChange={(e) => setUnsubscribe(e.target.checked)}
                />
                Ngừng gửi email marketing cho khách này
              </label>
            ) : (
              <span className="ev-field__hint">
                {CONTACT_STATUS_LABEL[contact.status]} — chỉ khách tự đăng ký lại mới nhận email.
              </span>
            )}
          </Field>
          <button
            type="button"
            className="crm-link-btn crm-danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            Xóa khỏi danh bạ
          </button>
        </>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}

/** Nhập danh bạ từ file CSV (hoặc dán nội dung). Gửi theo lô 1000 dòng. */
export function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const parsed = text.trim() ? toImportRows(text) : null;

  async function submit() {
    if (!parsed?.rows.length) return;
    setBusy(true);
    setError(null);
    const total = { created: 0, updated: 0 };
    try {
      for (let i = 0; i < parsed.rows.length; i += 1000) {
        const r = await crmApi.importContacts(parsed.rows.slice(i, i + 1000));
        total.created += r.created;
        total.updated += r.updated;
      }
      setResult(total);
      onDone();
    } catch (e) {
      setError(errorText(e, 'Không nhập được'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title="Nhập danh bạ"
      desc="File CSV có cột email (bắt buộc), họ tên, số điện thoại, nhãn. Khách đã có thì được gộp nhãn, không đè thông tin cũ."
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={
        result ? (
          <button type="button" className="btn btn--primary ev-modal__btn" onClick={onClose}>
            Xong
          </button>
        ) : (
          <ModalButtons
            onCancel={onClose}
            busy={busy}
            busyLabel="Đang nhập…"
            label={parsed?.rows.length ? `Nhập ${parsed.rows.length} khách` : 'Nhập'}
            disabled={!parsed?.rows.length}
          />
        )
      }
    >
      {result ? (
        <p className="alert alert--success" role="status">
          Đã thêm {result.created} khách mới, cập nhật {result.updated} khách có sẵn.
        </p>
      ) : (
        <>
          <Field label="Chọn file" htmlFor="imp-file">
            <label className="crm-file">
              <input
                id="imp-file"
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setFileName(f.name);
                  void f.text().then(setText);
                }}
              />
              <span className="ev-btn">Chọn file CSV</span>
              <span className="ev-muted">{fileName ?? 'Chưa chọn file'}</span>
            </label>
          </Field>
          <Field label="Hoặc dán nội dung" htmlFor="imp-text">
            <textarea
              id="imp-text"
              className="ev-input ev-input--area crm-mono"
              rows={6}
              value={text}
              placeholder={
                'email,họ tên,sđt,nhãn\nkhach@example.com,Nguyễn An,0912345678,vip|sơn mài'
              }
              onChange={(e) => {
                setText(e.target.value);
                setFileName(null);
              }}
            />
          </Field>
          {parsed && (
            <p className="ev-field__hint" role="status">
              Đọc được {parsed.rows.length} khách hợp lệ
              {parsed.skipped > 0 && `, bỏ qua ${parsed.skipped} dòng thiếu email hoặc trùng`}.
            </p>
          )}
        </>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}
