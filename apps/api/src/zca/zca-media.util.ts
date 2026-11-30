import { extensionForMime, filenameExtension } from '../common/utils/media-format.util';

export type MediaCategory = 'image' | 'video' | 'file' | 'audio';
const CATEGORY_BY_TYPE: Readonly<Record<string, MediaCategory>> = {
  'chat.photo': 'image',
  'chat.gif': 'image',
  'chat.doodle': 'image',
  'chat.video.msg': 'video',
  'share.file': 'file',
  sharefile: 'file',
  'chat.voice': 'audio',
};

export function mediaCategory(msgType?: string): MediaCategory | undefined {
  return msgType && Object.prototype.hasOwnProperty.call(CATEGORY_BY_TYPE, msgType)
    ? CATEGORY_BY_TYPE[msgType]
    : undefined;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      return record(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function mediaUrl(value: unknown): value is string {
  return typeof value === 'string' && /^(https?:\/\/|data:)/i.test(value);
}

export function extractMediaMeta(
  content: unknown,
  msgType?: string,
): {
  url: string | null;
  filename?: string;
  extension?: string;
} {
  if (mediaUrl(content)) return { url: content };
  if (typeof content === 'string') {
    try {
      return extractMediaMeta(JSON.parse(content), msgType);
    } catch {
      return { url: null };
    }
  }
  const obj = record(content);
  const params = record(obj.params);
  // Never save a document's thumbnail or a static preview instead of an animated GIF/video.
  const allowThumbnail = !msgType || msgType === 'chat.photo' || msgType === 'chat.doodle';
  const candidates = [
    params.gifUrl,
    params.gif,
    params.rawUrl,
    params.oriUrl,
    params.hd,
    params.fileUrl,
    params.m4a,
    params.voiceUrl,
    params.videoUrl,
    obj.rawUrl,
    obj.oriUrl,
    obj.hd,
    obj.fileUrl,
    obj.voiceUrl,
    obj.hdUrl,
    obj.href,
    obj.url,
    obj.link,
    ...(allowThumbnail ? [obj.thumb] : []),
  ];
  const url = candidates.find(mediaUrl) || null;
  const explicitName = [obj.fileName, obj.filename, obj.name, params.fileName].find(
    (value): value is string => typeof value === 'string' && Boolean(value.trim()),
  );
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const filename =
    explicitName ||
    (title && (!msgType || mediaCategory(msgType) === 'file' || filenameExtension(title))
      ? title
      : undefined);
  let extension: string | undefined;
  if (url?.startsWith('data:')) extension = extensionForMime(/^data:([^;,]+)/.exec(url)?.[1]);
  else if (url) {
    try {
      extension = filenameExtension(new URL(url).pathname);
    } catch {
      /* No extension hint. */
    }
  }
  return { url, filename, extension };
}
