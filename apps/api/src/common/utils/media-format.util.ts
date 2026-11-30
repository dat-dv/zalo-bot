/** File metadata only: bytes are never converted or recompressed by this helper. */
const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  '3gp': 'video/3gpp',
  aac: 'audio/aac',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  amr: 'audio/amr',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  md: 'text/markdown',
  rtf: 'application/rtf',
  bin: 'application/octet-stream',
};

export function filenameExtension(filename?: string): string | undefined {
  return /\.([a-z0-9]{1,16})$/i.exec(filename || '')?.[1].toLowerCase();
}

export function extensionForMime(mime?: string): string | undefined {
  return Object.keys(MIME_BY_EXTENSION).find(
    (ext) => MIME_BY_EXTENSION[ext] === mime?.split(';')[0],
  );
}

function sniffExtension(buffer: Buffer): string | undefined {
  const head = buffer.subarray(0, 64);
  const hex = head.toString('hex');
  const text = head.toString('latin1');
  if (hex.startsWith('89504e470d0a1a0a')) return 'png';
  if (hex.startsWith('ffd8ff')) return 'jpg';
  if (/^GIF8[79]a/.test(text)) return 'gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WAVE') return 'wav';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'AVI ') return 'avi';
  if (text.startsWith('BM')) return 'bmp';
  if (hex.startsWith('49492a00') || hex.startsWith('4d4d002a')) return 'tiff';
  if (text.startsWith('%PDF-')) return 'pdf';
  if (text.startsWith('#!AMR')) return 'amr';
  if (text.startsWith('OggS')) return 'ogg';
  if (text.startsWith('fLaC')) return 'flac';
  if (text.startsWith('ID3')) return 'mp3';
  if (head[0] === 0xff && head.length >= 2) {
    if ((head[1] & 0xf6) === 0xf0) return 'aac';
    if ((head[1] & 0xe0) === 0xe0) return 'mp3';
  }
  if (text.slice(4, 8) === 'ftyp') {
    const brand = text.slice(8, 12);
    if (brand.startsWith('M4A')) return 'm4a';
    if (brand === 'qt  ') return 'mov';
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'heic';
    if (['mif1', 'msf1'].includes(brand)) return 'heif';
    if (['avif', 'avis'].includes(brand)) return 'avif';
    return 'mp4';
  }
  if (hex.startsWith('504b0304')) return 'zip';
  if (hex.startsWith('526172211a07')) return 'rar';
  if (hex.startsWith('377abcaf271c')) return '7z';
  if (hex.startsWith('1f8b')) return 'gz';
  return undefined;
}

export function resolveMediaFormat(
  buffer: Buffer,
  options: { filename?: string; extension?: string; mimeType?: string } | undefined,
  fallback: 'jpg' | 'mp4' | 'bin',
): { extension: string; mimeType: string } {
  const namedExtension = filenameExtension(options?.filename);
  const extension =
    namedExtension ||
    sniffExtension(buffer) ||
    options?.extension?.replace(/^\./, '').toLowerCase() ||
    extensionForMime(options?.mimeType) ||
    fallback;
  return {
    extension,
    mimeType:
      options?.mimeType ||
      (Object.prototype.hasOwnProperty.call(MIME_BY_EXTENSION, extension)
        ? MIME_BY_EXTENSION[extension]
        : 'application/octet-stream'),
  };
}

/** Preserve the original basename/extension while applying the channel suffix once. */
export function appendFileSuffix(filename: string, suffix: string): string {
  if (!suffix) return filename;
  const dot = filename.lastIndexOf('.');
  const split = dot > 0 ? dot : filename.length;
  const base = filename.slice(0, split);
  return `${base.endsWith(suffix) ? base : base + suffix}${filename.slice(split)}`;
}
