const HASH_CONFIG = {
  version: "2.1.0",
  lastUpdated: "2026-06-01",
  
  getAllLists: "37c91d8075164019b19b5aaea2e45f241e901391e1ea36acfeaa65f243ed1d9a",
  createList: "61335f2e2e6087cbf27754ada4d87d6fb95cdc21b27338a86de3eee315677cf7",
  addItem: "9ba1253e682b673b597549601a886e80538592e8035f3e182ddb294b66342da5",
  deleteList: "fd731d4db1e57e3ccd7638bbe5a0a2293ccf04482dd7eb2ccfeebf2648bb2125",
  getListDetails: "d03f173315b11851b49aef1440f9f4df689afa49fb7853661bfe27529621a478"
};

if (typeof window !== 'undefined') {
  window.HASH_CONFIG = HASH_CONFIG;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HASH_CONFIG;
}