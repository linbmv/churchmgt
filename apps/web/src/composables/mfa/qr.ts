import qrcode from '@/composables/meetings/qrcode-generator.js';

interface DataUrlQrCode {
  addData(data: string, mode?: 'Byte'): void;
  createDataURL(cellSize?: number, margin?: number): string;
  make(): void;
}

export function createMfaQrCodeDataUrl(otpauthUrl: string): string {
  if (!otpauthUrl.startsWith('otpauth://')) {
    throw new Error('Invalid authenticator URI');
  }

  const code = qrcode(0, 'M') as unknown as DataUrlQrCode;
  code.addData(otpauthUrl, 'Byte');
  code.make();
  return code.createDataURL(6, 24);
}
