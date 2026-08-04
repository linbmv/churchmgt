import { message } from 'ant-design-vue';
import { showFailToast, showSuccessToast } from 'vant';

import { getDeviceKind } from '@/router/device';

export function notifyError(content: string): void {
  if (getDeviceKind() === 'mobile') {
    showFailToast({ message: content, duration: 2600 });
    return;
  }

  void message.error(content);
}

export function notifySuccess(content: string): void {
  if (getDeviceKind() === 'mobile') {
    showSuccessToast({ message: content, duration: 1800 });
    return;
  }

  void message.success(content);
}
