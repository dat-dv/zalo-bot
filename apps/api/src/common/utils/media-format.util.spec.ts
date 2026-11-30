import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMediaFormat } from './media-format.util';

void test('unnamed images, video and voice get their real format without converting bytes', () => {
  const fixtures = [
    ['89504e470d0a1a0a', 'png', 'image/png'],
    ['ffd8ffe0', 'jpg', 'image/jpeg'],
    ['474946383961', 'gif', 'image/gif'],
    ['524946460000000057454250', 'webp', 'image/webp'],
    ['524946460000000057415645', 'wav', 'audio/wav'],
    ['49492a00', 'tiff', 'image/tiff'],
    ['4f676753', 'ogg', 'audio/ogg'],
    ['2321414d52', 'amr', 'audio/amr'],
    ['494433', 'mp3', 'audio/mpeg'],
    ['fff9506001600000', 'aac', 'audio/aac'],
    ['00000018667479704d344120', 'm4a', 'audio/mp4'],
    ['000000186674797069736f6d', 'mp4', 'video/mp4'],
    ['000000186674797071742020', 'mov', 'video/quicktime'],
    ['000000186674797068656963', 'heic', 'image/heic'],
    ['000000186674797061766966', 'avif', 'image/avif'],
  ];
  for (const [hex, extension, mimeType] of fixtures) {
    const bytes = Buffer.from(hex, 'hex');
    const original = Buffer.from(bytes);
    assert.deepEqual(resolveMediaFormat(bytes, { extension: 'bin' }, 'bin'), {
      extension,
      mimeType,
    });
    assert.deepEqual(bytes, original);
  }
});

void test('office container signatures do not erase original file types and arbitrary extensions stay accepted', () => {
  assert.equal(
    resolveMediaFormat(Buffer.from('PK\u0003\u0004'), { filename: 'report.docx' }, 'bin').mimeType,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.deepEqual(
    resolveMediaFormat(Buffer.from('raw'), { filename: 'unknown.constructor' }, 'bin'),
    {
      extension: 'constructor',
      mimeType: 'application/octet-stream',
    },
  );
});
