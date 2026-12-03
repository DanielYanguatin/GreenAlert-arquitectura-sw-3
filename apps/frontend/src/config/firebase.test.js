import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ initializeApp: vi.fn(), getMessaging: vi.fn() }));
vi.mock('firebase/app', () => ({ initializeApp: mocks.initializeApp, getApps: () => [] }));
vi.mock('firebase/messaging', () => ({ getMessaging: mocks.getMessaging, isSupported: async () => true }));

it('sin configuración de Firebase devuelve null y no inicializa nada', async () => {
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
  const { getFirebaseMessaging } = await import('./firebase');
  expect(await getFirebaseMessaging()).toBeNull();
  expect(mocks.initializeApp).not.toHaveBeenCalled();
});
