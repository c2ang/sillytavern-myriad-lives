/**
 * Myriad Lives (万象众生) - LLM Orchestration & Generation Engine
 * Handles world extraction, 3-stage causal NPC generation, diversity checks, and live turn evolution.
 */

import { PROMPTS } from './prompts.js';
import { Validator } from './validator.js';
import { DiversityAnalyzer } from './diversity.js';
import { storage } from './storage.js';
import {
  buildJailbreakMessages,
  repairTruncatedJSON,
  getDefaultJailbreakConfig,
} from './jailbreak.js';

export class GenerationEngine {
  constructor(options = {}) {
    this.storage = options.storage || storage;
    this.customLLMCaller = options.customLLMCaller || null;
  }

  /**
   * Helper: extract text content from OpenAI/Claude/Gemini backend response
   */
  extractTextFromBackendData(data) {
    if (!data) return '';
    if (typeof data === 'string') return data;
    if (typeof data.content === 'string') return data.content;
    if (typeof data.text === 'string') return data.text;
    const msg = data?.choices?.[0]?.message;
    if (msg) {
      if (typeof msg.content === 'string' && msg.content.trim()) {
        return msg.content;
      }
      if (Array.isArray(msg.content)) {
        const joined = msg.content.map(part => (typeof part === 'string' ? part : (part?.text || ''))).join('');
        if (joined.trim()) return joined;
      }
      // Fallback: if preset forced a tool call with JSON arguments or payload
      if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
        const arg = msg.tool_calls[0]?.function?.arguments;
        if (typeof arg === 'string' && arg.trim()) return arg;
      }
    }
    return '';
  }

  /**
   * Helper: clean chat-completion generateData payload to remove character card,
   * preset custom_include_body, and forced tool_choice/tools contamination.
   */
  sanitizeGeneratePayload(payload, messages, options = {}) {
    if (!payload || typeof payload !== 'object') return payload;
    const UNSAFE_KEYS = [
      'custom_include_body',
      'custom_exclude_body',
      'custom_include_headers',
      'assistant_prefill',
      'assistant_impersonation',
      'continue_prefill',
      'stop',
      'logit_bias',
      'user_name',
      'char_name',
      'group_names',
      'tools',
      'tool_choice',
      'functions',
      'function_call',
      'json_schema',
    ];
    for (const key of UNSAFE_KEYS) {
      delete payload[key];
    }
    payload.custom_prompt_post_processing = '';
    payload.enable_web_search = false;
    payload.request_images = false;
    payload.enable_function_calling = false;

    // Token limit & temperature anti-truncation protection
    const maxTokens = (typeof options.maxTokens === 'number' && options.maxTokens > 0)
      ? options.maxTokens
      : (payload.max_tokens && payload.max_tokens >= 2048 ? payload.max_tokens : 4096);
    payload.max_tokens = maxTokens;
    payload.response_length = maxTokens;

    if (typeof options.temperature === 'number') {
      payload.temperature = options.temperature;
    }

    if (Array.isArray(messages) && messages.length > 0) {
      payload.messages = messages.map(m => ({ role: m.role, content: String(m.content || '') }));
    }
    return payload;
  }

  /**
   * Helper: invoke SillyTavern LLM API or custom caller with strict prompt isolation & jailbreak
   */
  async callLLM(prompt, options = {}) {
    if (this.customLLMCaller) {
      return this.customLLMCaller(prompt, options);
    }

    // Retrieve Jailbreak configuration from options or persistent storage
    let jbConfig = options.jailbreakConfig;
    if (!jbConfig && this.storage?.getSetting) {
      try {
        jbConfig = await this.storage.getSetting('ml_jailbreak_config');
      } catch (_e) { /* ignore */ }
    }
    if (!jbConfig) {
      jbConfig = getDefaultJailbreakConfig();
    }

    const taskType = options.taskType || '数据提取与生成';
    const cleanMessages = buildJailbreakMessages(taskType, prompt, jbConfig);
    const maxTokens = options.maxTokens || jbConfig.maxTokens || 4096;
    const temperature = options.temperature !== undefined ? options.temperature : (jbConfig.temperature || 0.7);
    const callOpts = { ...options, maxTokens, temperature };

    if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
      const context = SillyTavern.getContext();
      const systemPrompt = cleanMessages.find(m => m.role === 'system')?.content
        || '你是一个专业的数据结构化提取与分析助手。必须严格输出符合要求的纯 JSON 对象（以 { 开头，以 } 结尾），严禁输出任何角色扮演正文、状态栏（如 [角色状态]）或无关解释。';

      // 1. 首选：针对 chat-completions (openai/claude/custom 等主流后端) 直接构造干净的后端请求
      // 彻底绕过角色卡人设、聊天历史以及预设中的 custom_include_body / dispatch_stream_payload 工具劫持
      if (!context.mainApi || context.mainApi === 'openai') {
        try {
          const main = await import('/scripts/openai.js');
          if (main && typeof main.createGenerationParameters === 'function' && main.oai_settings) {
            const model = typeof main.getChatCompletionModel === 'function'
              ? main.getChatCompletionModel(main.oai_settings)
              : undefined;
            const result = await main.createGenerationParameters(main.oai_settings, model, 'quiet', cleanMessages);
            const payload = this.sanitizeGeneratePayload({ ...(result?.generate_data || {}) }, cleanMessages, callOpts);
            payload.stream = false;

            const headers = typeof context.getRequestHeaders === 'function'
              ? context.getRequestHeaders()
              : { 'Content-Type': 'application/json' };

            const response = await fetch('/api/backends/chat-completions/generate', {
              method: 'POST',
              headers,
              body: JSON.stringify(payload),
            });

            if (response.ok) {
              const data = await response.json();
              if (!data?.error) {
                const text = this.extractTextFromBackendData(data);
                if (text && text.trim()) {
                  return text;
                }
              }
            }
          }
        } catch (e) {
          console.warn('[MyriadLives] 独立后端直连调用失败，尝试 generateRaw 隔离调用:', e);
        }
      }

      // 2. 次选：使用正确对象签名的 context.generateRaw({ prompt: cleanMessages }) 并挂载临时拦截器清洗参数
      if (typeof context.generateRaw === 'function') {
        let interceptor = null;
        const eventType = context.eventTypes?.CHAT_COMPLETION_SETTINGS_READY;
        if (eventType && context.eventSource?.on) {
          interceptor = (generateData) => {
            this.sanitizeGeneratePayload(generateData, cleanMessages, callOpts);
          };
          context.eventSource.on(eventType, interceptor);
        }
        try {
          const res = await context.generateRaw({
            prompt: cleanMessages,
            systemPrompt,
            instructOverride: true,
            quietToLoud: false,
          });
          if (res) {
            const text = typeof res === 'string' ? res : (res.text || JSON.stringify(res));
            if (text && text.trim()) return text;
          }
        } catch (e) {
          console.warn('[MyriadLives] generateRaw({ prompt }) 调用失败，降级尝试 generateQuietPrompt:', e);
        } finally {
          if (interceptor && eventType) {
            context.eventSource?.removeListener?.(eventType, interceptor);
            context.eventSource?.off?.(eventType, interceptor);
          }
        }
      }

      // 3. 兜底：generateQuietPrompt 降级（同样挂载一次性参数净化拦截器）
      if (typeof context.generateQuietPrompt === 'function') {
        let interceptor = null;
        const eventType = context.eventTypes?.CHAT_COMPLETION_SETTINGS_READY;
        if (eventType && context.eventSource?.on) {
          interceptor = (generateData) => {
            this.sanitizeGeneratePayload(generateData, cleanMessages, callOpts);
          };
          context.eventSource.on(eventType, interceptor);
        }
        try {
          const res = await context.generateQuietPrompt({
            quietPrompt: prompt,
            quietToLoud: false,
            skipWIAN: true,
          });
          if (res) return typeof res === 'string' ? res : (res.text || JSON.stringify(res));
        } catch (e) {
          try {
            const res2 = await context.generateQuietPrompt(prompt, false, false);
            if (res2) return typeof res2 === 'string' ? res2 : (res2.text || JSON.stringify(res2));
          } catch (e2) {
            console.warn('[MyriadLives] generateQuietPrompt 调用失败:', e2);
          }
        } finally {
          if (interceptor && eventType) {
            context.eventSource?.removeListener?.(eventType, interceptor);
            context.eventSource?.off?.(eventType, interceptor);
          }
        }
      }
    }

    throw new Error('未检测到可用的酒馆大模型调用接口 (generateRaw / generateQuietPrompt)。请确认酒馆已连接API。');
  }

  /**
   * Helper: extract balanced JSON candidates ({...} or [...]) from arbitrary text,
   * safely ignoring non-JSON brackets like [角色状态] or [场景说明].
   */
  extractBalancedJSONCandidates(text) {
    const candidates = [];

    // Scan for balanced { ... } objects first (all our prompts expect a JSON object)
    let firstTopLevelBrace = -1;
    let firstTopLevelBraceClosed = false;

    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '{') continue;
      if (firstTopLevelBrace === -1) {
        firstTopLevelBrace = i;
      } else if (!firstTopLevelBraceClosed) {
        // The outermost JSON object started at firstTopLevelBrace was truncated and never closed!
        // Do not extract inner fragments like {"value": 20} as the root object; let repairTruncatedJSON close the outer object.
        break;
      }

      let depth = 0;
      let inString = false;
      let escape = false;
      for (let j = i; j < text.length; j++) {
        const ch = text[j];
        if (escape) {
          escape = false;
          continue;
        }
        if (ch === '\\' && inString) {
          escape = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) {
              if (i === firstTopLevelBrace) {
                firstTopLevelBraceClosed = true;
              }
              const sub = text.substring(i, j + 1);
              if (sub.includes(':') && sub.includes('"')) {
                candidates.push(sub);
              }
              break;
            }
          }
        }
      }
    }

    // If the first top-level JSON object was truncated before closing, return empty so repairTruncatedJSON handles it
    if (firstTopLevelBrace !== -1 && !firstTopLevelBraceClosed) {
      return [];
    }

    // Also scan for valid JSON arrays [ { ... } ] or [ "..." ] (ignoring [角色状态] tags)
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '[') continue;
      const rest = text.slice(i + 1).trimStart();
      if (!rest.startsWith('{') && !rest.startsWith('"') && !rest.startsWith('[')) {
        continue; // Skip markdown/status tags like [角色状态]
      }
      let depth = 0;
      let inString = false;
      let escape = false;
      for (let j = i; j < text.length; j++) {
        const ch = text[j];
        if (escape) {
          escape = false;
          continue;
        }
        if (ch === '\\' && inString) {
          escape = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === '[') depth++;
          else if (ch === ']') {
            depth--;
            if (depth === 0) {
              candidates.push(text.substring(i, j + 1));
              break;
            }
          }
        }
      }
    }

    return candidates;
  }

  /**
   * Helper: try parsing a single JSON string with tolerant cleanup
   */
  tryParseSingleJSON(rawCandidate) {
    if (!rawCandidate || typeof rawCandidate !== 'string') return null;
    try {
      return JSON.parse(rawCandidate);
    } catch (_e) {
      // 容错修复：移除对象/数组末尾多余逗号，修复字符串字面量中未转义的控制字符
      let cleaned = rawCandidate.replace(/,\s*([\]}])/g, '$1');
      cleaned = cleaned.replace(/[\u0000-\u001F]+/g, (match) => {
        if (match.includes('\n') || match.includes('\r')) return '\n';
        return '';
      });
      try {
        return JSON.parse(cleaned);
      } catch (_e2) {
        return null;
      }
    }
  }

  /**
   * Clean and parse JSON from LLM output safely
   */
  parseJSON(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      throw new Error('LLM 返回内容为空');
    }

    const text = rawText.trim();

    // 1. 优先尝试提取 ```json ... ``` 代码块
    const jsonBlockMatches = [...text.matchAll(/```json\s*([\s\S]*?)\s*```/gi)];
    for (const match of jsonBlockMatches) {
      const content = match[1].trim();
      const parsed = this.tryParseSingleJSON(content);
      if (parsed && typeof parsed === 'object') return parsed;
    }

    // 2. 尝试普通代码块 ``` ... ```（忽略非 JSON 状态块如 [角色状态] 或 - 状态列表）
    const genericBlockMatches = [...text.matchAll(/```\s*([\s\S]*?)\s*```/g)];
    for (const match of genericBlockMatches) {
      const content = match[1].trim();
      if (content.startsWith('{') || content.startsWith('[')) {
        const parsed = this.tryParseSingleJSON(content);
        if (parsed && typeof parsed === 'object') return parsed;
      }
      // 如果代码块内混合了前缀说明和 JSON，也在代码块内扫描平衡的 JSON
      const innerCandidates = this.extractBalancedJSONCandidates(content);
      for (const cand of innerCandidates) {
        const parsed = this.tryParseSingleJSON(cand);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    }

    // 3. 在全文中扫描平衡的 { ... } 或合法 JSON 数组 [ { ... } ]（自动跳过 [角色状态] 等中文方括号标签）
    const fullCandidates = this.extractBalancedJSONCandidates(text);
    for (const cand of fullCandidates) {
      const parsed = this.tryParseSingleJSON(cand);
      if (parsed && typeof parsed === 'object') return parsed;
    }

    // 4. 截断容错修复：若模型响应在达到 max_tokens 时被截断（括号/引号未闭合），使用状态机自动补全闭合后解析
    const repaired = repairTruncatedJSON(text);
    if (repaired && typeof repaired === 'object') {
      console.warn('[MyriadLives] 检测到 JSON 输出被截断，已通过状态机自动补全修复。');
      return repaired;
    }

    // 5. 诊断提示：识别是否是模型仍然输出了角色扮演状态栏而未输出 JSON
    if (text.includes('<Status_block>') || text.includes('[角色状态]') || text.includes('当前行动：')) {
      throw new Error(
        `模型返回了角色扮演正文/状态栏而非 JSON 数据（可能受到了当前预设或角色卡格式强制指令的干扰）。请重试提取。\n模型输出片段: ${text.substring(0, 140)}...`
      );
    }

    throw new Error(`模型未输出有效的 JSON 数据结构。\n原始待解析文本片段: ${text.substring(0, 140)}...`);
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

    const raw = await this.callLLM(prompt, { taskType: '世界观与客观事实提取' });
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

    // Automatically register any already-appeared female characters from the card/chat into the NPC list
    const appearedChars = Array.isArray(parsed.appearedFemaleCharacters) ? parsed.appearedFemaleCharacters : [];
    const registeredNPCs = [];
    if (appearedChars.length > 0) {
      const existingNPCs = await this.storage.getNPCsByWorld(worldId);
      const existingNames = new Set(existingNPCs.map(n => (n.identity?.name || '').trim().toLowerCase()));

      for (const ch of appearedChars) {
        const charName = (ch?.name || '').trim();
        if (!charName || existingNames.has(charName.toLowerCase())) continue;
        existingNames.add(charName.toLowerCase());

        const rawAge = typeof ch.age === 'number' ? ch.age : parseInt(ch.age, 10);
        const safeAge = (!isNaN(rawAge) && rawAge >= 18) ? rawAge : 22;

        const npcId = `npc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const npcProfile = {
          schemaVersion: 1,
          npcId,
          worldId,
          status: 'introduced',
          identity: {
            name: charName,
            aliases: [],
            gender: 'female',
            age: {
              value: safeAge,
              unit: 'years',
              adultConfirmed: true,
              notes: '原卡/剧情已出场成年女性',
            },
            species: ch.species || '人类',
            occupation: ch.occupation || '剧情人物',
            socialRole: ch.occupation || '已出场角色',
            factionIds: [],
          },
          appearance: {
            summary: ch.appearance || '已在剧情中登场的女性角色',
            features: [],
            clothing: '',
            distinctiveMarks: [],
          },
          worldContext: {
            origin: worldProfile.overview?.title || '当前世界',
            background: ch.background || '已在主角色卡或当前对话中出场',
            abilities: [],
            knowledgeScope: [],
            culturalTraits: [],
            constraints: [],
          },
          personality: {
            traits: Array.isArray(ch.personalityTraits) && ch.personalityTraits.length > 0 ? ch.personalityTraits : ['独立', '鲜活'],
            dimensions: { extraversion: 50, neuroticism: 45, conscientiousness: 60, agreeableness: 55, openness: 60 },
            values: [],
            strengths: [],
            weaknesses: [],
            defenseMechanisms: ['保持观察'],
            contradictions: [],
            selfImage: '',
            hiddenMotivations: [],
          },
          desiresAndBoundaries: {
            goals: [],
            emotionalNeeds: [],
            intimacyPreferences: [],
            boundaries: { willing: [], conditional: [], refused: [] },
            consentNotes: '',
          },
          behavior: {
            speechStyle: '',
            vocabulary: [],
            gestures: [],
            reactionPatterns: [],
          },
          history: {
            originStory: ch.background || '原卡/剧情已出场角色',
            formativeEvents: [],
            importantRelationships: ch.firstImpression ? [ch.firstImpression] : [],
          },
          agency: {
            shortTermGoals: [],
            longTermGoals: [],
            plans: [],
            secrets: [],
            independentActivities: [],
          },
          knowledge: {
            knownFacts: [],
            unknownFacts: [],
            misbeliefs: [],
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
        };

        await this.storage.saveNPC(npcProfile);
        registeredNPCs.push(npcProfile);
      }
    }

    worldProfile._extractedNPCsCount = registeredNPCs.length;
    return worldProfile;
  }

  /**
   * Sync already-appeared female characters from card & chat into an existing world's NPC list
   */
  async syncAppearedFemaleNPCs(worldId, { characterName, description, personality, scenario, chatContext }) {
    const world = await this.storage.getWorld(worldId);
    if (!world) throw new Error(`未找到世界观 [${worldId}]`);

    const existingNPCs = await this.storage.getNPCsByWorld(worldId);
    const existingNamesList = existingNPCs.map(n => (n.identity?.name || '').trim()).filter(Boolean);
    const existingNamesLower = new Set(existingNamesList.map(n => n.toLowerCase()));

    const prompt = PROMPTS.syncAppearedFemaleNPCs({
      characterName,
      description,
      personality,
      scenario,
      chatContext,
      existingNames: existingNamesList,
    });

    const raw = await this.callLLM(prompt, { taskType: '已出场女性角色扫描与同步' });
    const parsed = this.parseJSON(raw);

    const appearedChars = Array.isArray(parsed.appearedFemaleCharacters) ? parsed.appearedFemaleCharacters : [];
    const registeredNPCs = [];

    for (const ch of appearedChars) {
      const charName = (ch?.name || '').trim();
      if (!charName || existingNamesLower.has(charName.toLowerCase())) continue;
      existingNamesLower.add(charName.toLowerCase());

      const rawAge = typeof ch.age === 'number' ? ch.age : parseInt(ch.age, 10);
      const safeAge = (!isNaN(rawAge) && rawAge >= 18) ? rawAge : 22;

      const npcId = `npc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const npcProfile = {
        schemaVersion: 1,
        npcId,
        worldId,
        status: 'introduced',
        identity: {
          name: charName,
          aliases: [],
          gender: 'female',
          age: {
            value: safeAge,
            unit: 'years',
            adultConfirmed: true,
            notes: '原卡/剧情已出场成年女性',
          },
          species: ch.species || '人类',
          occupation: ch.occupation || '剧情人物',
          socialRole: ch.occupation || '已出场角色',
          factionIds: [],
        },
        appearance: {
          summary: ch.appearance || '已在剧情中登场的女性角色',
          features: [],
          clothing: '',
          distinctiveMarks: [],
        },
        worldContext: {
          origin: world.overview?.title || '当前世界',
          background: ch.background || '已在主角色卡或当前对话中出场',
          abilities: [],
          knowledgeScope: [],
          culturalTraits: [],
          constraints: [],
        },
        personality: {
          traits: Array.isArray(ch.personalityTraits) && ch.personalityTraits.length > 0 ? ch.personalityTraits : ['独立', '鲜活'],
          dimensions: { extraversion: 50, neuroticism: 45, conscientiousness: 60, agreeableness: 55, openness: 60 },
          values: [],
          strengths: [],
          weaknesses: [],
          defenseMechanisms: ['保持观察'],
          contradictions: [],
          selfImage: '',
          hiddenMotivations: [],
        },
        desiresAndBoundaries: {
          goals: [],
          emotionalNeeds: [],
          intimacyPreferences: [],
          boundaries: { willing: [], conditional: [], refused: [] },
          consentNotes: '',
        },
        behavior: {
          speechStyle: '',
          vocabulary: [],
          gestures: [],
          reactionPatterns: [],
        },
        history: {
          originStory: ch.background || '原卡/剧情已出场角色',
          formativeEvents: [],
          importantRelationships: ch.firstImpression ? [ch.firstImpression] : [],
        },
        agency: {
          shortTermGoals: [],
          longTermGoals: [],
          plans: [],
          secrets: [],
          independentActivities: [],
        },
        knowledge: {
          knownFacts: [],
          unknownFacts: [],
          misbeliefs: [],
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      };

      await this.storage.saveNPC(npcProfile);
      registeredNPCs.push(npcProfile);
    }

    return {
      added: registeredNPCs,
      totalScanned: appearedChars.length,
    };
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

    const raw = await this.callLLM(prompt, { taskType: '女性NPC概念候选方案设计' });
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

      const raw = await this.callLLM(prompt, { taskType: '深度因果全层女性角色塑造', maxTokens: 6144 });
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

    const raw = await this.callLLM(prompt, { taskType: '初识多维关系罗盘与记忆建立' });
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

    const raw = await this.callLLM(prompt, { taskType: '剧情纪事提取与多维关系演化评估' });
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
