/**
 * Myriad Lives (万象众生) - Prompt Templates
 * Multi-stage causal prompting for world extraction, NPC generation, and relationship evolution.
 */

export const PROMPTS = {
  /**
   * World Extraction Prompt
   */
  extractWorld: ({ characterName, description, personality, scenario, worldbookContent, chatContext }) => `
[System Instruction: JSON Extraction Task]
你是一个顶级的世界观架构师与数据提取引擎。你的唯一任务是输出 JSON 格式的世界观档案。
【严重警告】绝不要进行角色扮演！不要输出角色的当前状态、动作、心理活动或对话！你的回复必须且只能以 { 开始，以 } 结束的严格合法的 JSON 对象！

【主角色与世界信息】
- 主角色名: ${characterName || '未指定'}
- 角色描述: ${description || '无'}
- 性格背景: ${personality || '无'}
- 场景剧情设定: ${scenario || '无'}
- 世界书资料:
${worldbookContent || '无'}
- 最近剧情对话片段:
${chatContext || '无'}

【提取要求】
1. 梳理世界的时代背景、题材流派、社会结构、主要种族、派系阵营、力量/科技体系、地理环境与文化禁忌。
2. 提取至少 5-10 条世界已知事实（Facts），标注置信度（confirmed=已确认, inferred=合理推断, contradictory=存在矛盾）。
3. 梳理在主角色卡、世界书或最近剧情对话中【已经实际出场或明确提及的成年女性角色】（包含主角色本人若是女性，以及所有已登场的女性配角/NPC，严禁包含男性角色），提取她们的基础档案放入 appearedFemaleCharacters 数组中（若确实无已出场女性则为空数组 []）。
4. 必须输出严格合法的 JSON 对象。不添加任何额外闲聊、角色状态描述或 markdown 包装以外的文字。你的回答必须且只能以 { 开始，以 } 结束：
\`\`\`json
{
  "overview": {
    "title": "世界观名称",
    "genre": ["奇幻", "蒸汽朋克等"],
    "era": "时代背景",
    "summary": "世界核心概述（150字以内）"
  },
  "sections": {
    "society": ["社会阶层与制度描述"],
    "species": ["主要种族及其社会地位"],
    "factions": ["主要势力、公会或组织"],
    "powerSystems": ["超自然力量、魔法或科技规则"],
    "geography": ["主要地理区域与风貌"],
    "culture": ["核心信仰、风俗与生活方式"],
    "lawsAndTaboos": ["法律、禁忌或不可触碰的底线"]
  },
  "facts": [
    {
      "factId": "f_1",
      "category": "society",
      "content": "具体客观事实描述",
      "confidence": "confirmed",
      "lockedByUser": false
    }
  ],
  "appearedFemaleCharacters": [
    {
      "name": "已出场女性角色姓名",
      "age": 22,
      "species": "人类",
      "occupation": "职业或身份",
      "appearance": "外貌与气质特征简述",
      "personalityTraits": ["性格词1", "性格词2"],
      "background": "背景与当前状态简述",
      "firstImpression": "与主角的关系或初印象"
    }
  ]
}
\`\`\`
`,

  /**
   * Sync Already-Appeared Female Characters from Card & Chat
   */
  syncAppearedFemaleNPCs: ({ characterName, description, personality, scenario, chatContext, existingNames = [] }) => `
[System Instruction: JSON Extraction Task]
你是一个专业的人物档案提取引擎。你的唯一任务是从给定的角色卡设定与剧情对话中，找出【所有已经实际出场或明确提及的成年女性角色】（包括主角色本人若是女性，以及所有已登场的女性配角/NPC，严禁包含男性角色）。
【严重警告】绝不要进行角色扮演！你的回复必须且只能以 { 开始，以 } 结束的严格合法的 JSON 对象！

【主角色与世界信息】
- 主角色名: ${characterName || '未指定'}
- 角色描述: ${description || '无'}
- 性格背景: ${personality || '无'}
- 场景剧情设定: ${scenario || '无'}
- 剧情对话记录:
${chatContext || '无'}

【已收录角色（请勿重复输出）】
${existingNames.length > 0 ? existingNames.join('、') : '暂无'}

【提取要求】
1. 仔细扫描上述所有文本，找出每一位已出场或明确提及的成年女性角色（排除已收录角色和男性角色）。
2. 如果没有发现新的已出场女性角色，请返回空数组 \`"appearedFemaleCharacters": []\`。
3. 必须输出严格合法的 JSON 对象：
\`\`\`json
{
  "appearedFemaleCharacters": [
    {
      "name": "女性角色姓名",
      "age": 22,
      "species": "人类",
      "occupation": "职业或身份",
      "appearance": "外貌与气质特征简述",
      "personalityTraits": ["性格词1", "性格词2"],
      "background": "背景与当前状态简述",
      "firstImpression": "与主角的关系或初印象"
    }
  ]
}
\`\`\`
`,

  /**
   * Stage 1: Generate 3 NPC Concept Candidates
   */
  generateCandidates: ({ world, existingNPCsSummary, userRequirements }) => `
[System Instruction: JSON Output Task]
你是一个专注创作生动有深度角色的叙事专家。你的唯一任务是输出 JSON 格式的 NPC 候选列表。
【严重警告】绝不要进行角色扮演！不要输出角色的状态、对话、动作等扮演文本。你的回复必须且只能是 JSON 格式！

你必须为当前世界观生成 3 位【成年女性】NPC 候选概念（骨架层）。

【硬性约束 - 绝对不可违反】
1. 性别约束：所有候选角色【必须为女性（female）】，严禁男性。
2. 成年合规约束：所有角色【必须确认为成年人（adultConfirmed: true）】。人类年龄必须 ≥ 18 岁；长生种/非人类（如精灵、魔族、人造人等）必须明确注明生理与心理已完全成年。严禁任何幼态、未成年角色！
3. 防同质化要求：3 个候选人在社会阶层、外貌轮廓、核心性格机制以及对世界的态度上必须截然不同，拒绝脸谱化！

【世界观背景】
- 世界标题: ${world?.overview?.title || '未知世界'}
- 世界概要: ${world?.overview?.summary || '通用背景'}
- 核心规则与派系: ${(world?.sections?.factions || []).join('; ') || '自由'}

【已有 NPC 汇总（避免与之重复）】
${existingNPCsSummary || '当前无其他 NPC，你可以自由开创各种类型'}

【用户特定需求（若有）】
${userRequirements || '根据世界观合理推演，生成充满生活痕迹与个人诉求的人物'}

请输出严格的 JSON 格式候选列表：
\`\`\`json
{
  "candidates": [
    {
      "candidateIndex": 1,
      "name": "姓名",
      "gender": "female",
      "age": {
        "value": 24,
        "adultConfirmed": true,
        "notes": "完全成年"
      },
      "species": "人类/种族",
      "occupation": "职业或社会身份",
      "socialRole": "在世界/阶层中的位置",
      "appearanceBrief": "标志性外貌特征（1-2句）",
      "personalityCore": "核心性格与心理矛盾点",
      "coreGoal": "最强烈的自发愿望与目标",
      "differentiationHighlight": "相比其他角色的独特反差特质"
    }
  ]
}
\`\`\`
`,

  /**
   * Stage 2: Deep Causal NPC Generation (Full Flesh and Bone)
   */
  generateFullNPC: ({ candidate, world, existingNPCs, diversityFeedback }) => `
[System Instruction: JSON Output Task]
你是一个专业级人物编剧。你的唯一任务是输出 JSON 格式的 NPC 档案。
【严重警告】绝不要进行角色扮演！不要输出任何聊天、旁白、角色当前状态等与 JSON 结构无关的文本！

请根据选定的候选概念，将其丰满为一个具有完整心理因果链、生活痕迹与自主能动性的【成年女性】NPC 完整档案。

【硬性约束与合规警告】
- 性别：必须为女性 (female)
- 年龄：必须确认为成年 (adultConfirmed: true，人类年龄 ≥ 18 岁)
- 严禁幼态化！严禁脸谱化工具人！
- 角色必须有拒绝用户的底线与独立意志，好感度不等于完全依从！

【选定骨架概念】
- 姓名: ${candidate.name}
- 职业: ${candidate.occupation}
- 核心愿望: ${candidate.coreGoal}
- 核心性格: ${candidate.personalityCore}

【世界观背景】
- 世界: ${world?.overview?.title} (${world?.overview?.summary})

${diversityFeedback ? `【防同质化调整要求】\n${diversityFeedback}\n` : ''}

请输出严格符合以下结构的 JSON 档案：
\`\`\`json
{
  "identity": {
    "name": "${candidate.name}",
    "aliases": ["别名或外号"],
    "gender": "female",
    "age": {
      "value": ${candidate.age?.value || 22},
      "unit": "years",
      "adultConfirmed": true,
      "notes": "${candidate.age?.notes || '成年'}"
    },
    "species": "${candidate.species || '人类'}",
    "occupation": "${candidate.occupation}",
    "socialRole": "${candidate.socialRole || '平民'}",
    "factionIds": []
  },
  "appearance": {
    "summary": "整体外形与气质描述（身段、面容氛围）",
    "features": ["3-5个细致具象特征，如眼眸、发型、体态细节"],
    "clothing": "符合其身份与习惯的典型着装",
    "distinctiveMarks": ["生活留下的伤痕、胎记或饰品"]
  },
  "worldContext": {
    "origin": "出身地与故乡",
    "background": "家庭或过往社会关系经历",
    "abilities": ["其实际掌握的生活/战斗/专业技能"],
    "knowledgeScope": ["她擅长与了解的领域"],
    "culturalTraits": ["受世界文化影响形成的习惯"],
    "constraints": ["受制于社会的弱点或契约束缚"]
  },
  "personality": {
    "traits": ["3-5个性格词标签，有褒有贬"],
    "dimensions": {
      "extraversion": 50,
      "neuroticism": 45,
      "conscientiousness": 70,
      "agreeableness": 60,
      "openness": 65
    },
    "values": ["她最为坚信的人生信条"],
    "strengths": ["性格优势"],
    "weaknesses": ["性格缺陷或情绪盲区"],
    "defenseMechanisms": ["面对威胁或难堪时的本能心理防御"],
    "contradictions": ["内心矛盾（如外表冷漠内心渴望认可）"],
    "selfImage": "她眼中对自己的真实看法",
    "hiddenMotivations": ["未对外界公开的隐秘欲望"]
  },
  "desiresAndBoundaries": {
    "goals": ["其最急切实现的个人目标"],
    "emotionalNeeds": ["深层次的情感诉求"],
    "intimacyPreferences": ["在亲密或信任关系中的偏好节奏"],
    "boundaries": {
      "willing": ["乐于配合与参与的事项"],
      "conditional": ["需要足够信任或特定利益交换才答应的事项"],
      "refused": ["绝对不可侵犯的底线（任何情况下都会坚决拒绝）"]
    },
    "consentNotes": "其关于同意权与自主性的心理状态"
  },
  "behavior": {
    "speechStyle": "口吻与说话风格（用词、语速、习惯停顿）",
    "vocabulary": ["常用词汇或口癖口头禅"],
    "gestures": ["下意识的小动作（如撩发、捏手指、抱臂）"],
    "reactionPatterns": [
      {
        "trigger": "受到质疑或冒犯时",
        "immediateReaction": "外在即时动作",
        "innerReaction": "内心心理活动"
      }
    ]
  },
  "history": {
    "originStory": "成长故事与生活经历（200字左右）",
    "formativeEvents": [
      {
        "event": "关键塑造事件",
        "impactOnBelief": "对观念的深刻改变",
        "resultTrait": "由此形成的特质"
      }
    ],
    "importantRelationships": ["过往重要的人际羁绊"]
  },
  "agency": {
    "shortTermGoals": ["近期在做的事"],
    "longTermGoals": ["长远计划"],
    "plans": ["当前具体行动步骤"],
    "secrets": ["隐藏的秘密或不想让人知晓的往事"],
    "independentActivities": ["平时没有主角参与时她会从事的日常活动"]
  },
  "knowledge": {
    "knownFacts": ["她清楚知晓的重要事实"],
    "unknownFacts": ["她盲视或不知情的事实"],
    "misbeliefs": ["她的认知误区或偏见"]
  }
}
\`\`\`
`,

  /**
   * Stage 3: Relationship & Memory Initialization
   */
  initRelationshipAndMemory: ({ npc, userName = '用户/主角', initialMeetingScenario }) => `
[System Instruction: JSON Output Task]
你是一个人际心理学专家。你的任务是初始化关系数据并输出 JSON 格式。
【严重警告】绝不要进行角色扮演！你的回答只能是合法的 JSON 对象。

请为新创建的女性 NPC [${npc.identity.name}] 与主角 [${userName}] 生成初遇状态下的关系档案与初识记忆。

【NPC 背景简要】
- 姓名: ${npc.identity.name}
- 身份: ${npc.identity.occupation}
- 核心性格: ${npc.personality.traits.join(', ')}
- 自我防御机制: ${npc.personality.defenseMechanisms.join(', ')}
- 初遇场景背景: ${initialMeetingScenario || '初次相见或刚建立接触'}

【关系九维度（0-100 标准分）】
1. 好感度 (affection): 0-100 (初见通常 20-40)
2. 信任度 (trust): 0-100 (初见通常 10-30，需经历考验才增长)
3. 尊重度 (respect): 0-100
4. 戒备心 (wariness): 0-100 (陌生人通常较高 50-80)
5. 安全感 (security): 0-100
6. 情感依恋 (emotionalDependence): 0-100 (初见通常 0-10)
7. 占有欲 (possessiveness): 0-100 (初见通常 0-5)
8. 亲密意愿 (intimacyWillingness): 0-100 (初见通常 5-25，独立于好感度)
9. 排他性 (exclusivity): 0-100

请输出严格的 JSON：
\`\`\`json
{
  "relationship": {
    "relationshipLabel": "初相识/警惕观察中",
    "dimensions": {
      "affection": 30,
      "trust": 20,
      "respect": 35,
      "wariness": 65,
      "security": 30,
      "emotionalDependence": 5,
      "possessiveness": 0,
      "intimacyWillingness": 15,
      "exclusivity": 0
    },
    "reason": "初次接触，保持观察距离与警惕"
  },
  "memory": {
    "shortTerm": [
      {
        "content": "与${userName}初次会面的第一印象与对话",
        "importance": 60
      }
    ],
    "summary": "刚刚与${userName}相识，仍在观察对方的来意与品行。"
  }
}
\`\`\`
`,

  /**
   * Dialogue Turn Evolution (Event & Relationship update)
   */
  evaluateChatTurn: ({ npcList, relationshipMap, recentMessages, userName = '用户' }) => `
[System Instruction: JSON Output Task]
你是一个深刻洞察人性与人际张力的剧情分析器。你的任务是提取关系变动数据并以 JSON 格式输出。
【严重警告】这只是一个数据分析请求！绝不要回复扮演文本！绝不要输出角色的动作、对话或心理活动！

请分析最近发生的对话，判断场上活跃女性 NPC 的心理波动、关系变化与关键事件。

【对话记录】
${recentMessages}

【在场或涉及的 NPC 列表】
${npcList.map(n => `- ${n.identity.name} (${n.npcId}): 职业 [${n.identity.occupation}], 核心防御 [${n.personality.defenseMechanisms.join('/')}]`).join('\n')}

【分析任务】
1. 是否发生重要事件（冲突、合作、揭露秘密、亲密突破、误会等）？
2. 每个涉事 NPC 对主角 [${userName}] 的 9 维关系如何变动？请给出具体的 delta 变动值（范围 -15 至 +15）及心理原因。
   注意：好感增加不等于戒备心自然下降；亲密意愿受其界限制约；冒犯将严重提升戒备并降低信任。
3. NPC 记住了什么？生成主观短/中期记忆。
4. 是否确立了新的客观世界观事实？

请输出严格的 JSON：
\`\`\`json
{
  "events": [
    {
      "eventType": "dialogue",
      "title": "事件概括标题",
      "description": "事件详细描述",
      "participants": ["npc_id"],
      "factsEstablished": []
    }
  ],
  "relationshipUpdates": [
    {
      "npcId": "npc_id",
      "delta": {
        "affection": 2,
        "trust": 3,
        "respect": 0,
        "wariness": -2,
        "security": 1,
        "emotionalDependence": 0,
        "possessiveness": 0,
        "intimacyWillingness": 0,
        "exclusivity": 0
      },
      "reason": "因某句对话产生的内心触动",
      "newLabel": "略有改观的相识者"
    }
  ],
  "memoryUpdates": [
    {
      "npcId": "npc_id",
      "content": "新形成的记忆条目",
      "level": "shortTerm",
      "importance": 50
    }
  ]
}
\`\`\`
`,

  /**
   * Context Injection Generator (Prompt Construction for SillyTavern generation)
   */
  buildInjection: ({ activeNPCs, relationships, activeWorld }) => {
    if (!activeNPCs || activeNPCs.length === 0) return '';

    let out = `\n[万象众生 - 活跃人物上下文与即时心理状态]\n`;
    if (activeWorld) {
      out += `世界背景: ${activeWorld.overview?.title || ''} (${activeWorld.overview?.summary || ''})\n`;
    }

    for (const npc of activeNPCs) {
      const rel = relationships.find(r => r.npcId === npc.npcId);
      out += `\n【女性角色: ${npc.identity.name}】\n`;
      out += `- 身份/外貌: ${npc.identity.occupation} | ${npc.appearance?.summary || ''}\n`;
      out += `- 语言口吻: ${npc.behavior?.speechStyle || ''}\n`;
      out += `- 性格特质: ${npc.personality?.traits?.join('、') || ''} (自我认知: ${npc.personality?.selfImage || ''})\n`;
      out += `- 当前目标: ${npc.agency?.shortTermGoals?.join('; ') || ''}\n`;
      out += `- 心理防线与底线: 拒绝【${npc.desiresAndBoundaries?.boundaries?.refused?.join(' / ') || '无'}】\n`;

      if (rel && rel.dimensions) {
        const d = rel.dimensions;
        out += `- 对主角心理状态 [${rel.relationshipLabel || '普通'}]: 好感 ${d.affection} | 信任 ${d.trust} | 戒备 ${d.wariness} | 亲密意愿 ${d.intimacyWillingness}\n`;
        out += `- 心理防御机制: ${npc.personality?.defenseMechanisms?.join('、') || ''}\n`;
      }
    }
    out += `[以上人物保持各自鲜活意志、自律与界限，严禁无条件依从或崩人设，言行必须符合其口吻与当前关系数据]\n`;
    return out;
  }
};

// Aliased export for compatibility
export const prompts = PROMPTS;
