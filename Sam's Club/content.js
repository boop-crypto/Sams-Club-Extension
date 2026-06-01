let HASH_CONFIG = window.HASH_CONFIG || {};

if (!HASH_CONFIG.getAllLists) {
  console.warn('[Content] Config not loaded, waiting...');
}

const CONFIRMED_DELETE_HASH = "fd731d4db1e57e3ccd7638bbe5a0a2293ccf04482dd7eb2ccfeebf2648bb2125";
const TEST_PRODUCT_ID = '980098216';
const TEST_LIST_PREFIX = 'Hash Test';
const NONEXISTENT_TEST_LIST_ID = '00000000-0000-0000-0000-000000000000';
const testListsCreated = new Set();

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Content] Message received:', request.action);
  
  switch (request.action) {
    case 'checkLogin':
      checkLogin(sendResponse);
      break;
    case 'getLists':
      getLists(request.hashes, sendResponse);
      break;
    case 'deleteList':
      deleteList(request.hashes, request.listId, sendResponse);
      break;
    case 'createList':
      createList(request.hashes, request.listName, sendResponse);
      break;
    case 'addItem':
      addItem(request.hashes, request.productId, request.quantity, request.listId, request.listName, sendResponse);
      break;
    case 'detectProductId':
      detectProductId(sendResponse);
      break;
    default:
      sendResponse({ error: 'Unknown action' });
  }
  
  return true;
});

async function getLists(hashes, sendResponse) {
  try {
    if (!hashes?.getAllLists) {
      return sendResponse({ lists: [], error: 'Missing getAllLists hash' });
    }
    
    const response = await graphqlRequest('getAllLists', hashes.getAllLists, 'query', { input: {} });
    
    console.log('[Content] getAllLists response:', JSON.stringify(response, null, 2));
    
    let lists = [];
    
    if (response?.data?.shoppingListsExtended?.lists) {
      lists = response.data.shoppingListsExtended.lists;
    } else if (response?.data?.lists) {
      lists = response.data.lists;
    } else if (response?.lists) {
      lists = response.lists;
    } else if (response?.data?.shoppingLists) {
      lists = response.data.shoppingLists;
    } else if (response?.data?.getAllLists?.lists) {
      lists = response.data.getAllLists.lists;
    }
    
    const formatted = lists.map(list => {
      let itemCount = 0;
      
      if (list.items && Array.isArray(list.items)) {
        itemCount = list.items.length;
      } else if (list.listItems && Array.isArray(list.listItems)) {
        itemCount = list.listItems.length;
      } else if (typeof list.itemCount === 'number') {
        itemCount = list.itemCount;
      } else if (typeof list.totalItems === 'number') {
        itemCount = list.totalItems;
      } else if (typeof list.productCount === 'number') {
        itemCount = list.productCount;
      } else if (typeof list.lineItemCount === 'number') {
        itemCount = list.lineItemCount;
      } else if (list.itemsCount !== undefined) {
        itemCount = list.itemsCount;
      } else if (list.count !== undefined) {
        itemCount = list.count;
      }
      
      console.log(`[Content] List "${list.name}" has ${itemCount} items`);
      
      return {
        id: list.id,
        name: list.name,
        itemCount: itemCount
      };
    });
    
    sendResponse({ lists: formatted });
  } catch (error) {
    console.error('[Content] getLists error:', error);
    sendResponse({ lists: [], error: error.message });
  }
}

async function deleteList(hashes, listId, sendResponse) {
  let deleteHash = hashes?.deleteList || CONFIRMED_DELETE_HASH;
  
  if (!listId) {
    return sendResponse({ success: false, error: 'No list ID' });
  }
  
  try {
    await graphqlRequest('deleteList', deleteHash, 'mutation', { input: { listId } });
    testListsCreated.delete(listId);
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

async function createList(hashes, listName, sendResponse) {
  try {
    if (!hashes?.createList) {
      return sendResponse({ error: 'Missing createList hash' });
    }
    
    const response = await graphqlRequest('createList', hashes.createList, 'mutation', { 
      input: { name: listName } 
    });
    
    let listId = null;
    if (response?.data?.createListExtended?.lists?.length > 0) {
      listId = response.data.createListExtended.lists[0].id;
    } else if (response?.data?.createList?.list?.id) {
      listId = response.data.createList.list.id;
    } else if (response?.data?.shoppingList?.id) {
      listId = response.data.shoppingList.id;
    }
    
    if (listName.startsWith(TEST_LIST_PREFIX)) {
      testListsCreated.add(listId);
    }
    
    sendResponse({ listId });
  } catch (error) {
    if (error.message.includes('already') || error.message.includes('Existing List')) {
      return sendResponse({ error: 'Existing List', existingList: true });
    }
    sendResponse({ error: error.message });
  }
}

async function addItem(hashes, productId, quantity, listId, listName, sendResponse) {
  try {
    if (!hashes?.addItem) {
      return sendResponse({ error: 'Missing addItem hash' });
    }
    
    await graphqlRequest('addItemToListLite', hashes.addItem, 'mutation', {
      input: { 
        items: [{ usItemId: productId, quantity, itemType: 'REGULAR' }], 
        listId 
      },
      name: listName, 
      type: 'WL', 
      ownerName: '', 
      showPrimary: false, 
      maxItemsReached: false, 
      enablePromotionMessages: true
    });
    
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function graphqlRequest(operation, hash, kind, variables) {
  const trace = generateTraceId();
  const auth = getCookie('authToken');
  
  const headers = {
    'accept': 'application/json',
    'content-type': 'application/json',
    'tenant-id': 'gj9b60',
    'x-o-bu': 'SAMS-US',
    'x-o-ccm': 'server',
    'x-o-mart': 'B2C',
    'x-o-platform': 'rweb',
    'x-o-segment': 'oaoh',
    'x-apollo-operation-name': operation,
    'x-o-gql-query': `${kind} ${operation}`,
    'wm_mp': 'true',
    'wm_page_url': location.href,
    'wm-client-traceid': trace,
    'traceparent': `00-${trace}-${generateTraceId(16)}-00`,
    ...(auth && { authorization: decodeURIComponent(auth) })
  };
  
  const encodedVariables = encodeURIComponent(JSON.stringify({ variables }));
  const urlWithParams = `/orchestra/lists/graphql/${operation}/${hash}?variables=${encodedVariables}`;
  
  try {
    const res = await fetch(urlWithParams, { 
      method: 'POST', 
      credentials: 'include', 
      headers 
    });
    
    if (res.ok) {
      const data = await res.json();
      if (!data.errors) return data;
      console.warn('[Content] GraphQL errors:', data.errors);
      return data;
    }
  } catch(e) {
    console.log('[Content] URL param request failed, trying standard:', e.message);
  }
  
  const res = await fetch(`/orchestra/lists/graphql/${operation}/${hash}`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ variables })
  });
  
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  }
  
  const data = await res.json();
  
  if (data.errors) {
    throw new Error(data.errors[0]?.message || 'GraphQL error');
  }
  
  return data;
}

function detectProductId(sendResponse) {
  let productId = null;
  
  const urlMatch = location.pathname.match(/\/(\d{10,15})(?:\/|\?|$)/);
  if (urlMatch) productId = urlMatch[1];
  
  if (!productId) {
    const meta = document.querySelector('meta[property="product:retailer_item_id"]');
    if (meta) productId = meta.getAttribute('content');
  }
  
  if (!productId) {
    const el = document.querySelector('[data-product-id]');
    if (el) productId = el.getAttribute('data-product-id');
  }
  
  if (!productId) {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        if (data.sku) {
          productId = data.sku;
          break;
        }
        if (data.product && data.product.sku) {
          productId = data.product.sku;
          break;
        }
      } catch(e) {}
    }
  }
  
  sendResponse({ productId });
}

function checkLogin(sendResponse) {
  sendResponse({ loggedIn: !!getCookie('authToken') });
}

function getCookie(name) {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(';').shift();
  return null;
}

function generateTraceId(length = 32) {
  return [...crypto.getRandomValues(new Uint8Array(length / 2))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

console.log('[Content] Consumer Extension loaded');