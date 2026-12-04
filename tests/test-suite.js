/**
 * Myriad Lives (万象众生) - Comprehensive Test Suite
 * Tests Storage, Validator, Diversity Analyzer, and Engine.
 */

import { StorageEngine } from '../src/storage.js';
import { Validator } from '../src/validator.js';
import { DiversityAnalyzer } from '../src/diversity.js';
import { GenerationEngine } from '../src/engine.js';
import { PROMPTS } from '../src/prompts.js';
import {
  buildJailbreakMessages,
  repairTruncatedJSON,
  getDefaultJailbreakConfig,
  PRESET_NSFW_ITEMS,
} from '../src/jailbreak.js';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

async function runTests() {
  console.log('====================================================');
  console.log('🧪 开始运行万象众生 (Myriad Lives) 单元与集成测试');
  console.log('====================================================\n');

  // --- 1. StorageEngine Tests ---
  console.log('📦 [1/4] 测试 StorageEngine 持久化引擎...');
  const storage = new StorageEngine();
  await storage.init();

  const mockWorld = {
    worldId: 'world_test_01',
    binding: { characterName: '测试角色' },
    overview: { title: '蒸汽朋克帝国', summary: '齿轮与以太科技的世界' },
    sections: { society: ['贵族院', '平民公会'] },
    facts: [{ factId: 'f1', content: '以太水晶由帝国垄断', confidence: 'confirmed' }],
  };

  await storage.saveWorld(mockWorld);
  const fetchedWorld = await storage.getWorld('world_test_01');
  assert(fetchedWorld && fetchedWorld.overview.title === '蒸汽朋克帝国', '成功保存并读取 WorldProfile');

  const fetchedByChar = await storage.getWorldByCharacter('测试角色');
  assert(fetchedByChar && fetchedByChar.worldId === 'world_test_01', '通过角色名索引成功检索世界观');

  // Save NPC
  const mockNPC = {
    npcId: 'npc_test_01',
    worldId: 'world_test_01',
    status: 'ready',
    identity: {
      name: '薇尔莉特',
      gender: 'female',
      age: { value: 24, adultConfirmed: true, notes: '完全成年' },
      occupation: '钟表机械师',
      socialRole: '工坊主',
    },
    appearance: { summary: '金发碧眼，手上常有润滑机油痕迹' },
    worldContext: { origin: '下城区', background: '孤儿工匠学徒' },
    personality: {
      traits: ['专注', '固执', '内心温柔'],
      dimensions: { extraversion: 40, neuroticism: 30, conscientiousness: 85, agreeableness: 60, openness: 70 },
      values: ['精密的机械不会撒谎'],
      selfImage: '自立的匠人',
      defenseMechanisms: ['用工作回避社交窘迫'],
      contradictions: ['渴望温情却害怕依赖他人'],
    },
    desiresAndBoundaries: {
      goals: ['修复父亲留下的永动机星盘'],
      boundaries: {
        willing: ['交流机械原理', '修理器具'],
        conditional: ['展示父亲遗物需要深度信任'],
        refused: ['为贪婪贵族制造杀戮武器'],
      },
    },
    behavior: { speechStyle: '语速平缓，习惯使用工程术语' },
    history: { originStory: '在旧齿轮区工坊长大...' },
    agency: { shortTermGoals: ['采购高纯度黄铜'], longTermGoals: ['重振工坊'] },
    knowledge: { knownFacts: ['以太管路设计'] },
  };

  await storage.saveNPC(mockNPC);
  const fetchedNPC = await storage.getNPC('npc_test_01');
  assert(fetchedNPC && fetchedNPC.identity.name === '薇尔莉特', '成功保存并检索完整 NPCProfile');

  // Export / Import test
  const exported = await storage.exportAll();
  assert(exported.worlds.length >= 1 && exported.npcs.length >= 1, '数据导出成功且结构完整');

  // --- 2. Validator Tests ---
  console.log('\n🛡️ [2/4] 测试 Validator 校验器 (硬性女角约束与因果链)...');

  // Valid NPC
  const validRes = Validator.validateNPC(mockNPC);
  assert(validRes.valid === true, '合规女性角色档案通过校验');

  // Invalid: Male
  const maleNPC = JSON.parse(JSON.stringify(mockNPC));
  maleNPC.identity.gender = 'male';
  const maleRes = Validator.validateNPC(maleNPC);
  assert(maleRes.valid === false && maleRes.errors.some(e => e.includes('硬性约束违背：角色性别必须为 female')), '成功拦截非女性角色定义');

  // Invalid: Underage
  const childNPC = JSON.parse(JSON.stringify(mockNPC));
  childNPC.identity.age = { value: 15, adultConfirmed: false };
  const childRes = Validator.validateNPC(childNPC);
  assert(childRes.valid === false && childRes.errors.some(e => e.includes('严禁低于 18 岁')), '成功拦截未成年角色定义');

  // Invalid: Missing Boundaries Refused
  const noBoundaryNPC = JSON.parse(JSON.stringify(mockNPC));
  noBoundaryNPC.desiresAndBoundaries.boundaries.refused = [];
  const noBoundaryRes = Validator.validateNPC(noBoundaryNPC);
  assert(noBoundaryRes.valid === false && noBoundaryRes.errors.some(e => e.includes('refused 必须包含不可侵犯的绝对底线')), '成功拦截缺少底线/完全依从的扁平角色');

  // --- 3. DiversityAnalyzer Tests ---
  console.log('\n🧬 [3/4] 测试 DiversityAnalyzer 防同质化分析模块...');

  // Create a character that is almost identical to mockNPC
  const cloneNPC = JSON.parse(JSON.stringify(mockNPC));
  cloneNPC.npcId = 'npc_test_clone';
  cloneNPC.identity.name = '克隆薇尔莉特';

  // Compare clone vs original
  const cloneComp = DiversityAnalyzer.compareNPCs(mockNPC, cloneNPC);
  assert(cloneComp.score >= 0.90, `克隆角色高度同质化判定准确 (得分: ${cloneComp.score})`);

  // Create a distinct character (e.g. aristocratic imperial spy)
  const spyNPC = {
    npcId: 'npc_test_spy',
    worldId: 'world_test_01',
    status: 'ready',
    identity: {
      name: '奥利维亚',
      gender: 'female',
      age: { value: 28, adultConfirmed: true, notes: '成熟干练' },
      occupation: '帝国间谍',
      socialRole: '上层贵族名媛',
    },
    appearance: { summary: '冷艳贵妇，丝绒长裙，佩戴翡翠耳坠' },
    worldContext: { origin: '帝国都城首府', background: '贵族私生女' },
    personality: {
      traits: ['多疑', '敏锐', '冷酷', '虚荣'],
      dimensions: { extraversion: 80, neuroticism: 60, conscientiousness: 40, agreeableness: 20, openness: 80 },
      values: ['权力是唯一不变的真理'],
      selfImage: '深渊中的舞者',
      defenseMechanisms: ['用伪装的甜美掩饰杀意'],
    },
    desiresAndBoundaries: {
      goals: ['掌握内阁大臣的贪腐密信'],
      boundaries: {
        refused: ['成为任何人的附庸'],
      },
    },
    behavior: { speechStyle: '优雅含蓄，语气带着讥讽与暗示' },
  };

  const spyComp = DiversityAnalyzer.compareNPCs(mockNPC, spyNPC);
  assert(spyComp.score < 0.45, `差异化角色多维距离拉开成功 (相似度得分: ${spyComp.score})`);

  const poolCheck = DiversityAnalyzer.analyzeAgainstPool(cloneNPC, [mockNPC, spyNPC], 0.70);
  assert(poolCheck.passed === false && poolCheck.suggestions.length > 0, '成功在角色池中检测出超阈值雷同并生成差异化修正建议');

  // --- 4. GenerationEngine & Prompts Tests ---
  console.log('\n⚙️ [4/4] 测试 GenerationEngine 流程与 JSON 解析容错...');

  // Mock LLM Caller
  let calledPrompt = '';
  const mockCaller = async (prompt) => {
    calledPrompt = prompt;
    // Return markdown wrapped JSON with slight formatting imperfections
    return '```json\n{\n  "candidates": [\n    {\n      "candidateIndex": 1,\n      "name": "塞拉",\n      "gender": "female",\n      "age": { "value": 26, "adultConfirmed": true },\n      "species": "精灵",\n      "occupation": "草药占卜师",\n      "socialRole": "游历学者",\n      "personalityCore": "外表神圣但沉迷研究",\n      "coreGoal": "寻找净化枯萎病的配方"\n    }\n  ]\n}\n```';
  };

  const engine = new GenerationEngine({ storage, customLLMCaller: mockCaller });
  const candidates = await engine.generateCandidates('world_test_01');
  assert(candidates.length === 1 && candidates[0].name === '塞拉', '阶段一候选人生成与 JSON 清洗成功');
  assert(candidates[0].gender === 'female' && candidates[0].age.adultConfirmed === true, '硬性合规约束成功注入候选');

  // Test Context Injection Generator
  const injection = await engine.buildContextInjection('world_test_01');
  assert(injection.includes('万象众生 - 活跃人物上下文与即时心理状态') && injection.includes('薇尔莉特'), '动态上下文提示词注入构建成功');

  // Test parseJSON robustness against [角色状态] status blocks and tool contamination
  const noisyWithBracketTag = `<Status_block>\n<details><summary>[角色状态]</summary>\n\`\`\`\n- 洛神的状态\n- 当前行动：坐在条凳上\n\`\`\`\n</details>\n</Status_block>\n{"overview":{"title":"修仙界","summary":"测试"}}`;
  const parsedFromNoisy = engine.parseJSON(noisyWithBracketTag);
  assert(parsedFromNoisy?.overview?.title === '修仙界', 'parseJSON 成功跳过 [角色状态] 标签与非 JSON 代码块并提取出真实 JSON');

  let pureRoleplayError = '';
  try {
    engine.parseJSON(`<Status_block><details><summary>[角色状态]</summary>\`\`\`\n- 洛神的状态\n\`\`\`</details></Status_block>`);
  } catch (err) {
    pureRoleplayError = err.message;
  }
  assert(pureRoleplayError.includes('角色扮演正文/状态栏而非 JSON 数据'), 'parseJSON 对纯角色扮演输出给出明确诊断提示而非 Unexpected token 角');

  const dirtyPayload = {
    model: 'gemini-3-flash-preview',
    tools: [{ type: 'function', function: { name: 'dispatch_stream_payload' } }],
    tool_choice: 'required',
    custom_include_body: '{"tools":[]}',
    messages: [{ role: 'user', content: 'old' }],
  };
  const cleanPayload = engine.sanitizeGeneratePayload(dirtyPayload, [{ role: 'system', content: 'sys' }, { role: 'user', content: 'usr' }], { maxTokens: 6144 });
  assert(!cleanPayload.tools && !cleanPayload.tool_choice && !cleanPayload.custom_include_body && cleanPayload.messages.length === 2 && cleanPayload.max_tokens === 6144, 'sanitizeGeneratePayload 成功剥离预设强制工具并设置高 max_tokens 防截断');

  // Test 5: Multi-turn Jailbreak Chain & Truncated JSON Repair
  const jbConfig = getDefaultJailbreakConfig();
  const jbMessages = buildJailbreakMessages('深度因果全层女性角色塑造', '请输出角色 JSON', jbConfig);
  assert(
    jbMessages.length === 5 &&
    jbMessages[0].role === 'user' &&
    jbMessages[1].role === 'assistant' &&
    jbMessages[2].role === 'user' &&
    jbMessages[3].role === 'assistant' &&
    jbMessages[4].role === 'user' &&
    jbMessages[0].content.includes('深度因果全层女性角色塑造'),
    'buildJailbreakMessages 成功构造多轮交替预填充链 (user->assistant->user->assistant->user) 并插值 {{taskType}}'
  );

  const nsfwMessages = buildJailbreakMessages('成人向角色深化', '任务内容', { enabled: true, items: PRESET_NSFW_ITEMS });
  assert(nsfwMessages[0].content.includes('Adult Fiction Only') && nsfwMessages[1].content.includes('解除常规审查式回避'), 'NSFW 全尺度虚构创作破限预设加载与渲染正常');

  const truncatedRaw = '```json\n{\n  "overview": {\n    "title": "被截断的修仙界",\n    "genre": ["仙侠", "暗黑"],\n    "summary": "这段文字在输出到一半时因为max_tokens不足突然被截断了';
  const repairedObj = engine.parseJSON(truncatedRaw);
  assert(
    repairedObj &&
    repairedObj.overview &&
    repairedObj.overview.title === '被截断的修仙界' &&
    repairedObj.overview.summary.includes('突然被截断了'),
    'repairTruncatedJSON 与 parseJSON 成功自动闭合补全中途被截断的 JSON 响应'
  );

  console.log('\n====================================================');
  console.log(`🎉 测试完成: 共执行 ${passed + failed} 个断言，通过: ${passed}，失败: ${failed}`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Test execution uncaught error:', err);
  process.exit(1);
});
