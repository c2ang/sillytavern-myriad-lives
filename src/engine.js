/**
 * Myriad Lives (万象众生) - LLM Orchestration & Generation Engine
 * Handles world extraction, 3-stage causal NPC generation, diversity checks, and live turn evolution.
 */

import { PROMPTS } from './prompts.js';
import { Validator } from './validator.js';
import { DiversityAnalyzer } from './diversity.js';
import { storage } from './storage.js';

export class GenerationEngine {
  constructor(options = {}) {
    this.storage = options.storage || storage;
    this.customLLMCaller = options.customLLMCaller || null;
  }

  /**
   * Helper: invoke SillyTavern LLM API or custom caller
   */
  async callLLM(prompt, options = {}) {
    if (this.customLLMCaller) {
      return this.customLLMCaller(prompt, options);
    }

    if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
      const context = SillyTavern.getContext();
      const systemPrompt = options.systemPrompt || '你是一个专业的数据结构化提取与分析助手。必须严格输出符合要求的纯 JSON 对象，绝不要输出任何聊天对话、角色状态栏或扮演文本。';

      // 1. 首选：使用 generateRaw 进行独立提示词生成（不带入角色卡的系统人设、越狱与聊天历史干扰）
      if (typeof context.generateRaw === 'function') {
        try {
          const res = await context.generateRaw(prompt, systemPrompt, true, true);
          if (res) return typeof res === 'string' ? res : (res.text || JSON.stringify(res));
        } catch (e) {
          console.warn('[MyriadLives] generateRaw 调用失败，降级尝试 generateQuietPrompt:', e);
        }
      }

      // 2. 次选：generateQuietPrompt 降级
      if (typeof context.generateQuietPrompt === 'function') {
        try {
          const res = await context.generateQuietPrompt(prompt, false, false);
          if (res) return typeof res === 'string' ? res : (res.text || JSON.stringify(res));
        } catch (e) {
          console.warn('[MyriadLives] generateQuietPrompt 调用失败:', e);
        }
      }
    }

    throw new Error('未检测到可用的酒馆大模型调用接口 (generateRaw / generateQuietPrompt)。请确认酒馆已连接API。');
  }

  /**
   * Clean and parse JSON from LLM output safely
   */
  parseJSON(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      throw new Error('LLM 返回内容为空');
    }

    const text = rawText.trim();
    let jsonString = null;

    // 1. 优先提取明确标记为 ```json ... ``` 的代码块
    const jsonBlockMatches = [...text.matchAll(/```json\s*([\s\S]*?)\s*```/gi)];
    for (const match of jsonBlockMatches) {
      const content = match[1].trim();
      if (content.startsWith('{') || content.startsWith('[')) {
        jsonString = content;
        break;
      }
    }

    // 2. 检查普通代码块 ``` ... ```，但必须确保内容真正以 { 或 [ 开头（排除角色的状态栏 - 状态 等非JSON块）
    if (!jsonString) {
      const genericBlockMatches = [...text.matchAll(/```\s*([\s\S]*?)\s*```/g)];
      for (const match of genericBlockMatches) {
        const content = match[1].trim();
        if ((content.startsWith('{') && content.endsWith('}')) || (content.startsWith('[') && content.endsWith(']'))) {
          jsonString = content;
          break;
        }
      }
    }

    // 3. 扫描全文中最外层的 { ... } 或 [ ... ] 结构（跳过任何 markdown 前缀或状态栏）
    if (!jsonString) {
      const firstCurly = text.indexOf('{');
      const firstSquare = text.indexOf('[');
      let startIdx = -1;
      let endChar = '';

      if (firstCurly !== -1 && (firstSquare === -1 || firstCurly < firstSquare)) {
        startIdx = firstCurly;
        endChar = '}';
      } else if (firstSquare !== -1) {
        startIdx = firstSquare;
        endChar = ']';
      }

      if (startIdx !== -1) {
        const lastIdx = text.lastIndexOf(endChar);
        if (lastIdx > startIdx) {
          jsonString = text.substring(startIdx, lastIdx + 1);
        }
      }
    }

    if (!jsonString) {
      throw new Error(`模型未输出有效的 JSON 数据结构 (未找到以 { 或 [ 包裹的合法数据)。\n模型实际输出片段: ${text.substring(0, 150)}...`);
    }

    // 尝试标准 JSON.parse
    try {
      return JSON.parse(jsonString);
    } catch (e) {
      // 容错修复：移除对象/数组末尾多余逗号，修复未转义换行符
      let cleaned = jsonString.replace(/,\s*([\]}])/g, '$1');
      cleaned = cleaned.replace(/[\u0000-\u001F]+/g, (match) => {
        if (match.includes('\n') || match.includes('\r')) return '\\n';
        return '';
      });

      try {
        return JSON.parse(cleaned);
      } catch (e2) {
        throw new Error(`JSON 解析失败: ${e2.message}\n原始待解析文本片段: ${jsonString.substring(0, 120)}...`);
      }
    }
  }

  /**
   * Extract or update World Profile from character card and worldbook
   */
  async extractWorldProfile({ characterName, description, personality, scenario, worldbookContent, chatContext }) {
    const prompt = PROMPTS.extractWorld({
      characterName,
      description,
      personality,
      scenario,
      worldbookContent,
      chatContext,
    });

    const raw = await this.callLLM(prompt);
    const parsed = this.parseJSON(raw);

    const worldId = `world_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const worldProfile = {
      schemaVersion: 1,
      worldId,
      binding: {
        chatId: null,
        characterId: null,
        characterName: characterName || '主角色',
        worldbookIds: [],
      },
      overview: parsed.overview || {
        title: `${characterName}的世界`,
        genre: ['通用'],
        era: '未知',
        summary: '从角色设定自动提取的世界观',
      },
      sections: parsed.sections || {},
      facts: (parsed.facts || []).map((f, idx) => ({
        factId: f.factId || `fact_${idx + 1}`,
        category: f.category || 'general',
        content: f.content || '',
        confidence: f.confidence || 'confirmed',
        source: {
          type: 'character_card',
          sourceId: characterName,
          title: characterName,
        },
        lockedByUser: false,
        updatedAt: new Date().toISOString(),
      })),
      conflicts: [],
      userNotes: [],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const val = Validator.validateWorld(worldProfile);
    if (!val.valid) {
      throw new Error(`世界观档案结构校验未通过: ${val.errors.join('; ')}`);
    }

    await this.storage.saveWorld(worldProfile);
    return worldProfile;
  }

  /**
   * Stage 1: Generate 3 NPC concept candidates
   */
  async generateCandidates(worldId, userRequirements = '') {
    const world = await this.storage.getWorld(worldId);
    if (!world) throw new Error(`未找到世界观 [${worldId}]`);

    const existingNPCs = await this.storage.getNPCsByWorld(worldId);
    const existingSummary = existingNPCs.map(n => `- ${n.identity.name} (${n.identity.occupation}): ${n.personality.traits?.join(',')}`).join('\n');

    const prompt = PROMPTS.generateCandidates({
      world,
      existingNPCsSummary: existingSummary,
      userRequirements,
    });

    const raw = await this.callLLM(prompt);
    const parsed = this.parseJSON(raw);
    const candidates = parsed.candidates || (Array.isArray(parsed) ? parsed : []);

    // Enforce adult female constraint on candidates
    for (const c of candidates) {
      c.gender = 'female';
      if (!c.age) c.age = { value: 22, adultConfirmed: true, notes: '成年' };
      c.age.adultConfirmed = true;
      if (typeof c.age.value === 'number' && c.age.value < 18) {
        c.age.value = 18;
      }
    }

    return candidates;
  }

  /**
   * Stage 2: Deep Causal Full NPC Generation
   */
  async generateFullNPC(worldId, candidate, options = {}) {
    const world = await this.storage.getWorld(worldId);
    if (!world) throw new Error(`未找到世界观 [${worldId}]`);

    const existingNPCs = await this.storage.getNPCsByWorld(worldId);
    let diversityFeedback = options.diversityFeedback || '';

    const maxRetries = 2;
    let lastError = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const prompt = PROMPTS.generateFullNPC({
        candidate,
        world,
        existingNPCs,
        diversityFeedback,
      });

      const raw = await this.callLLM(prompt);
      const parsed = this.parseJSON(raw);

      const npcId = `npc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const npcProfile = {
        schemaVersion: 1,
        npcId,
        worldId,
        status: 'ready',
        ...parsed,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastSeenAt: null,
      };

      // Hard safety and compliance enforcement
      if (!npcProfile.identity) npcProfile.identity = {};
      npcProfile.identity.gender = 'female'; // Absolute female constraint
      if (!npcProfile.identity.age) {
        npcProfile.identity.age = { value: candidate.age?.value || 22, adultConfirmed: true, notes: '已成年' };
      }
      npcProfile.identity.age.adultConfirmed = true;
      if (typeof npcProfile.identity.age.value === 'number' && npcProfile.identity.age.value < 18) {
        npcProfile.identity.age.value = 18;
      }

      // Validate against schema
      const val = Validator.validateNPC(npcProfile);
      if (!val.valid) {
        lastError = new Error(`NPC 生成因果校验失败: ${val.errors.join('; ')}`);
        continue;
      }

      // Check anti-homogenization
      const divReport = DiversityAnalyzer.analyzeAgainstPool(npcProfile, existingNPCs, 0.70);
      if (!divReport.passed && attempt < maxRetries) {
        diversityFeedback = `【检测到角色雷同性过高】\n${divReport.suggestions.join('\n')}\n请重新设计其心理防御机制、口吻与核心动机以区别于现有角色。`;
        continue;
      }

      // Calculate fingerprint
      npcProfile.similarityFingerprint = DiversityAnalyzer.extractFingerprint(npcProfile);

      await this.storage.saveNPC(npcProfile);
      return {
        npc: npcProfile,
        diversityReport: divReport,
      };
    }

    throw lastError || new Error('NPC 生成未能通过完整性校验');
  }

  /**
   * Stage 3: Initialize Relationship and Memory
   */
  async initRelationshipAndMemory(npcId, userName = '用户', initialScenario = '') {
    const npc = await this.storage.getNPC(npcId);
    if (!npc) throw new Error(`未找到 NPC [${npcId}]`);

    const prompt = PROMPTS.initRelationshipAndMemory({
      npc,
      userName,
      initialMeetingScenario: initialScenario,
    });

    const raw = await this.callLLM(prompt);
    const parsed = this.parseJSON(raw);

    const relId = `rel_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const relationshipProfile = {
      schemaVersion: 1,
      relationshipId: relId,
      worldId: npc.worldId,
      npcId: npc.npcId,
      otherParty: {
        type: 'user',
        id: 'user_main',
        name: userName,
      },
      dimensions: {
        affection: parsed.relationship?.dimensions?.affection ?? 30,
        trust: parsed.relationship?.dimensions?.trust ?? 20,
        respect: parsed.relationship?.dimensions?.respect ?? 35,
        wariness: parsed.relationship?.dimensions?.wariness ?? 65,
        security: parsed.relationship?.dimensions?.security ?? 30,
        emotionalDependence: parsed.relationship?.dimensions?.emotionalDependence ?? 5,
        possessiveness: parsed.relationship?.dimensions?.possessiveness ?? 0,
        intimacyWillingness: parsed.relationship?.dimensions?.intimacyWillingness ?? 15,
        exclusivity: parsed.relationship?.dimensions?.exclusivity ?? 0,
      },
      relationshipLabel: parsed.relationship?.relationshipLabel || '初相识/保持警惕',
      history: [
        {
          timestamp: new Date().toISOString(),
          reason: parsed.relationship?.reason || '初次相遇建立关系档案',
          dimensionChanges: parsed.relationship?.dimensions || {},
        },
      ],
      lastChangeReason: parsed.relationship?.reason || '初识建立',
      updatedAt: new Date().toISOString(),
    };

    const memId = `memory_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const memoryProfile = {
      schemaVersion: 1,
      memoryId: memId,
      npcId: npc.npcId,
      longTerm: [],
      midTerm: [],
      shortTerm: (parsed.memory?.shortTerm || []).map((m, i) => ({
        memoryId: `m_init_${i}`,
        content: m.content || '',
        importance: m.importance || 50,
        createdAt: new Date().toISOString(),
      })),
      summary: parsed.memory?.summary || `初识 ${userName}，正在观察。`,
      lastConsolidatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await this.storage.saveRelationship(relationshipProfile);
    await this.storage.saveMemory(memoryProfile);

    // Update NPC link
    npc.relationshipIds = [relId];
    npc.memoryId = memId;
    await this.storage.saveNPC(npc);

    return {
      relationship: relationshipProfile,
      memory: memoryProfile,
    };
  }

  /**
   * Process dialogue turn: event extraction & relationship evolution
   */
  async processTurnEvolution(worldId, recentMessages, userName = '用户') {
    const allNPCs = await this.storage.getNPCsByWorld(worldId);
    if (allNPCs.length === 0) return null;

    // Filter active NPCs (status == 'ready' or 'introduced')
    const activeNPCs = allNPCs.filter(n => n.status === 'ready' || n.status === 'introduced');
    if (activeNPCs.length === 0) return null;

    const prompt = PROMPTS.evaluateChatTurn({
      npcList: activeNPCs,
      recentMessages,
      userName,
    });

    const raw = await this.callLLM(prompt);
    const parsed = this.parseJSON(raw);

    const results = {
      events: [],
      relationshipUpdates: [],
      memoryUpdates: [],
    };

    // 1. Process Events
    if (Array.isArray(parsed.events)) {
      for (const ev of parsed.events) {
        const eventId = `event_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const worldEvent = {
          schemaVersion: 1,
          eventId,
          worldId,
          eventType: ev.eventType || 'dialogue',
          title: ev.title || '剧情互动事件',
          description: ev.description || '',
          participants: ev.participants || [],
          location: ev.location || '当前场景',
          timestamp: new Date().toISOString(),
          factsEstablished: ev.factsEstablished || [],
          relationshipImpacts: [],
          memoryImpacts: [],
          confidence: 'confirmed',
        };
        await this.storage.saveEvent(worldEvent);
        results.events.push(worldEvent);
      }
    }

    // 2. Process Relationship Updates
    if (Array.isArray(parsed.relationshipUpdates)) {
      for (const up of parsed.relationshipUpdates) {
        const rel = await this.storage.getRelationshipBetween(up.npcId, 'user_main');
        if (rel) {
          const delta = up.delta || {};
          const changes = {};
          for (const [dim, val] of Object.entries(delta)) {
            if (rel.dimensions[dim] !== undefined && typeof val === 'number') {
              const oldVal = rel.dimensions[dim];
              const newVal = Math.max(0, Math.min(100, oldVal + val));
              rel.dimensions[dim] = newVal;
              changes[dim] = { old: oldVal, new: newVal, delta: val };
            }
          }
          if (up.newLabel) rel.relationshipLabel = up.newLabel;
          rel.lastChangeReason = up.reason || '对话发展';
          rel.history.push({
            timestamp: new Date().toISOString(),
            reason: up.reason || '对话发展',
            dimensionChanges: delta,
          });
          await this.storage.saveRelationship(rel);
          results.relationshipUpdates.push({ npcId: up.npcId, changes, reason: up.reason });
        }
      }
    }

    // 3. Process Memory Updates
    if (Array.isArray(parsed.memoryUpdates)) {
      for (const mem of parsed.memoryUpdates) {
        const memProfile = await this.storage.getMemoryByNPC(mem.npcId);
        if (memProfile) {
          const newEntry = {
            memoryId: `mem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            content: mem.content,
            importance: mem.importance || 50,
            createdAt: new Date().toISOString(),
          };
          if (mem.level === 'longTerm') {
            memProfile.longTerm.push(newEntry);
          } else if (mem.level === 'midTerm') {
            memProfile.midTerm.push(newEntry);
          } else {
            memProfile.shortTerm.push(newEntry);
          }
          await this.storage.saveMemory(memProfile);
          results.memoryUpdates.push(newEntry);
        }
      }
    }

    return results;
  }

  /**
   * Build dynamic prompt injection for active characters
   */
  async buildContextInjection(worldId, activeNpcIds = []) {
    const world = await this.storage.getWorld(worldId);
    const allNPCs = await this.storage.getNPCsByWorld(worldId);
    const targetNPCs = activeNpcIds.length > 0
      ? allNPCs.filter(n => activeNpcIds.includes(n.npcId))
      : allNPCs.filter(n => n.status === 'ready' || n.status === 'introduced');

    if (targetNPCs.length === 0) return '';

    const relationships = [];
    for (const n of targetNPCs) {
      const r = await this.storage.getRelationshipBetween(n.npcId, 'user_main');
      if (r) relationships.push(r);
    }

    return PROMPTS.buildInjection({
      activeNPCs: targetNPCs,
      relationships,
      activeWorld: world,
    });
  }
}
