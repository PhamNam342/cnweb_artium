import type { Page } from '../types';
import type { Comment, CommentTargetType } from './types';

/**
 * Dữ liệu giả cho bình luận, bật bằng VITE_SOCIAL_MOCK=true (không cần social service).
 * Mô phỏng quy tắc của backend: trả lời 1 cấp, xóa mềm, canEdit / canDelete theo người xem.
 * Người xem giả là ME (tác giả các bình luận có `mine: true`).
 */
const ME = 'Bạn';
const delay = () => new Promise((r) => setTimeout(r, 120));

interface Row extends Comment {
  targetKey: string;
  mine: boolean;
}

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
let seq = 100;

function seedRows(): Row[] {
  const base = (
    id: string,
    name: string,
    content: string,
    min: number,
    extra: Partial<Row> = {},
  ): Row => ({
    id,
    targetKey: '*',
    mine: false,
    author: { fullName: name, avatarUrl: null },
    content,
    parentId: null,
    replyCount: 0,
    likeCount: 0,
    likedByMe: false,
    createdAt: ago(min),
    editedAt: null,
    deleted: false,
    canEdit: false,
    canDelete: false,
    ...extra,
  });
  return [
    base('m1', 'Trần Minh', 'Màu sơn mài thu rất ấm, nhìn mãi không chán.', 600, {
      likeCount: 3,
      replyCount: 2,
    }),
    base('m2', ME, 'Bố cục góc phố rất có hồn.\nBạn vẽ mất bao lâu vậy?', 300, {
      mine: true,
      editedAt: ago(200),
    }),
    base('m3', 'Gallery Hà Nội', '<b>Tác phẩm đẹp</b>, bên mình muốn trao đổi thêm.', 90),
    base('m4', 'Lê Thu', 'Mong sớm có bản in nhỏ.', 5),
    base('r1', 'Nguyễn Thị Lan', 'Cảm ơn bạn, mình làm khoảng 3 tuần.', 500, { parentId: 'm1' }),
    base('r2', ME, 'Công phu quá!', 400, { parentId: 'm1', mine: true }),
  ];
}

const store = new Map<string, Row[]>();
function rowsFor(type: CommentTargetType, id: string): Row[] {
  const key = `${type}:${id}`;
  let rows = store.get(key);
  if (!rows) {
    rows = seedRows().map((r) => ({ ...r, targetKey: key, id: `${key}:${r.id}` }));
    rows.forEach((r) => {
      if (r.parentId) r.parentId = `${key}:${r.parentId}`;
    });
    store.set(key, rows);
  }
  return rows;
}

function view(r: Row, isOwner: boolean): Comment {
  const { targetKey: _t, mine, ...c } = r;
  void _t;
  return {
    ...c,
    content: r.deleted ? null : r.content,
    canEdit: mine && !r.deleted,
    canDelete: (mine || isOwner) && !r.deleted,
  };
}

function paginate<T>(items: T[], page = 1, pageSize = 20): Page<T> {
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
  };
}

const findRow = (id: string): Row | undefined => {
  for (const rows of store.values()) {
    const r = rows.find((x) => x.id === id);
    if (r) return r;
  }
  return undefined;
};

export const commentsMock = {
  async list(q: {
    targetType: CommentTargetType;
    targetId: string;
    page?: number;
    pageSize?: number;
  }) {
    await delay();
    const roots = rowsFor(q.targetType, q.targetId).filter(
      (r) => !r.parentId && (!r.deleted || r.replyCount > 0),
    );
    return paginate(
      roots.map((r) => view(r, false)),
      q.page,
      q.pageSize,
    );
  },

  async replies(id: string, q: { page?: number; pageSize?: number } = {}) {
    await delay();
    const root = findRow(id);
    const all = root ? (store.get(root.targetKey) ?? []) : [];
    const rs = all.filter((r) => r.parentId === id && !r.deleted);
    return paginate(
      rs.map((r) => view(r, false)),
      q.page,
      q.pageSize,
    );
  },

  async create(body: {
    targetType: CommentTargetType;
    targetId: string;
    content: string;
    parentId?: string;
  }) {
    await delay();
    const rows = rowsFor(body.targetType, body.targetId);
    let parentId: string | null = null;
    if (body.parentId) {
      const p = rows.find((r) => r.id === body.parentId);
      parentId = p?.parentId ?? p?.id ?? null;
    }
    const row: Row = {
      id: `${rows[0]?.targetKey ?? 'mock'}:n${++seq}`,
      targetKey: rows[0]?.targetKey ?? '',
      mine: true,
      author: { fullName: ME, avatarUrl: null },
      content: body.content.trim(),
      parentId,
      replyCount: 0,
      likeCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
      editedAt: null,
      deleted: false,
      canEdit: true,
      canDelete: true,
    };
    rows.push(row);
    const root = parentId ? rows.find((r) => r.id === parentId) : undefined;
    if (root) root.replyCount += 1;
    return view(row, false);
  },

  async update(id: string, body: { content: string }) {
    await delay();
    const r = findRow(id);
    if (!r || r.deleted) throw new Error('Không tìm thấy bình luận');
    r.content = body.content.trim();
    r.editedAt = new Date().toISOString();
    return view(r, false);
  },

  async remove(id: string) {
    await delay();
    const r = findRow(id);
    if (!r || r.deleted) return;
    r.deleted = true;
    if (r.parentId) {
      const root = findRow(r.parentId);
      if (root) root.replyCount = Math.max(0, root.replyCount - 1);
    }
  },
};
