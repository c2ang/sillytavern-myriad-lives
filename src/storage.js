/**
 * Myriad Lives (万象众生) - Storage Engine
 * Persistent storage using IndexedDB with in-memory / localStorage fallback.
 */

const DB_NAME = 'MyriadLivesDB';
const DB_VERSION = 1;

export class StorageEngine {
  constructor() {
    this.db = null;
    this.memoryStore = {
      worlds: new Map(),
      npcs: new Map(),
      relationships: new Map(),
      memories: new Map(),
      events: new Map(),
      settings: new Map(),
    };
    this.useMemoryOnly = typeof window === 'undefined' || !window.indexedDB;
  }

  async init() {
    if (this.useMemoryOnly) {
      this._loadFromLocalStorage();
      return this;
    }

    return new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Worlds Store
        if (!db.objectStoreNames.contains('worlds')) {
          const store = db.createObjectStore('worlds', { keyPath: 'worldId' });
          store.createIndex('characterName', 'binding.characterName', { unique: false });
          store.createIndex('chatId', 'binding.chatId', { unique: false });
        }

        // NPCs Store
        if (!db.objectStoreNames.contains('npcs')) {
          const store = db.createObjectStore('npcs', { keyPath: 'npcId' });
          store.createIndex('worldId', 'worldId', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('name', 'identity.name', { unique: false });
        }

        // Relationships Store
        if (!db.objectStoreNames.contains('relationships')) {
          const store = db.createObjectStore('relationships', { keyPath: 'relationshipId' });
          store.createIndex('worldId', 'worldId', { unique: false });
          store.createIndex('npcId', 'npcId', { unique: false });
          store.createIndex('otherPartyId', 'otherParty.id', { unique: false });
        }

        // Memories Store
        if (!db.objectStoreNames.contains('memories')) {
          const store = db.createObjectStore('memories', { keyPath: 'memoryId' });
          store.createIndex('npcId', 'npcId', { unique: false });
        }

        // Events Store
        if (!db.objectStoreNames.contains('events')) {
          const store = db.createObjectStore('events', { keyPath: 'eventId' });
          store.createIndex('worldId', 'worldId', { unique: false });
          store.createIndex('timestamp', 'timestamp', { unique: false });
        }

        // Settings Store
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this);
      };

      request.onerror = (event) => {
        console.warn('[MyriadLives] IndexedDB open error, falling back to localStorage/memory:', event.target.error);
        this.useMemoryOnly = true;
        this._loadFromLocalStorage();
        resolve(this);
      };
    });
  }

  _loadFromLocalStorage() {
    if (typeof localStorage === 'undefined') return;
    try {
      const saved = localStorage.getItem('MYRIAD_LIVES_DATA');
      if (saved) {
        const parsed = JSON.parse(saved);
        for (const storeName of ['worlds', 'npcs', 'relationships', 'memories', 'events', 'settings']) {
          if (parsed[storeName] && Array.isArray(parsed[storeName])) {
            this.memoryStore[storeName] = new Map(parsed[storeName]);
          }
        }
      }
    } catch (e) {
      console.error('[MyriadLives] Error loading from localStorage:', e);
    }
  }

  _saveToLocalStorage() {
    if (typeof localStorage === 'undefined') return;
    try {
      const dump = {};
      for (const storeName of ['worlds', 'npcs', 'relationships', 'memories', 'events', 'settings']) {
        dump[storeName] = Array.from(this.memoryStore[storeName].entries());
      }
      localStorage.setItem('MYRIAD_LIVES_DATA', JSON.stringify(dump));
    } catch (e) {
      console.error('[MyriadLives] Error saving to localStorage:', e);
    }
  }

  async _tx(storeName, mode, callback) {
    if (this.useMemoryOnly || !this.db) {
      const storeMap = this.memoryStore[storeName];
      const result = await callback({
        get: async (key) => storeMap.get(key),
        getAll: async () => Array.from(storeMap.values()),
        put: async (val, key) => {
          const storeKey = key || val[this._getKeyPath(storeName)];
          storeMap.set(storeKey, JSON.parse(JSON.stringify(val)));
          this._saveToLocalStorage();
          return storeKey;
        },
        delete: async (key) => {
          storeMap.delete(key);
          this._saveToLocalStorage();
        },
      });
      return result;
    }

    return new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction([storeName], mode);
        const store = tx.objectStore(storeName);
        let res;

        tx.oncomplete = () => resolve(res);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Transaction aborted'));

        res = callback(store);
      } catch (err) {
        reject(err);
      }
    });
  }

  _getKeyPath(storeName) {
    switch (storeName) {
      case 'worlds': return 'worldId';
      case 'npcs': return 'npcId';
      case 'relationships': return 'relationshipId';
      case 'memories': return 'memoryId';
      case 'events': return 'eventId';
      case 'settings': return 'key';
      default: return 'id';
    }
  }

  // --- Worlds API ---
  async saveWorld(world) {
    world.updatedAt = new Date().toISOString();
    if (!world.createdAt) world.createdAt = world.updatedAt;
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.worlds.set(world.worldId, JSON.parse(JSON.stringify(world)));
      this._saveToLocalStorage();
      return world;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['worlds'], 'readwrite');
      tx.objectStore('worlds').put(world);
      tx.oncomplete = () => resolve(world);
      tx.onerror = () => reject(tx.error);
    });
  }

  async getWorld(worldId) {
    if (this.useMemoryOnly || !this.db) {
      return this.memoryStore.worlds.get(worldId) || null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['worlds'], 'readonly');
      const req = tx.objectStore('worlds').get(worldId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getWorldByCharacter(characterName) {
    if (!characterName) return null;
    if (this.useMemoryOnly || !this.db) {
      for (const w of this.memoryStore.worlds.values()) {
        if (w.binding && w.binding.characterName === characterName) return w;
      }
      return null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['worlds'], 'readonly');
      const index = tx.objectStore('worlds').index('characterName');
      const req = index.get(characterName);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getAllWorlds() {
    if (this.useMemoryOnly || !this.db) {
      return Array.from(this.memoryStore.worlds.values());
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['worlds'], 'readonly');
      const req = tx.objectStore('worlds').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  // --- NPCs API ---
  async saveNPC(npc) {
    npc.updatedAt = new Date().toISOString();
    if (!npc.createdAt) npc.createdAt = npc.updatedAt;
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.npcs.set(npc.npcId, JSON.parse(JSON.stringify(npc)));
      this._saveToLocalStorage();
      return npc;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['npcs'], 'readwrite');
      tx.objectStore('npcs').put(npc);
      tx.oncomplete = () => resolve(npc);
      tx.onerror = () => reject(tx.error);
    });
  }

  async getNPC(npcId) {
    if (this.useMemoryOnly || !this.db) {
      return this.memoryStore.npcs.get(npcId) || null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['npcs'], 'readonly');
      const req = tx.objectStore('npcs').get(npcId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getNPCsByWorld(worldId) {
    if (!worldId) return [];
    if (this.useMemoryOnly || !this.db) {
      return Array.from(this.memoryStore.npcs.values()).filter(n => n.worldId === worldId);
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['npcs'], 'readonly');
      const index = tx.objectStore('npcs').index('worldId');
      const req = index.getAll(worldId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async deleteNPC(npcId) {
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.npcs.delete(npcId);
      this._saveToLocalStorage();
      return true;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['npcs'], 'readwrite');
      tx.objectStore('npcs').delete(npcId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  // --- Relationships API ---
  async saveRelationship(rel) {
    rel.updatedAt = new Date().toISOString();
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.relationships.set(rel.relationshipId, JSON.parse(JSON.stringify(rel)));
      this._saveToLocalStorage();
      return rel;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['relationships'], 'readwrite');
      tx.objectStore('relationships').put(rel);
      tx.oncomplete = () => resolve(rel);
      tx.onerror = () => reject(tx.error);
    });
  }

  async getRelationship(relationshipId) {
    if (this.useMemoryOnly || !this.db) {
      return this.memoryStore.relationships.get(relationshipId) || null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['relationships'], 'readonly');
      const req = tx.objectStore('relationships').get(relationshipId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getRelationshipsByNPC(npcId) {
    if (!npcId) return [];
    if (this.useMemoryOnly || !this.db) {
      return Array.from(this.memoryStore.relationships.values()).filter(r => r.npcId === npcId);
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['relationships'], 'readonly');
      const index = tx.objectStore('relationships').index('npcId');
      const req = index.getAll(npcId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async getRelationshipBetween(npcId, otherPartyId) {
    const rels = await this.getRelationshipsByNPC(npcId);
    return rels.find(r => r.otherParty && r.otherParty.id === otherPartyId) || null;
  }

  // --- Memories API ---
  async saveMemory(mem) {
    mem.updatedAt = new Date().toISOString();
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.memories.set(mem.memoryId, JSON.parse(JSON.stringify(mem)));
      this._saveToLocalStorage();
      return mem;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['memories'], 'readwrite');
      tx.objectStore('memories').put(mem);
      tx.oncomplete = () => resolve(mem);
      tx.onerror = () => reject(tx.error);
    });
  }

  async getMemory(memoryId) {
    if (this.useMemoryOnly || !this.db) {
      return this.memoryStore.memories.get(memoryId) || null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['memories'], 'readonly');
      const req = tx.objectStore('memories').get(memoryId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getMemoryByNPC(npcId) {
    if (!npcId) return null;
    if (this.useMemoryOnly || !this.db) {
      for (const m of this.memoryStore.memories.values()) {
        if (m.npcId === npcId) return m;
      }
      return null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['memories'], 'readonly');
      const index = tx.objectStore('memories').index('npcId');
      const req = index.get(npcId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  // --- Events API ---
  async saveEvent(event) {
    if (!event.timestamp) event.timestamp = new Date().toISOString();
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.events.set(event.eventId, JSON.parse(JSON.stringify(event)));
      this._saveToLocalStorage();
      return event;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['events'], 'readwrite');
      tx.objectStore('events').put(event);
      tx.oncomplete = () => resolve(event);
      tx.onerror = () => reject(tx.error);
    });
  }

  async getEventsByWorld(worldId, limit = 50) {
    if (this.useMemoryOnly || !this.db) {
      const list = Array.from(this.memoryStore.events.values()).filter(e => e.worldId === worldId);
      list.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      return list.slice(0, limit);
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['events'], 'readonly');
      const index = tx.objectStore('events').index('worldId');
      const req = index.getAll(worldId);
      req.onsuccess = () => {
        const list = req.result || [];
        list.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        resolve(list.slice(0, limit));
      };
      req.onerror = () => reject(req.error);
    });
  }

  // --- Settings API ---
  async getSetting(key, defaultValue = null) {
    if (this.useMemoryOnly || !this.db) {
      const val = this.memoryStore.settings.get(key);
      return val !== undefined ? val.value : defaultValue;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['settings'], 'readonly');
      const req = tx.objectStore('settings').get(key);
      req.onsuccess = () => {
        if (req.result && req.result.value !== undefined) {
          resolve(req.result.value);
        } else {
          resolve(defaultValue);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  async setSetting(key, value) {
    if (this.useMemoryOnly || !this.db) {
      this.memoryStore.settings.set(key, { key, value });
      this._saveToLocalStorage();
      return value;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(['settings'], 'readwrite');
      tx.objectStore('settings').put({ key, value });
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
    });
  }

  // --- Export & Import ---
  async exportAll() {
    const data = {
      version: 1,
      exportedAt: new Date().toISOString(),
      worlds: await this.getAllWorlds(),
      npcs: [],
      relationships: [],
      memories: [],
      events: [],
    };
    if (this.useMemoryOnly || !this.db) {
      data.npcs = Array.from(this.memoryStore.npcs.values());
      data.relationships = Array.from(this.memoryStore.relationships.values());
      data.memories = Array.from(this.memoryStore.memories.values());
      data.events = Array.from(this.memoryStore.events.values());
    } else {
      const fetchStore = (storeName) => new Promise((res, rej) => {
        const tx = this.db.transaction([storeName], 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => res(req.result || []);
        req.onerror = () => rej(req.error);
      });
      data.npcs = await fetchStore('npcs');
      data.relationships = await fetchStore('relationships');
      data.memories = await fetchStore('memories');
      data.events = await fetchStore('events');
    }
    return data;
  }

  async importAll(data) {
    if (!data || typeof data !== 'object') throw new Error('Invalid import data');
    if (data.worlds && Array.isArray(data.worlds)) {
      for (const w of data.worlds) await this.saveWorld(w);
    }
    if (data.npcs && Array.isArray(data.npcs)) {
      for (const n of data.npcs) await this.saveNPC(n);
    }
    if (data.relationships && Array.isArray(data.relationships)) {
      for (const r of data.relationships) await this.saveRelationship(r);
    }
    if (data.memories && Array.isArray(data.memories)) {
      for (const m of data.memories) await this.saveMemory(m);
    }
    if (data.events && Array.isArray(data.events)) {
      for (const e of data.events) await this.saveEvent(e);
    }
    return true;
  }
}

export const storage = new StorageEngine();
