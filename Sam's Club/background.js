const DEFAULT_SETTINGS = {
  autoDetectProduct: false,
  showNotifications: true,
  confirmBeforeAdd: true
};

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('[Background] Extension installed/updated:', details.reason);
  
  if (details.reason === 'install') {
    await chrome.storage.sync.set(DEFAULT_SETTINGS);
    await chrome.storage.local.set({
      recentItems: [],
      installDate: new Date().toISOString()
    });
    console.log('[Background] Storage initialized');
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  return false;
});

console.log('[Background] Service worker ready');