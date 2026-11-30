import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleDriveService } from './google-drive.service';
import { GoogleAuthService } from './google-auth.service';

void test('GoogleDriveService throws BadRequestException when unauthorized', () => {
  const mockAuthService = {
    getOAuth2Client: (): null => null,
    isAuthorized: () => false,
  } as unknown as GoogleAuthService;

  const service = new GoogleDriveService(mockAuthService);

  assert.equal(service.rootFolderName, 'zalobot');
  assert.equal(service.isAuthorized(), false);
  assert.throws(() => service.getDriveClient(), /chưa được kết nối/);
});

void test('GoogleDriveService ensures folder path and uploads file properly with mock client', async () => {
  interface CreatedFileRecord {
    requestBody?: { name?: string; parents?: string[] };
  }
  const createdFiles: CreatedFileRecord[] = [];
  const permissions: Array<{ requestBody?: { role?: string; type?: string } }> = [];

  const mockDrive = {
    files: {
      list: async (params: { q?: string }) => {
        await Promise.resolve();
        if (params.q?.includes("name = 'zalobot'")) {
          return { data: { files: [{ id: 'folder_root_123', name: 'zalobot' }] } };
        }
        return { data: { files: [] } };
      },
      create: async (params: { requestBody: { name: string; parents?: string[] } }) => {
        await Promise.resolve();
        createdFiles.push(params);
        return {
          data: {
            id: 'file_id_999',
            name: params.requestBody.name,
            webViewLink: 'https://drive.google.com/file/d/file_id_999/view',
            webContentLink: 'https://drive.google.com/file/d/file_id_999/download',
            size: 1024,
          },
        };
      },
    },
    permissions: {
      create: async (params: { requestBody?: { role?: string; type?: string } }) => {
        await Promise.resolve();
        permissions.push(params);
        return { data: { id: 'perm_1' } };
      },
    },
  };

  const mockAuthService = {
    getOAuth2Client: () => ({ credentials: { access_token: 'valid_token' } }),
    isAuthorized: () => true,
  } as unknown as GoogleAuthService;

  const service = new GoogleDriveService(mockAuthService);
  Reflect.set(service, 'getDriveClient', () => mockDrive);

  const buffer = Buffer.from('test-receipt-image');
  const result = await service.uploadReceipt(buffer, 'user_123', {
    note: 'Cà phê sáng',
    occurredAt: new Date('2026-10-12T08:00:00Z'),
  });

  assert.equal(result.fileId, 'file_id_999');
  assert.equal(result.webViewLink, 'https://drive.google.com/file/d/file_id_999/view');
  assert.match(result.name, /^bill_20261012_.*user_123\.jpg$/);
  assert.equal(result.folderPath, 'zalobot/bill/2026-10');
  assert.equal(permissions.length, 1);
  assert.equal(permissions[0].requestBody?.role, 'reader');
});

void test('shareFolderWithUser creates a user permission on the target folder', async () => {
  interface PermissionParams {
    fileId: string;
    requestBody: { emailAddress: string; role: string; type: string };
  }
  const permissionsCreated: PermissionParams[] = [];
  const mockDrive = {
    permissions: {
      create: (params: PermissionParams) => {
        permissionsCreated.push(params);
        return Promise.resolve({ data: { id: 'perm-999' } });
      },
    },
  };

  const service = new GoogleDriveService({
    getOAuth2Client: () => ({ credentials: { access_token: 'token' } }),
    isAuthorized: () => true,
  } as unknown as GoogleAuthService);

  Reflect.set(service, 'ensureFolderPath', () => Promise.resolve('mock-folder-id-123'));
  Reflect.set(service, 'getDriveClient', () => mockDrive);

  const res = await service.shareFolderWithUser('zalobot/g-123', 'user@gmail.com', 'reader');
  assert.equal(res.fileId, 'mock-folder-id-123');
  assert.equal(res.permissionId, 'perm-999');
  assert.equal(permissionsCreated.length, 1);
  assert.equal(permissionsCreated[0].fileId, 'mock-folder-id-123');
  assert.equal(permissionsCreated[0].requestBody.emailAddress, 'user@gmail.com');
  assert.equal(permissionsCreated[0].requestBody.role, 'reader');
  assert.equal(permissionsCreated[0].requestBody.type, 'user');
});

void test('ensureFolderPath creates each folder once for concurrent uploads of one channel', async () => {
  const folders = new Map<string, string>();
  const created: string[] = [];
  const keyOf = (name: string, parent: string) => `${parent}/${name}`;
  const queryOf = (q: string) => {
    const name = /name = '([^']+)'/.exec(q)?.[1] ?? '';
    const parent = /'([^']+)' in parents/.exec(q)?.[1] ?? '';
    return keyOf(name, parent);
  };

  const mockDrive = {
    files: {
      list: async (params: { q: string }) => {
        await new Promise((resolve) => setImmediate(resolve));
        const id = folders.get(queryOf(params.q));
        return { data: { files: id ? [{ id, name: 'x' }] : [] } };
      },
      create: async (params: { requestBody: { name: string; parents: string[] } }) => {
        await new Promise((resolve) => setImmediate(resolve));
        const key = keyOf(params.requestBody.name, params.requestBody.parents[0]);
        created.push(key);
        const id = `f${created.length}`;
        folders.set(key, id);
        return { data: { id } };
      },
    },
  };
  // One client object, as for the shared account: the caches are keyed by it.
  const client = { credentials: { access_token: 'valid_token' } };
  const mockAuthService = {
    getOAuth2Client: () => client,
    isAuthorized: () => true,
  } as unknown as GoogleAuthService;

  const service = new GoogleDriveService(mockAuthService);
  Reflect.set(service, 'getDriveClient', () => mockDrive);

  const [image, bill, imageAgain] = await Promise.all([
    service.ensureFolderPath('zalobot/g-1/image'),
    service.ensureFolderPath('zalobot/g-1/bill'),
    service.ensureFolderPath('zalobot/g-1/image'),
  ]);

  // zalobot → f1, g-1 → f2, then image and bill under f2.
  assert.deepEqual(created.sort(), ['f1/g-1', 'f2/bill', 'f2/image', 'root/zalobot']);
  assert.equal(image, imageAgain);
  assert.notEqual(image, bill);
});

void test('media uploads preserve real formats instead of renaming all photos JPG or voice BIN', async () => {
  const service = new GoogleDriveService({} as GoogleAuthService);
  const uploads: import('./google-drive.service').UploadFileOptions[] = [];
  Reflect.set(
    service,
    'uploadFile',
    (options: import('./google-drive.service').UploadFileOptions) => {
      uploads.push(options);
      return Promise.resolve({ fileId: 'f', name: options.filename });
    },
  );
  await service.uploadImage(Buffer.from('89504e470d0a1a0a', 'hex'), 'u');
  await service.uploadImage(Buffer.from('GIF89a'), 'u');
  await service.uploadDocument(Buffer.from('fff9506001600000', 'hex'), 'u');
  await service.uploadDocument(Buffer.from('%PDF-1.4'), 'u', { filename: 'Report.pdf' });
  await service.uploadDocument(Buffer.from('PK\u0003\u0004'), 'u', { filename: 'Report.xlsx' });
  await service.uploadDocument(Buffer.from('raw'), 'u', { filename: 'archive.custom' });
  assert.match(uploads[0].filename, /\.png$/);
  assert.equal(uploads[0].mimeType, 'image/png');
  assert.match(uploads[1].filename, /\.gif$/);
  assert.equal(uploads[1].mimeType, 'image/gif');
  assert.match(uploads[2].filename, /\.aac$/);
  assert.equal(uploads[2].mimeType, 'audio/aac');
  assert.equal(uploads[3].filename, 'Report.pdf');
  assert.equal(uploads[3].mimeType, 'application/pdf');
  assert.equal(
    uploads[4].mimeType,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.equal(uploads[5].filename, 'archive.custom');
  assert.equal(uploads[5].mimeType, 'application/octet-stream');
});

void test('original attachment names also honor the configured group suffix', async () => {
  const service = new GoogleDriveService({} as GoogleAuthService);
  const names: string[] = [];
  Reflect.set(service, 'uploadFile', (options: { filename: string }) => {
    names.push(options.filename);
    return Promise.resolve({ fileId: 'f', name: options.filename });
  });
  await service.uploadDocument(Buffer.from('pdf'), 'u', {
    filename: 'Hợp đồng.pdf',
    suffix: '_family',
  });
  await service.uploadImage(Buffer.from('png'), 'u', { filename: 'photo.png', suffix: '_family' });
  await service.uploadVideo(Buffer.from('mp4'), 'u', { filename: 'clip.mp4', suffix: '_family' });
  await service.uploadDocument(Buffer.from('txt'), 'u', { filename: 'README', suffix: '_family' });
  await service.uploadDocument(Buffer.from('pdf'), 'u', {
    filename: 'Hợp đồng_family.pdf',
    suffix: '_family',
  });
  assert.deepEqual(names, [
    'Hợp đồng_family.pdf',
    'photo_family.png',
    'clip_family.mp4',
    'README_family',
    'Hợp đồng_family.pdf',
  ]);
});
