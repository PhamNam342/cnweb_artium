import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/auth-context';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { ApiError } from '../../lib/api';
import { realtime } from '../../lib/realtime';
import { useRealtimeConnected, useRealtimeEvent } from '../../lib/use-realtime';
import { uploadToCloudinary } from '../../artworks/artworks-api';
import {
  conversationsApi,
  type ArtworkSuggestion,
  type Conversation,
  type ConversationMessage,
} from './conversations-api';

// Tin nhắn đến qua WebSocket (/api/realtime). Tải lại định kỳ chỉ là lưới an toàn: chậm khi đang kết nối,
// nhanh như trước khi mất kết nối.
const LIST_POLL_MS = 15_000;
const MESSAGE_POLL_MS = 4_000;
const LIST_POLL_CONNECTED_MS = 120_000;
const MESSAGE_POLL_CONNECTED_MS = 60_000;
const TYPING_SHOW_MS = 4_000;
const TYPING_SEND_GAP_MS = 2_000;
const PAGE_SIZE = 30;

interface UiMessage extends ConversationMessage {
  sendError?: string;
  retryFile?: File;
  retryKind?: 'image' | 'file';
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : fallback;
}

function messageLabel(message: Conversation['lastMessage']): string {
  if (!message) return 'Chưa có tin nhắn';
  if (message.deleted) return 'Tin nhắn đã bị thu hồi';
  if (message.type === 'artwork_share') return 'Đã chia sẻ tác phẩm';
  if (message.type === 'image') return 'Đã gửi một ảnh';
  if (message.type === 'file') return 'Đã gửi một tệp';
  return message.content ?? 'Tin nhắn';
}

function formatBytes(size: number): string {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function suggestionReason(reason: ArtworkSuggestion['reason']): string {
  if (reason === 'purchased') return 'Đã mua';
  if (reason === 'liked') return 'Đã yêu thích';
  return 'Đã chia sẻ';
}

function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function dateKey(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

const EMOJI_ONLY =
  /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;

/** Cách nhau quá 15 phút => hiện mốc thời gian ở giữa (kiểu Messenger). */
const TIME_GAP_MS = 15 * 60 * 1000;
/** Tin cùng người gửi cách nhau dưới 5 phút => gộp thành một cụm bong bóng. */
const GROUP_GAP_MS = 5 * 60 * 1000;

function needsTimeDivider(previous: UiMessage | undefined, message: UiMessage): boolean {
  if (!previous) return true;
  return (
    dateKey(previous.createdAt) !== dateKey(message.createdAt) ||
    new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() > TIME_GAP_MS
  );
}

function sameGroup(a: UiMessage | undefined, b: UiMessage | undefined): boolean {
  return (
    !!a &&
    !!b &&
    a.sender.id === b.sender.id &&
    !needsTimeDivider(a, b) &&
    Math.abs(new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) <= GROUP_GAP_MS
  );
}

/** Nhãn mốc thời gian: "21:23" (hôm nay), "Hôm qua 21:23", "21:23, 12 tháng 12" (năm nay), kèm năm nếu khác năm. */
function timeDividerLabel(value: string): string {
  const date = new Date(value);
  const now = new Date();
  const time = formatTime(value);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dateKey(value) === dateKey(now.toISOString())) return time;
  if (dateKey(value) === dateKey(yesterday.toISOString())) return `Hôm qua ${time}`;
  const day = date.toLocaleDateString('vi-VN', {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
  return `${time}, ${day}`;
}

function MessageBubble({
  message,
  mine,
  first,
  last,
  canEdit,
  onReply,
  onEdit,
  onDelete,
  onRetry,
}: {
  message: UiMessage;
  mine: boolean;
  /** Tin đầu / cuối của một cụm tin liên tiếp cùng người gửi (bo góc + avatar kiểu Messenger). */
  first: boolean;
  last: boolean;
  canEdit: boolean;
  onReply: (message: ConversationMessage) => void;
  onEdit: (message: ConversationMessage) => void;
  onDelete: (message: ConversationMessage) => void;
  onRetry: (message: UiMessage) => void;
}) {
  // Tác phẩm / ảnh / tệp: thẻ nền trắng, không tô màu bong bóng
  const media =
    !message.deleted &&
    ((message.type === 'artwork_share' && !!message.artwork) || !!message.attachment);
  // Chỉ 1–3 emoji => hiện to, không nền (như Messenger)
  const emojiOnly =
    !message.deleted &&
    !media &&
    !message.replyTo &&
    EMOJI_ONLY.test((message.content ?? '').trim());
  return (
    <article
      className={[
        'message-row',
        mine && 'message-row--mine',
        first && 'message-row--first',
        last && 'message-row--last',
      ]
        .filter(Boolean)
        .join(' ')}
      title={formatTime(message.createdAt)}
    >
      {!mine &&
        (last ? (
          <Avatar name={message.sender.displayName} url={message.sender.avatarUrl} size={28} />
        ) : (
          <span className="message-row__avatar-space" aria-hidden="true" />
        ))}
      <div className="message-row__body">
        <div
          className={[
            'message-bubble',
            mine && 'message-bubble--mine',
            media && 'message-bubble--media',
            emojiOnly && 'message-bubble--emoji',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {message.replyTo && (
            <div className="message-bubble__reply">
              <strong>{message.replyTo.senderName}</strong>
              <span>{message.replyTo.content ?? 'Tin nhắn đã bị thu hồi'}</span>
            </div>
          )}
          {message.deleted ? (
            <em className="message-bubble__deleted">Tin nhắn đã bị thu hồi</em>
          ) : message.type === 'artwork_share' && message.artwork ? (
            <Link to={`/artworks/${message.artwork.id}`} className="message-artwork">
              {message.artwork.imageUrl ? (
                <img src={message.artwork.imageUrl} alt="" />
              ) : (
                <span className="message-artwork__placeholder">Tác phẩm</span>
              )}
              <span>
                <strong>{message.artwork.title}</strong>
                <small>
                  {message.artwork.price === null
                    ? 'Liên hệ nghệ sĩ'
                    : `${message.artwork.price.toLocaleString('vi-VN')} ₫`}
                </small>
              </span>
            </Link>
          ) : message.attachment?.kind === 'image' ? (
            <a
              href={message.attachment.url}
              target="_blank"
              rel="noreferrer"
              className="message-attachment message-attachment--image"
            >
              <img src={message.attachment.url} alt={message.attachment.name} loading="lazy" />
            </a>
          ) : message.attachment ? (
            <a
              href={message.attachment.url}
              target="_blank"
              rel="noreferrer"
              className="message-attachment message-attachment--file"
              download={message.attachment.name}
            >
              <span className="message-attachment__icon" aria-hidden="true">
                TỆP
              </span>
              <span className="message-attachment__details">
                <strong>{message.attachment.name}</strong>
                <small>{formatBytes(message.attachment.size)}</small>
              </span>
            </a>
          ) : (
            <p className="message-bubble__text">{message.content}</p>
          )}
          {message.editedAt && <div className="message-bubble__meta">đã sửa</div>}
          <time className="sr-only" dateTime={message.createdAt}>
            {formatTime(message.createdAt)}
          </time>
        </div>
        {message.sendError ? (
          <div className="message-row__error">
            <span>Chưa gửi được tin nhắn.</span>
            <button type="button" onClick={() => onRetry(message)}>
              Gửi lại
            </button>
          </div>
        ) : (
          <details className="message-menu">
            <summary aria-label="Tùy chọn tin nhắn">
              <Icon name="more" size={18} />
            </summary>
            <div className="message-menu__items">
              <button type="button" onClick={() => onReply(message)}>
                Trả lời
              </button>
              {mine && canEdit && !message.deleted && message.type === 'text' && (
                <button type="button" onClick={() => onEdit(message)}>
                  Sửa
                </button>
              )}
              {mine && !message.deleted && (
                <button type="button" onClick={() => onDelete(message)}>
                  Thu hồi
                </button>
              )}
            </div>
          </details>
        )}
      </div>
    </article>
  );
}

export function MessagesPage() {
  const { id: conversationId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [suggestionResult, setSuggestionResult] = useState<{
    conversationId: string;
    items: ArtworkSuggestion[];
  }>({ conversationId: '', items: [] });
  const [suggestionsOpenFor, setSuggestionsOpenFor] = useState<string | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const connected = useRealtimeConnected();
  const [typingIn, setTypingIn] = useState<string | null>(null);
  const typingTimer = useRef<number | undefined>(undefined);
  const lastTypingSent = useRef(0);
  const refreshListRef = useRef<() => void>(() => undefined);
  const pollThreadRef = useRef<(full?: boolean) => void>(() => undefined);
  const [replyingTo, setReplyingTo] = useState<ConversationMessage | null>(null);
  const [editing, setEditing] = useState<ConversationMessage | null>(null);
  const [editText, setEditText] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [muting, setMuting] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastMessageId = useRef<string | null>(null);
  const markedReadId = useRef<string | null>(null);
  const olderBusy = useRef(false);
  const preserveScrollHeight = useRef<number | null>(null);
  const nearBottom = useRef(true);

  const filteredConversations = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('vi');
    if (!term) return conversations;
    return conversations.filter((item) =>
      item.otherParticipant.displayName.toLocaleLowerCase('vi').includes(term),
    );
  }, [conversations, search]);
  const activeConversation = selected?.id === conversationId ? selected : null;
  const threadLoading = Boolean(conversationId && !activeConversation && !error);
  const canSeeSuggestions = user?.role === 'collector';
  const suggestionsOpen = suggestionsOpenFor === conversationId;
  const suggestions =
    suggestionResult.conversationId === conversationId ? suggestionResult.items : [];

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void conversationsApi
        .list(undefined, controller.signal)
        .then((result) => {
          setConversations(result.items);
          if (conversationId) {
            const active = result.items.find((item) => item.id === conversationId);
            if (active) setSelected(active);
          }
          setListLoading(false);
        })
        .catch((e: unknown) => {
          if (!controller.signal.aborted) {
            setError(errorText(e, 'Không tải được danh sách hội thoại'));
            setListLoading(false);
          }
        });
    };
    refresh();
    refreshListRef.current = refresh;
    const timer = window.setInterval(refresh, connected ? LIST_POLL_CONNECTED_MS : LIST_POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [conversationId, connected]);

  useEffect(() => {
    if (!conversationId) {
      lastMessageId.current = null;
      markedReadId.current = null;
      return;
    }
    const controller = new AbortController();
    lastMessageId.current = null;
    markedReadId.current = null;

    const loadThread = async () => {
      try {
        const [conversation, page, artworkSuggestions] = await Promise.all([
          conversationsApi.detail(conversationId, controller.signal),
          conversationsApi.messages(conversationId, { limit: PAGE_SIZE }, controller.signal),
          canSeeSuggestions
            ? conversationsApi.artworkSuggestions(conversationId, controller.signal).catch(() => [])
            : Promise.resolve([]),
        ]);
        if (controller.signal.aborted) return;
        setSelected(conversation);
        setMessages(page.items);
        setNextBefore(page.nextBefore);
        setSuggestionResult({ conversationId, items: artworkSuggestions });
        lastMessageId.current = page.items.at(-1)?.id ?? null;
        nearBottom.current = true;
      } catch (e: unknown) {
        if (!controller.signal.aborted) setError(errorText(e, 'Không tải được hội thoại'));
      }
    };
    void loadThread();

    /**
     * Lấy tin mới sau tin cuối. `full`: tải lại trang mới nhất và thay tin trùng id
     * (tin vừa được sửa / thu hồi).
     */
    const poll = (full = false) => {
      if (document.visibilityState !== 'visible' && !full) return;
      const cursor = lastMessageId.current;
      void conversationsApi
        .messages(
          conversationId,
          cursor && !full ? { after: cursor, limit: 100 } : { limit: PAGE_SIZE },
          controller.signal,
        )
        .then((page) => {
          if (controller.signal.aborted || page.items.length === 0) return;
          setMessages((current) => {
            const fresh = new Map(page.items.map((message) => [message.id, message]));
            const merged = current.map((message) => fresh.get(message.id) ?? message);
            const ids = new Set(current.map((message) => message.id));
            return [...merged, ...page.items.filter((message) => !ids.has(message.id))];
          });
          // Cả hai kiểu đều trả tin mới nhất ở cuối trang.
          lastMessageId.current = page.items.at(-1)?.id ?? cursor;
        })
        .catch(() => undefined);
    };
    pollThreadRef.current = poll;
    const timer = window.setInterval(
      () => poll(),
      connected ? MESSAGE_POLL_CONNECTED_MS : MESSAGE_POLL_MS,
    );
    const onVisible = () => poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      pollThreadRef.current = () => undefined;
    };
  }, [canSeeSuggestions, conversationId, connected]);

  useRealtimeEvent((e) => {
    if (e.type === 'notification.created') return;
    const here = e.conversationId === conversationId;
    if (e.type === 'typing') {
      if (!here || e.userId === user?.id) return;
      setTypingIn(e.conversationId);
      window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => setTypingIn(null), TYPING_SHOW_MS);
      return;
    }
    if (here && e.type === 'message.created') {
      // Người kia đã gửi => thôi hiện "đang nhập".
      if (e.senderId !== user?.id) setTypingIn(null);
      pollThreadRef.current();
    }
    if (here && (e.type === 'message.updated' || e.type === 'message.deleted'))
      pollThreadRef.current(true);
    refreshListRef.current();
  });
  useEffect(() => () => window.clearTimeout(typingTimer.current), []);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !messages.length) return;
    const previousHeight = preserveScrollHeight.current;
    if (previousHeight !== null) {
      scroller.scrollTop = scroller.scrollHeight - previousHeight;
      preserveScrollHeight.current = null;
    } else if (nearBottom.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [messages.length]);

  const lastMessage = messages.at(-1);
  useEffect(() => {
    if (
      !conversationId ||
      !lastMessage ||
      lastMessage.id.startsWith('optimistic-') ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    const sentinel = bottomRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || markedReadId.current === lastMessage.id) return;
        markedReadId.current = lastMessage.id;
        void conversationsApi
          .read(conversationId, lastMessage.id)
          .then(() => {
            setConversations((items) =>
              items.map((item) =>
                item.id === conversationId ? { ...item, unreadCount: 0 } : item,
              ),
            );
            setSelected((item) =>
              item?.id === conversationId ? { ...item, unreadCount: 0 } : item,
            );
          })
          .catch(() => {
            markedReadId.current = null;
          });
      },
      { root: scrollRef.current, threshold: 0.5 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [conversationId, lastMessage]);

  async function loadOlder() {
    const scroller = scrollRef.current;
    if (!conversationId || !nextBefore || olderBusy.current || !scroller) return;
    olderBusy.current = true;
    const oldHeight = scroller.scrollHeight;
    try {
      const page = await conversationsApi.messages(conversationId, {
        before: nextBefore,
        limit: PAGE_SIZE,
      });
      preserveScrollHeight.current = oldHeight;
      setMessages((current) => {
        const ids = new Set(current.map((message) => message.id));
        return [...page.items.filter((message) => !ids.has(message.id)), ...current];
      });
      setNextBefore(page.nextBefore);
    } catch (e: unknown) {
      setError(errorText(e, 'Không tải được tin nhắn cũ'));
    } finally {
      olderBusy.current = false;
    }
  }

  function handleScroll() {
    const scroller = scrollRef.current;
    if (!scroller) return;
    nearBottom.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 100;
    if (scroller.scrollTop < 24) void loadOlder();
  }

  async function sendText(content: string, replyToId?: string, optimisticId?: string) {
    if (!conversationId || sending || !content.trim()) return;
    setSending(true);
    setError(null);
    const tempId = optimisticId ?? `optimistic-${Date.now()}-${Math.random()}`;
    if (!optimisticId && user) {
      const optimistic: UiMessage = {
        id: tempId,
        conversationId,
        sender: { id: user.id, displayName: user.fullName, avatarUrl: user.avatarUrl },
        type: 'text',
        content: content.trim(),
        editedAt: null,
        deleted: false,
        createdAt: new Date().toISOString(),
        ...(replyingTo
          ? {
              replyTo: {
                id: replyingTo.id,
                content: replyingTo.content,
                senderName: replyingTo.sender.displayName,
              },
            }
          : {}),
      };
      nearBottom.current = true;
      setMessages((current) => [...current, optimistic]);
    }
    setDraft('');
    setReplyingTo(null);
    try {
      const sent = await conversationsApi.send(conversationId, {
        type: 'text',
        content: content.trim(),
        replyToId,
      });
      setMessages((current) => {
        const withoutPendingOrPolledCopy = current.filter(
          (item) => item.id !== tempId && item.id !== sent.id,
        );
        return [...withoutPendingOrPolledCopy, sent].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
      });
      lastMessageId.current = sent.id;
    } catch (e: unknown) {
      const problem = errorText(e, 'Chưa gửi được tin nhắn');
      setMessages((current) =>
        current.map((item) => (item.id === tempId ? { ...item, sendError: problem } : item)),
      );
      setError(problem);
    } finally {
      setSending(false);
    }
  }

  async function sendSuggestedArtwork(artwork: ArtworkSuggestion) {
    if (!conversationId || sending) return;
    setSending(true);
    setError(null);
    setSuggestionsOpenFor(null);
    try {
      const sent = await conversationsApi.send(conversationId, {
        type: 'artwork_share',
        artworkId: artwork.id,
      });
      setMessages((current) =>
        [...current.filter((message) => message.id !== sent.id), sent].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        ),
      );
      lastMessageId.current = sent.id;
      nearBottom.current = true;
    } catch (e: unknown) {
      setError(errorText(e, 'Chưa gửi được tác phẩm'));
    } finally {
      setSending(false);
    }
  }

  async function sendAttachment(file: File, kind: 'image' | 'file', existingMessage?: UiMessage) {
    if (!conversationId || sending) return;
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const tempId = existingMessage?.id ?? `optimistic-${Date.now()}-${Math.random()}`;
    const previewUrl = existingMessage?.attachment?.url ?? URL.createObjectURL(file);
    if (!existingMessage && user) {
      const optimistic: UiMessage = {
        id: tempId,
        conversationId,
        sender: { id: user.id, displayName: user.fullName, avatarUrl: user.avatarUrl },
        type: kind,
        content: null,
        attachment: {
          kind,
          name: file.name,
          url: previewUrl,
          mimeType: file.type || (kind === 'image' ? 'image/*' : 'application/octet-stream'),
          size: file.size,
        },
        editedAt: null,
        deleted: false,
        createdAt: new Date().toISOString(),
      };
      nearBottom.current = true;
      setMessages((current) => [...current, optimistic]);
    }
    setSending(true);
    setUploadingFileName(file.name);
    setUploadProgress(0);
    setError(null);
    try {
      const ticket = await conversationsApi.uploadTicket(conversationId, kind, extension);
      if (file.size > ticket.maxBytes) {
        throw new Error(`Tệp tối đa ${formatBytes(ticket.maxBytes)}`);
      }
      if (!ticket.allowedFormats.split(',').includes(extension)) {
        throw new Error('Định dạng tệp không được hỗ trợ');
      }
      const signed = ticket.items[0];
      if (!signed) throw new Error('Không lấy được vé tải tệp');
      const uploaded = await uploadToCloudinary(file, ticket, signed, setUploadProgress);
      const sent = await conversationsApi.send(conversationId, {
        type: kind,
        attachment: {
          publicId: uploaded.publicId,
          version: uploaded.version,
          signature: uploaded.signature,
          name: file.name,
        },
        ...(replyingTo ? { replyToId: replyingTo.id } : {}),
      });
      setMessages((current) => {
        const withoutPendingOrPolledCopy = current.filter(
          (item) => item.id !== tempId && item.id !== sent.id,
        );
        return [...withoutPendingOrPolledCopy, sent].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
      });
      lastMessageId.current = sent.id;
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      setReplyingTo(null);
    } catch (e: unknown) {
      const problem = errorText(e, 'Chưa gửi được tệp');
      setMessages((current) =>
        current.map((item) =>
          item.id === tempId
            ? { ...item, sendError: problem, retryFile: file, retryKind: kind }
            : item,
        ),
      );
      setError(problem);
    } finally {
      setSending(false);
      setUploadingFileName(null);
    }
  }

  function retry(message: UiMessage) {
    if (message.retryFile && message.retryKind) {
      void sendAttachment(message.retryFile, message.retryKind, message);
      return;
    }
    const tempId = message.id;
    setMessages((current) =>
      current.map((item) => (item.id === tempId ? { ...item, sendError: undefined } : item)),
    );
    void sendText(message.content ?? '', message.replyTo?.id, tempId);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendText(draft, replyingTo?.id);
  }

  function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (draft.trim()) void sendText(draft, replyingTo?.id);
    }
  }

  async function editMessage() {
    if (!conversationId || !editing || !editText.trim()) return;
    try {
      const updated = await conversationsApi.edit(conversationId, editing.id, editText);
      setMessages((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setEditing(null);
      setEditText('');
    } catch (e: unknown) {
      setError(errorText(e, 'Không sửa được tin nhắn'));
    }
  }

  async function deleteMessage(message: ConversationMessage) {
    if (!conversationId) return;
    try {
      const deleted = await conversationsApi.remove(conversationId, message.id);
      setMessages((current) => current.map((item) => (item.id === deleted.id ? deleted : item)));
    } catch (e: unknown) {
      setError(errorText(e, 'Không thu hồi được tin nhắn'));
    }
  }

  async function toggleMute() {
    if (!conversationId || muting) return;
    setMuting(true);
    try {
      const until = selected?.mutedUntil
        ? null
        : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const result = await conversationsApi.mute(conversationId, until);
      setSelected((current) => (current ? { ...current, mutedUntil: result.mutedUntil } : current));
      setConversations((current) =>
        current.map((item) =>
          item.id === conversationId ? { ...item, mutedUntil: result.mutedUntil } : item,
        ),
      );
    } catch (e: unknown) {
      setError(errorText(e, 'Không đổi được chế độ thông báo'));
    } finally {
      setMuting(false);
    }
  }

  const activeMessages = messages;
  return (
    <section className={`messages-page${conversationId ? ' messages-page--chat-open' : ''}`}>
      <aside className="messages-sidebar" aria-label="Danh sách hội thoại">
        <div className="messages-sidebar__head">
          <h1>Tin nhắn</h1>
          <label className="messages-search">
            <Icon name="search" size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder="Tìm người trò chuyện"
              aria-label="Tìm hội thoại theo tên"
            />
          </label>
        </div>
        {error && !conversationId && <p className="messages-error">{error}</p>}
        <div className="messages-list" aria-live="polite">
          {listLoading ? (
            <p className="messages-empty" role="status">
              Đang tải hội thoại…
            </p>
          ) : filteredConversations.length ? (
            filteredConversations.map((conversation) => (
              <button
                type="button"
                key={conversation.id}
                className={`conversation-item${conversationId === conversation.id ? ' conversation-item--active' : ''}`}
                onClick={() => navigate(`/messages/${conversation.id}`)}
              >
                <Avatar
                  name={conversation.otherParticipant.displayName}
                  url={conversation.otherParticipant.avatarUrl}
                  size={44}
                />
                <span className="conversation-item__text">
                  <strong>{conversation.otherParticipant.displayName}</strong>
                  <span>{messageLabel(conversation.lastMessage)}</span>
                </span>
                <span className="conversation-item__meta">
                  {conversation.lastMessage && (
                    <time>{formatTime(conversation.lastMessage.createdAt)}</time>
                  )}
                  {conversation.unreadCount > 0 && (
                    <span className="conversation-item__unread">
                      {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
                    </span>
                  )}
                </span>
              </button>
            ))
          ) : (
            <p className="messages-empty">
              {search ? 'Không tìm thấy hội thoại.' : 'Chưa có hội thoại nào.'}
            </p>
          )}
        </div>
      </aside>

      <main className="messages-thread">
        {conversationId ? (
          <>
            <header className="messages-thread__head">
              <button
                type="button"
                className="messages-back"
                aria-label="Quay lại danh sách hội thoại"
                onClick={() => navigate('/messages')}
              >
                <Icon name="arrowLeft" size={18} />
              </button>
              {activeConversation ? (
                <>
                  <Avatar
                    name={activeConversation.otherParticipant.displayName}
                    url={activeConversation.otherParticipant.avatarUrl}
                    size={40}
                  />
                  <div className="messages-thread__person">
                    <strong>{activeConversation.otherParticipant.displayName}</strong>
                    {typingIn === conversationId ? (
                      <span className="messages-typing" role="status">
                        Đang nhập…
                      </span>
                    ) : (
                      activeConversation.otherParticipant.slug && (
                        <span>@{activeConversation.otherParticipant.slug}</span>
                      )
                    )}
                  </div>
                  <button
                    type="button"
                    className="messages-mute"
                    onClick={() => void toggleMute()}
                    disabled={muting}
                    aria-label={
                      activeConversation.mutedUntil ? 'Bật lại thông báo' : 'Tắt thông báo 24 giờ'
                    }
                  >
                    {activeConversation.mutedUntil ? 'Bật thông báo' : 'Tắt thông báo'}
                  </button>
                </>
              ) : (
                <span>{threadLoading ? 'Đang tải…' : 'Hội thoại'}</span>
              )}
            </header>
            {error && <p className="messages-error messages-error--thread">{error}</p>}
            <div
              className="messages-scroll"
              ref={scrollRef}
              onScroll={handleScroll}
              aria-label="Tin nhắn trong hội thoại"
            >
              {threadLoading ? (
                <p className="messages-empty" role="status">
                  Đang tải tin nhắn…
                </p>
              ) : activeMessages.length ? (
                <div className="messages-feed">
                  {nextBefore && (
                    <button
                      type="button"
                      className="messages-load-older"
                      onClick={() => void loadOlder()}
                    >
                      Tải tin nhắn cũ hơn
                    </button>
                  )}
                  {activeMessages.map((message, index) => {
                    const previous = activeMessages[index - 1];
                    const next = activeMessages[index + 1];
                    const showTime = needsTimeDivider(previous, message);
                    const mine = message.sender.id === user?.id;
                    return (
                      <Fragment key={message.id}>
                        {showTime && (
                          <div className="messages-date" role="separator">
                            <time dateTime={message.createdAt}>
                              {timeDividerLabel(message.createdAt)}
                            </time>
                          </div>
                        )}
                        {editing?.id === message.id ? (
                          <form
                            className="message-edit"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void editMessage();
                            }}
                          >
                            <textarea
                              value={editText}
                              onChange={(event) => setEditText(event.currentTarget.value)}
                              maxLength={2000}
                              aria-label="Sửa tin nhắn"
                              autoFocus
                            />
                            <button type="submit" className="btn btn--primary btn--sm">
                              Lưu
                            </button>
                            <button
                              type="button"
                              className="btn btn--outline btn--sm"
                              onClick={() => setEditing(null)}
                            >
                              Hủy
                            </button>
                          </form>
                        ) : (
                          <MessageBubble
                            message={message}
                            mine={mine}
                            first={!sameGroup(previous, message)}
                            last={!sameGroup(message, next)}
                            canEdit={mine}
                            onReply={setReplyingTo}
                            onEdit={(item) => {
                              setEditing(item);
                              setEditText(item.content ?? '');
                            }}
                            onDelete={(item) => void deleteMessage(item)}
                            onRetry={(item) => void retry(item)}
                          />
                        )}
                      </Fragment>
                    );
                  })}
                  <div ref={bottomRef} className="messages-bottom-sentinel" />
                </div>
              ) : (
                <p className="messages-empty">Hãy gửi lời chào để bắt đầu trò chuyện.</p>
              )}
            </div>
            <form className="messages-composer" onSubmit={handleSubmit}>
              {canSeeSuggestions && suggestionsOpen && (
                <section className="messages-suggestions" aria-label="Tác phẩm gợi ý">
                  <div className="messages-suggestions__heading">
                    <strong>Gợi ý</strong>
                    <button
                      type="button"
                      aria-label="Ẩn gợi ý"
                      onClick={() => setSuggestionsOpenFor(null)}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                  {suggestions.length > 0 ? (
                    <div className="messages-suggestions__list">
                      {suggestions.map((artwork) => (
                        <button
                          key={`${artwork.id}-${artwork.reason}`}
                          type="button"
                          className="messages-suggestion"
                          onClick={() => void sendSuggestedArtwork(artwork)}
                          disabled={sending}
                          title={`${artwork.title} · ${suggestionReason(artwork.reason)}`}
                          aria-label={`Gửi ${artwork.title} trong tin nhắn`}
                        >
                          {artwork.imageUrl ? (
                            <img src={artwork.imageUrl} alt={artwork.title} loading="lazy" />
                          ) : (
                            <span className="messages-suggestion__placeholder">Tác phẩm</span>
                          )}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="messages-suggestions__empty">
                      Chưa có tác phẩm bạn đã thích hoặc mua từ nghệ sĩ này.
                    </p>
                  )}
                </section>
              )}
              {uploadingFileName && (
                <div className="messages-upload-progress" role="status">
                  <span>Đang tải {uploadingFileName}</span>
                  <progress value={uploadProgress} max={100} aria-label="Tiến độ tải tệp" />
                  <small>{uploadProgress}%</small>
                </div>
              )}
              {replyingTo && (
                <div className="messages-composer__reply">
                  <span>
                    Trả lời <strong>{replyingTo.sender.displayName}</strong>:{' '}
                    {replyingTo.content ?? 'Tin đã thu hồi'}
                  </span>
                  <button type="button" aria-label="Bỏ trả lời" onClick={() => setReplyingTo(null)}>
                    <Icon name="close" size={16} />
                  </button>
                </div>
              )}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp,image/heic"
                hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void sendAttachment(file, 'image');
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.rtf,.zip"
                hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void sendAttachment(file, 'file');
                }}
              />
              <div className="messages-composer__row">
                <div className="messages-composer__attachments">
                  <button
                    type="button"
                    className="messages-icon-button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={sending}
                    aria-label="Gửi ảnh"
                    title="Gửi ảnh"
                  >
                    <Icon name="image" size={18} />
                  </button>
                  <button
                    type="button"
                    className="messages-icon-button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    aria-label="Gửi tệp"
                    title="Gửi tệp"
                  >
                    <Icon name="attachment" size={18} />
                  </button>
                </div>
                <textarea
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.currentTarget.value);
                    const now = Date.now();
                    if (conversationId && now - lastTypingSent.current > TYPING_SEND_GAP_MS) {
                      lastTypingSent.current = now;
                      realtime.sendTyping(conversationId);
                    }
                  }}
                  onKeyDown={handleComposerKey}
                  maxLength={2000}
                  placeholder="Viết tin nhắn…"
                  aria-label="Nội dung tin nhắn"
                  onFocus={() => {
                    if (canSeeSuggestions && conversationId) {
                      setSuggestionsOpenFor(conversationId);
                    }
                  }}
                  rows={1}
                />
                <button
                  className="btn btn--primary"
                  type="submit"
                  disabled={sending || !draft.trim()}
                >
                  Gửi
                </button>
              </div>
              <small>Ảnh và tệp tối đa 15 MB · Enter để gửi · Shift+Enter để xuống dòng</small>
            </form>
          </>
        ) : (
          <div className="messages-placeholder">
            <Icon name="messages" size={32} />
            <h2>Chọn một hội thoại</h2>
            <p>Tin nhắn với nghệ sĩ và người sưu tầm sẽ hiển thị tại đây.</p>
          </div>
        )}
      </main>
    </section>
  );
}
