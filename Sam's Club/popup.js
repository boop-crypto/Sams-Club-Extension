let currentLists = [];
let recentItems = [];

document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Popup] Initializing...');
  console.log('[Popup] Hash Config Version:', HASH_CONFIG.version);
  console.log('[Popup] Hashes last updated:', HASH_CONFIG.lastUpdated);
  
  const versionSpan = document.getElementById('version');
  const aboutVersion = document.getElementById('aboutVersion');
  const hashLastUpdated = document.getElementById('hashLastUpdated');
  const hashVersionInfo = document.getElementById('hashVersionInfo');
  
  if (versionSpan) versionSpan.textContent = `v${HASH_CONFIG.version}`;
  if (aboutVersion) aboutVersion.textContent = HASH_CONFIG.version;
  if (hashLastUpdated) hashLastUpdated.textContent = HASH_CONFIG.lastUpdated;
  if (hashVersionInfo) hashVersionInfo.textContent = `Hashes: v${HASH_CONFIG.version}`;
  
  await loadSettings();
  await loadRecentItems();
  await checkLoginStatus();
  await loadLists();
  await autoDetectProductIfEnabled();
  setupEventListeners();
});

function getEffectiveHash(hashName) {
  return HASH_CONFIG[hashName];
}

function getAllEffectiveHashes() {
  return {
    getAllLists: HASH_CONFIG.getAllLists,
    createList: HASH_CONFIG.createList,
    addItem: HASH_CONFIG.addItem,
    deleteList: HASH_CONFIG.deleteList,
    getListDetails: HASH_CONFIG.getListDetails
  };
}

const SAMS_CLUB_TAB_URLS = ['https://www.samsclub.com/*', 'https://samsclub.com/*'];

function isSamsClubUrl(url) {
  try {
    const host = new URL(url || '').hostname;
    return host === 'samsclub.com' || host.endsWith('.samsclub.com');
  } catch {
    return false;
  }
}

async function getSamsClubTab() {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id && isSamsClubUrl(activeTab.url)) {
    return activeTab;
  }

  const tabs = await chrome.tabs.query({ url: SAMS_CLUB_TAB_URLS });
  if (!tabs.length) return null;

  return tabs
    .filter(tab => tab.id)
    .sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    })[0] || null;
}

async function sendMessageToSamsClubTab(message) {
  const tab = await getSamsClubTab();

  if (!tab?.id) {
    throw new Error('Open a samsclub.com tab, then try again.');
  }

  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (error) {
    const messageText = error?.message || '';
    const missingContentScript =
      messageText.includes('Receiving end does not exist') ||
      messageText.includes('Could not establish connection');

    if (!missingContentScript) {
      throw error;
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js']
    });
    await new Promise(resolve => setTimeout(resolve, 150));
    return chrome.tabs.sendMessage(tab.id, message);
  }
}

async function autoDetectProductIfEnabled() {
  const { autoDetectProduct } = await chrome.storage.sync.get(['autoDetectProduct']);
  if (!autoDetectProduct) return;
  
  try {
    const resp = await sendMessageToSamsClubTab({ action: 'detectProductId' });
    if (resp?.productId) {
      document.getElementById('productId').value = resp.productId;
      showSuccess(`Auto-detected: ${resp.productId}`);
    }
  } catch(e) {
    console.log('[Popup] Auto-detect failed:', e);
  }
}

async function loadSettings() {
  try {
    const result = await chrome.storage.sync.get(['autoDetectProduct', 'showNotifications', 'confirmBeforeAdd']);
    
    const autoDetect = document.getElementById('autoDetectProduct');
    const showNotifications = document.getElementById('showNotifications');
    const confirmBeforeAdd = document.getElementById('confirmBeforeAdd');
    
    if (autoDetect) autoDetect.checked = result.autoDetectProduct || false;
    if (showNotifications) showNotifications.checked = result.showNotifications !== false;
    if (confirmBeforeAdd) confirmBeforeAdd.checked = result.confirmBeforeAdd !== false;
  } catch (error) {
    console.error('[Popup] Failed to load settings:', error);
  }
}

async function saveSetting(key, value) {
  try {
    await chrome.storage.sync.set({ [key]: value });
  } catch (error) {
    console.error(`[Popup] Failed to save setting ${key}:`, error);
  }
}

async function loadRecentItems() {
  try {
    const { recentItems: items } = await chrome.storage.local.get(['recentItems']);
    recentItems = items || [];
    displayRecentItems();
  } catch (error) {
    console.error('[Popup] Failed to load recent items:', error);
  }
}

function displayRecentItems() {
  const container = document.getElementById('recentItems');
  if (!container) return;
  
  if (!recentItems.length) {
    container.innerHTML = '<p class="empty-message">No items added yet</p>';
    return;
  }
  
  container.innerHTML = recentItems.slice(0, 10).map(item => `
    <div class="recent-item">
      <span class="product-id">${escapeHtml(item.productId)}</span>
      <span class="quantity">×${item.quantity}</span>
      <span class="list-name">→ ${escapeHtml(item.listName)}</span>
      <span class="time">${new Date(item.timestamp).toLocaleTimeString()}</span>
    </div>
  `).join('');
}

async function addToRecentItems(productId, quantity, listName) {
  recentItems.unshift({
    productId,
    quantity,
    listName,
    timestamp: new Date().toISOString()
  });
  
  if (recentItems.length > 50) recentItems.pop();
  
  await chrome.storage.local.set({ recentItems });
  displayRecentItems();
}

async function clearRecentHistory() {
  if (!confirm('Clear all recent items history? This cannot be undone.')) return;
  
  recentItems = [];
  await chrome.storage.local.set({ recentItems });
  displayRecentItems();
  showSuccess('History cleared');
}

async function checkLoginStatus() {
  try {
    const resp = await sendMessageToSamsClubTab({ action: 'checkLogin' });
    
    if (resp?.loggedIn) {
      document.getElementById('statusText').innerText = '✅ Logged in';
      document.getElementById('statusIndicator').className = 'status-indicator online';
    } else {
      document.getElementById('statusText').innerHTML = '⚠️ Not logged in. <a href="https://www.samsclub.com" target="_blank">Login</a>';
      document.getElementById('statusIndicator').className = 'status-indicator offline';
    }
  } catch(e) {
    console.error('[Popup] Login check failed:', e);
    document.getElementById('statusText').innerText = e.message || 'Connection error';
    document.getElementById('statusIndicator').className = 'status-indicator offline';
  }
}

async function loadLists() {
  const container = document.getElementById('listsContainer');
  if (!container) return;
  
  try {
    container.innerHTML = '<p class="loading">Loading lists...</p>';
    
    const effectiveHashes = getAllEffectiveHashes();
    
    const resp = await sendMessageToSamsClubTab({
      action: 'getLists',
      hashes: effectiveHashes
    });
    
    if (resp?.lists && resp.lists.length > 0) {
      currentLists = resp.lists;
      updateListSelectors();
      displayLists();
      console.log('[Popup] Loaded', currentLists.length, 'lists');
    } else if (resp?.lists && resp.lists.length === 0) {
      container.innerHTML = '<p class="empty-message">No lists found. Create one!</p>';
      currentLists = [];
      updateListSelectors();
    } else {
      container.innerHTML = `<p class="empty-message">Error: ${resp?.error || 'Unknown error'}</p>`;
    }
  } catch(e) {
    console.error('[Popup] Load lists failed:', e);
    container.innerHTML = `<p class="empty-message">${escapeHtml(e.message || 'Failed to load lists')}</p>`;
  }
}

function updateListSelectors() {
  ['listSelect', 'bulkListSelect'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    
    const currentValue = sel.value;
    sel.innerHTML = '<option value="">Select a list...</option>';
    
    currentLists.forEach(list => {
      const opt = document.createElement('option');
      opt.value = list.id;
      opt.textContent = `${list.name} (${list.itemCount || 0} items)`;
      sel.appendChild(opt);
    });
    
    if (currentValue && currentLists.find(l => l.id === currentValue)) {
      sel.value = currentValue;
    }
  });
}

function displayLists() {
  const container = document.getElementById('listsContainer');
  if (!container) return;
  
  if (!currentLists.length) {
    container.innerHTML = '<p class="empty-message">No lists found</p>';
    return;
  }
  
  container.innerHTML = currentLists.map(list => `
    <div class="list-item">
      <div class="list-info">
        <strong>${escapeHtml(list.name)}</strong>
        <span class="list-id">${list.id.substring(0, 8)}...</span>
        <span class="item-count">${list.itemCount || 0} items</span>
      </div>
      <div class="list-actions">
        <button class="btn-small view-list" data-id="${list.id}">View</button>
        <button class="btn-small delete-list" data-id="${list.id}">Delete</button>
      </div>
    </div>
  `).join('');
  
  document.querySelectorAll('.view-list').forEach(btn => {
    btn.addEventListener('click', () => viewList(btn.dataset.id));
  });
  document.querySelectorAll('.delete-list').forEach(btn => {
    btn.addEventListener('click', () => deleteList(btn.dataset.id));
  });
}

function normalizeListName(name) {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function listNameExists(name) {
  const normalizedName = normalizeListName(name);
  return currentLists.some(list => normalizeListName(list.name) === normalizedName);
}

function showCreateListError(response, fallback = 'Create failed') {
  if (response?.existingList || response?.error === 'Existing List') {
    showError('Existing List');
  } else {
    showError(response?.error || fallback);
  }
}

async function viewList(listId) {
  const list = currentLists.find(l => l.id === listId);
  if (!list) return showError('List not found');
  
  const listUrl = `https://www.samsclub.com/lists/WL/${listId}`;
  
  try {
    await chrome.tabs.create({ url: listUrl, active: true });
    showSuccess(`Opening list: ${list.name}`);
  } catch(e) {
    showError('Could not open list: ' + e.message);
  }
}

async function deleteList(listId) {
  const list = currentLists.find(l => l.id === listId);
  if (!list || !confirm(`Delete "${list.name}"? This cannot be undone.`)) return;
  
  try {
    const effectiveHashes = getAllEffectiveHashes();
    
    const resp = await sendMessageToSamsClubTab({
      action: 'deleteList',
      hashes: effectiveHashes,
      listId
    });
    
    if (resp?.success) {
      showSuccess(`Deleted "${list.name}"`);
      await loadLists();
    } else {
      showError(resp?.error || 'Delete failed');
    }
  } catch(e) {
    showError('Delete failed: ' + e.message);
  }
}

async function addItemToList() {
  const productId = document.getElementById('productId').value.trim();
  const quantity = parseInt(document.getElementById('quantity').value || '1');
  const listId = document.getElementById('listSelect').value;
  const newListName = document.getElementById('newListName').value.trim();
  
  if (!productId) return showError('Enter product ID');
  
  let targetId = listId;
  let targetName = '';
  
  try {
    const effectiveHashes = getAllEffectiveHashes();
    
    if (newListName && !listId) {
      if (listNameExists(newListName)) {
        return showError('Existing List');
      }
      
      const resp = await sendMessageToSamsClubTab({
        action: 'createList',
        hashes: effectiveHashes,
        listName: newListName
      });
      
      if (resp?.listId) {
        targetId = resp.listId;
        targetName = newListName;
        await loadLists();
      } else {
        return showCreateListError(resp, 'Create list failed');
      }
    } else if (listId) {
      const selected = currentLists.find(l => l.id === listId);
      targetName = selected ? selected.name : 'Unknown';
    } else {
      return showError('Select or create a list');
    }
    
    const { confirmBeforeAdd } = await chrome.storage.sync.get(['confirmBeforeAdd']);
    if (confirmBeforeAdd !== false && !confirm(`Add ${quantity}x ${productId} to "${targetName}"?`)) {
      return;
    }
    
    const resp = await sendMessageToSamsClubTab({
      action: 'addItem',
      hashes: effectiveHashes,
      productId,
      quantity,
      listId: targetId,
      listName: targetName
    });
    
    if (resp?.success) {
      showSuccess(`Added ${quantity}x ${productId}`);
      await addToRecentItems(productId, quantity, targetName);
      
      document.getElementById('productId').value = '';
      document.getElementById('quantity').value = '1';
      document.getElementById('newListName').value = '';
      
      const { showNotifications } = await chrome.storage.sync.get(['showNotifications']);
      if (showNotifications !== false) {
        chrome.notifications?.create({
          type: 'basic',
          iconUrl: 'icons/icon48.png',
          title: 'Item Added',
          message: `${quantity}x ${productId} added to ${targetName}`
        });
      }
    } else {
      showError(resp?.error || 'Add failed');
    }
  } catch(e) {
    showError('Add failed: ' + e.message);
  }
}

async function bulkImport() {
  const bulkText = document.getElementById('bulkProducts').value.trim();
  const listId = document.getElementById('bulkListSelect').value;
  const progressDiv = document.getElementById('bulkProgress');
  const fill = progressDiv?.querySelector('.progress-fill');
  const statusDiv = document.getElementById('bulkStatus');
  
  if (!bulkText) return showError('Enter products');
  if (!listId) return showError('Select a list');
  
  const products = bulkText.split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))
    .map(l => {
      const parts = l.split(',');
      return { id: parts[0].trim(), qty: parseInt(parts[1]) };
    })
    .filter(p => p.id && !isNaN(p.qty) && p.qty > 0);
  
  if (!products.length) return showError('No valid products found');
  
  const selected = currentLists.find(l => l.id === listId);
  
  const { confirmBeforeAdd } = await chrome.storage.sync.get(['confirmBeforeAdd']);
  if (confirmBeforeAdd !== false && !confirm(`Add ${products.length} items to "${selected?.name}"?`)) {
    return;
  }
  
  if (progressDiv) progressDiv.style.display = 'block';
  if (statusDiv) {
    statusDiv.className = 'status-message info';
    statusDiv.textContent = 'Starting bulk import...';
    statusDiv.style.display = 'block';
  }
  
  let success = 0;
  let fail = 0;
  
  try {
    const effectiveHashes = getAllEffectiveHashes();
    
    for (let i = 0; i < products.length; i++) {
      if (fill) fill.style.width = `${((i + 1) / products.length) * 100}%`;
      if (statusDiv) statusDiv.textContent = `Processing ${i + 1}/${products.length}...`;
      
      const resp = await sendMessageToSamsClubTab({
        action: 'addItem',
        hashes: effectiveHashes,
        productId: products[i].id,
        quantity: products[i].qty,
        listId,
        listName: selected?.name
      });
      
      if (resp?.success) {
        success++;
        await addToRecentItems(products[i].id, products[i].qty, selected?.name || 'Unknown');
      } else {
        fail++;
        console.warn(`Failed to add ${products[i].id}:`, resp?.error);
      }
    }
    
    if (statusDiv) {
      statusDiv.className = `status-message ${fail === 0 ? 'success' : 'warning'}`;
      statusDiv.textContent = `Import complete: ${success} added, ${fail} failed`;
      setTimeout(() => {
        statusDiv.style.display = 'none';
      }, 5000);
    }
    
    showSuccess(`Imported ${success} items${fail > 0 ? ` (${fail} failed)` : ''}`);
    await loadLists();
  } catch(e) {
    showError('Bulk import failed: ' + e.message);
    if (statusDiv) {
      statusDiv.className = 'status-message error';
      statusDiv.textContent = `Import failed: ${e.message}`;
    }
  } finally {
    if (progressDiv) progressDiv.style.display = 'none';
  }
}

async function createNewList() {
  const name = document.getElementById('createListName').value.trim();
  if (!name) return showError('Enter list name');
  
  try {
    const effectiveHashes = getAllEffectiveHashes();

    if (listNameExists(name)) {
      return showError('Existing List');
    }
    
    const resp = await sendMessageToSamsClubTab({
      action: 'createList',
      hashes: effectiveHashes,
      listName: name
    });
    
    if (resp?.listId) {
      showSuccess(`Created "${name}"`);
      document.getElementById('createListName').value = '';
      await loadLists();
      
      if (confirm(`List "${name}" created! Open it now?`)) {
        const listUrl = `https://www.samsclub.com/lists/WL/${resp.listId}`;
        await chrome.tabs.create({ url: listUrl, active: true });
      }
    } else {
      showCreateListError(resp, 'Create failed');
    }
  } catch(e) {
    showError('Create failed: ' + e.message);
  }
}

async function detectProduct() {
  try {
    const resp = await sendMessageToSamsClubTab({ action: 'detectProductId' });
    
    if (resp?.productId) {
      document.getElementById('productId').value = resp.productId;
      showSuccess(`Detected ${resp.productId}`);
    } else {
      showError('Could not detect product ID. Make sure you\'re on a product page.');
    }
  } catch(e) {
    showError('Detection failed: ' + e.message);
  }
}

function showSuccess(msg) {
  showStatusMessage(msg, '#d4edda', '#155724');
}

function showError(msg) {
  showStatusMessage(`❌ ${msg}`, '#f8d7da', '#721c24');
}

function showStatusMessage(msg, bg, color) {
  const bar = document.getElementById('statusBar');
  const txt = document.getElementById('statusText');
  
  if (bar) bar.style.backgroundColor = bg;
  if (txt) {
    txt.innerHTML = msg;
    txt.style.color = color;
  }
  
  setTimeout(() => {
    if (bar) bar.style.backgroundColor = '';
    if (txt) checkLoginStatus();
  }, 3000);
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function setupEventListeners() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      
      btn.classList.add('active');
      document.getElementById(`${btn.dataset.tab}-tab`).classList.add('active');
    });
  });
  
  document.getElementById('addItemBtn')?.addEventListener('click', addItemToList);
  document.getElementById('detectProductBtn')?.addEventListener('click', detectProduct);
  document.getElementById('refreshListsBtn')?.addEventListener('click', loadLists);
  document.getElementById('createListBtn')?.addEventListener('click', createNewList);
  document.getElementById('bulkImportBtn')?.addEventListener('click', bulkImport);
  
  document.getElementById('autoDetectProduct')?.addEventListener('change', (e) => saveSetting('autoDetectProduct', e.target.checked));
  document.getElementById('showNotifications')?.addEventListener('change', (e) => saveSetting('showNotifications', e.target.checked));
  document.getElementById('confirmBeforeAdd')?.addEventListener('change', (e) => saveSetting('confirmBeforeAdd', e.target.checked));
  document.getElementById('clearHistoryBtn')?.addEventListener('click', clearRecentHistory);
}