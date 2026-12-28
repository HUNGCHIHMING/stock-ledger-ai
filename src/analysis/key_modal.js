import { createSharedKeyModal } from '../shared/key_settings_modal.js';
import { showToast } from './cache.js';

export function createKeyModal({ updateKeyStatusDot, refreshActiveAiView }) {
  return createSharedKeyModal({
    updateKeyStatusDot,
    refreshActiveAiView,
    showToast,
  });
}
