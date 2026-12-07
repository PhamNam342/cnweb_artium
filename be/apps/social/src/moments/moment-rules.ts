import { ALLOWED_IMAGE_FORMATS, ALLOWED_VIDEO_FORMATS } from '@app/storage';

/** Giới hạn của moment — dùng chung cho DTO, service và vé upload trả về FE. */
export const MOMENT_LIMITS = {
  maxImageBytes: 10 * 1024 * 1024,
  maxVideoBytes: 100 * 1024 * 1024,
  maxVideoSeconds: 60,
  maxCaption: 500,
  maxArtworks: 5,
  imageFormats: ALLOWED_IMAGE_FORMATS,
  videoFormats: ALLOWED_VIDEO_FORMATS,
} as const;

export const MOMENT_FOLDER = 'moments';
