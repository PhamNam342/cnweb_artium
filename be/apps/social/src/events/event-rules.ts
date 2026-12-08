/** Giới hạn nghiệp vụ của sự kiện. */
export const EVENT_RULES = {
  /** Số chỗ tối đa một người giữ trong 1 lần đăng ký (bản thân + người đi cùng). */
  maxGuestsPerRegistration: 4,
  maxArtworks: 24,
  maxCapacity: 100_000,
  titleMax: 255,
  descriptionMax: 5000,
} as const;

/** Thư mục Cloudinary cho ảnh bìa: <root>/events/<organizerId>/… */
export const EVENT_FOLDER = 'events';

export const EVENT_NOT_FOUND = 'Không tìm thấy sự kiện';
