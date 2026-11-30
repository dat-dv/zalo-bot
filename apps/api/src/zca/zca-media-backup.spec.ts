import test from 'node:test';
import assert from 'node:assert/strict';
import { ZcaBotFeatureService, extractMediaMeta } from './zca-bot-feature.service';
import { ThreadConfigService } from './thread-config.service';
import { ThreadType, type API, type Message } from './shapes';
import type { ZcaService } from './zca.service';
import type { MediaStorageService } from '../receipt-storage/media-storage.service';
import type { ThreadMediaBackupConfig } from '@zalobot/contracts';

const bytes = Buffer.from('original attachment bytes');
const dataUrl = `data:application/octet-stream;base64,${bytes.toString('base64')}`;
const cases = [
  ...['pdf', 'doc', 'docx', 'xls', 'xlsx', 'pptx', 'zip', 'rar', '7z', 'txt', 'mp3', 'custom'].map(
    (ext) => ({
      type: 'share.file',
      category: 'file' as const,
      method: 'uploadFile',
      filename: `Tài liệu.${ext}`,
    }),
  ),
  { type: 'chat.photo', category: 'image', method: 'uploadImage', filename: 'photo.png' },
  { type: 'chat.gif', category: 'image', method: 'uploadImage', filename: 'animation.gif' },
  { type: 'chat.doodle', category: 'image', method: 'uploadImage', filename: 'drawing.png' },
  { type: 'chat.video.msg', category: 'video', method: 'uploadVideo', filename: 'clip.mp4' },
  { type: 'chat.voice', category: 'audio', method: 'uploadFile', filename: 'recording.aac' },
] as const;

type Upload = {
  method: string;
  buffer: Buffer;
  target: { channelId: string; driveRoot: string; fileSuffix?: string };
  options: { filename?: string };
};
async function scenario(
  type: string,
  filename: string,
  backup: Partial<ThreadMediaBackupConfig> = {},
) {
  const configs = new ThreadConfigService();
  const threadId = `media-${type}-${filename}`;
  await configs.updateConfig(threadId, {
    threadType: 'group',
    isListened: true,
    mediaBackup: {
      enabled: true,
      uploadImages: true,
      uploadVideos: true,
      uploadFiles: true,
      uploadAudios: true,
      customFolder: 'nhom-gia-dinh/kho',
      fileSuffix: '_family',
      photosAlbum: 'Album gia đình',
      ...backup,
    },
  });
  const uploads: Upload[] = [];
  const storage = Object.fromEntries(
    ['uploadImage', 'uploadVideo', 'uploadFile'].map((method) => [
      method,
      (_sender: string, buffer: Buffer, target: Upload['target'], options: Upload['options']) => {
        uploads.push({ method, buffer, target, options });
        return Promise.resolve({ drive: { fileId: 'saved-file' } });
      },
    ]),
  ) as unknown as MediaStorageService;
  const service = new ZcaBotFeatureService(configs, storage);
  const message = {
    threadId,
    type: ThreadType.Group,
    isSelf: false,
    data: {
      msgType: type,
      msgId: 'attachment-1',
      uidFrom: 'member',
      content: { href: dataUrl, title: filename },
    },
  } as unknown as Message;
  service.setZcaService({
    isLoggedIn: () => true,
    getGroupChatHistory: () => Promise.resolve({ groupMsgs: [message], more: 0 }),
  } as unknown as ZcaService);
  return { service, configs, threadId, message, uploads };
}

for (const item of cases) {
  for (const source of ['realtime', 'history'] as const) {
    void test(`${source} backup saves ${item.type} ${item.filename} into its configured group`, async () => {
      const s = await scenario(item.type, item.filename);
      if (source === 'realtime') await s.service.onMessage(s.message, {} as API);
      else {
        const result = await s.service.syncThreadMediaHistory(s.threadId, {
          mediaTypes: [item.category],
        });
        assert.equal(result.syncedCount, 1);
      }
      assert.equal(s.uploads.length, 1);
      const upload = s.uploads[0];
      assert.equal(upload.method, item.method);
      assert.deepEqual(upload.buffer, bytes);
      assert.equal(upload.options.filename, item.filename);
      assert.equal(upload.target.channelId, s.threadId);
      assert.equal(upload.target.driveRoot, 'nhom-gia-dinh/kho');
      assert.equal(upload.target.fileSuffix, '_family');
      assert.equal(Reflect.get(upload.target, 'photosAlbumTitle'), 'Album gia đình');
    });
  }
}

for (const item of [cases[0], ...cases.slice(12)]) {
  for (const source of ['realtime', 'history'] as const) {
    void test(` ${source} backup respects ${item.type} disabled category and group switches`, async () => {
      const key = {
        image: 'uploadImages',
        video: 'uploadVideos',
        audio: 'uploadAudios',
        file: 'uploadFiles',
      }[item.category];
      for (const backup of [{ enabled: false }, { [key]: false }]) {
        const s = await scenario(item.type, item.filename, backup);
        if (source === 'realtime') await s.service.onMessage(s.message, {} as API);
        else await s.service.syncThreadMediaHistory(s.threadId);
        assert.equal(s.uploads.length, 0);
      }
      const s = await scenario(item.type, item.filename);
      await s.configs.updateConfig(s.threadId, { isListened: false });
      if (source === 'realtime') await s.service.onMessage(s.message, {} as API);
      else await s.service.syncThreadMediaHistory(s.threadId);
      assert.equal(s.uploads.length, 0);
    });
  }
}

void test('file backup respects the group file switch even when images are enabled', async () => {
  const s = await scenario('share.file', 'bill.pdf', { uploadFiles: false });
  await s.service.onMessage(s.message, {} as API);
  assert.equal(s.uploads.length, 0);
});

void test('media URL extraction prefers originals and nested parameters over thumbnails', () => {
  assert.equal(
    extractMediaMeta({
      thumb: 'https://cdn/preview.jpg',
      params: JSON.stringify({ gifUrl: 'https://cdn/animated.gif' }),
    }).url,
    'https://cdn/animated.gif',
  );
  assert.equal(
    extractMediaMeta({
      href: 'https://cdn/small.jpg',
      params: JSON.stringify({ hd: 'https://cdn/original.png' }),
    }).url,
    'https://cdn/original.png',
  );
  assert.equal(
    extractMediaMeta({ thumb: 'https://cdn/preview.jpg', fileUrl: 'https://cdn/document.pdf' }).url,
    'https://cdn/document.pdf',
  );
});

void test('backup does not save PDF/video/GIF thumbnails as the original attachment', async () => {
  for (const type of ['share.file', 'chat.video.msg', 'chat.gif', 'chat.voice']) {
    const s = await scenario(type, 'missing.pdf');
    s.message.data.content = { title: 'missing.pdf', thumb: dataUrl };
    await s.service.onMessage(s.message, {} as API);
    assert.equal(s.uploads.length, 0);
    const result = await s.service.syncThreadMediaHistory(s.threadId);
    assert.equal(result.failedCount, 1);
    assert.equal(result.syncedCount, 0);
  }
});

void test('a failed upload is retried and a saved attachment is deduplicated', async () => {
  const s = await scenario('share.file', 'contract.pdf');
  const saved = new Set<string>();
  s.service.setRedisService({
    isReady: true,
    pipeline: () => Promise.resolve(true),
    sismember: (_key: string, id: string) => Promise.resolve(saved.has(id)),
    sadd: (_key: string, id: string) => {
      saved.add(id);
      return Promise.resolve(true);
    },
  } as unknown as import('../redis/redis.service').RedisService);
  let calls = 0;
  Reflect.set(s.service, 'mediaStorageService', {
    uploadFile: () => {
      calls++;
      return Promise.resolve(
        calls === 1 ? { driveError: 'temporary failure' } : { drive: { fileId: 'saved' } },
      );
    },
  });
  await s.service.onMessage(s.message, {} as API);
  assert.equal(saved.size, 0);
  await s.service.onMessage(s.message, {} as API);
  assert.ok(saved.has('attachment-1'));
  await s.service.onMessage(s.message, {} as API);
  assert.equal(calls, 2);
});

void test('history media type selection cannot turn on other group categories', async () => {
  const s = await scenario('chat.gif', 'a.gif');
  const result = await s.service.syncThreadMediaHistory(s.threadId, { mediaTypes: ['file'] });
  assert.equal(result.foundCount, 0);
  assert.equal(s.uploads.length, 0);
});

void test('URL metadata handles serialized content and voice format without using image captions as filenames', () => {
  const voice = extractMediaMeta(
    JSON.stringify({ title: '', href: 'https://cdn/voice.aac?token=hidden' }),
    'chat.voice',
  );
  assert.equal(voice.extension, 'aac');
  assert.equal(voice.filename, undefined);
  const photo = extractMediaMeta({ title: '@bot lưu ảnh này', href: dataUrl }, 'chat.photo');
  assert.equal(photo.filename, undefined);
  assert.equal(
    extractMediaMeta(
      { title: 'contract.pdf', fileName: 'original.pdf', href: dataUrl },
      'share.file',
    ).filename,
    'original.pdf',
  );
});
