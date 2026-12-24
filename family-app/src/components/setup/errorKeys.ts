import type { TranslationKey } from '@/i18n';
import { setupFailureCode } from '@/services/puckSetup';

export function bluetoothErrorKey(error: unknown): TranslationKey {
  switch (setupFailureCode(error)) {
    case 'permission':
      return 'setup.bluetoothDenied';
    case 'off':
      return 'setup.bluetoothOff';
    case 'unsupported':
      return 'setup.bluetoothUnsupported';
    case 'notFound':
      return 'setup.bluetoothNotFound';
    case 'notPaired':
      return 'setup.notPaired';
    default:
      return 'setup.bluetoothFailed';
  }
}

export function wifiErrorKey(error: unknown): TranslationKey {
  switch (setupFailureCode(error)) {
    case 'password':
      return 'setup.wifiErrorPassword';
    case 'ssid':
      return 'setup.wifiErrorNotFound';
    case 'join':
      return 'setup.wifiErrorJoin';
    case 'notPaired':
      return 'setup.notPaired';
    case 'off':
    case 'permission':
    case 'unsupported':
      return 'setup.bluetoothFailed';
    default:
      return 'setup.wifiErrorNetwork';
  }
}

export function remoteErrorKey(error: unknown): TranslationKey {
  return setupFailureCode(error) === 'timeout' ? 'setup.remoteTimeout' : 'setup.remoteFailed';
}

export function testErrorKey(): TranslationKey {
  return 'setup.testFailed';
}
