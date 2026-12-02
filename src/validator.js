/**
 * Myriad Lives (万象众生) - Profile Validator
 * Strict validation enforcing female-only constraints, adult compliance, and structural integrity.
 */

export class ValidationError extends Error {
  constructor(message, errors = []) {
    super(message);
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

export class Validator {
  /**
   * Validate NPC Profile against hard constraints and causal schema
   * @param {Object} npc 
   * @returns {{ valid: boolean, errors: string[] }}
   */
  static validateNPC(npc) {
    const errors = [];

    if (!npc || typeof npc !== 'object') {
      return { valid: false, errors: ['NPC 对象不能为空'] };
    }

    // 1. Hard Female Constraint
    if (!npc.identity) {
      errors.push('缺少 identity (身份层) 定义');
    } else {
      if (npc.identity.gender !== 'female') {
        errors.push(`硬性约束违背：角色性别必须为 female (女性)，当前为 '${npc.identity.gender}'`);
      }

      // 2. Adult Compliance Constraint
      if (!npc.identity.age) {
        errors.push('缺少 identity.age 年龄定义');
      } else {
        const age = npc.identity.age;
        if (age.adultConfirmed !== true) {
          errors.push('合规约束违背：identity.age.adultConfirmed 必须为 true (必须确认为成年角色)');
        }
        if (typeof age.value === 'number' && age.value < 18) {
          errors.push(`合规约束违背：角色年龄数值为 ${age.value}，严禁低于 18 岁`);
        }
      }

      if (!npc.identity.name || typeof npc.identity.name !== 'string' || !npc.identity.name.trim()) {
        errors.push('缺少角色名称 identity.name');
      }

      if (!npc.identity.occupation) {
        errors.push('缺少角色身份/职业 identity.occupation');
      }
    }

    // 3. World Context Layer
    if (!npc.worldContext) {
      errors.push('缺少 worldContext (世界观上下文层)');
    } else {
      if (!npc.worldContext.origin) errors.push('worldContext 缺少 origin (出身地区/背景)');
      if (!npc.worldContext.background) errors.push('worldContext 缺少 background (社会身份背景)');
    }

    // 4. Personality Layer
    if (!npc.personality) {
      errors.push('缺少 personality (通用性格层)');
    } else {
      if (!Array.isArray(npc.personality.traits) || npc.personality.traits.length === 0) {
        errors.push('personality.traits 必须包含至少一个性格特质');
      }
      if (!npc.personality.selfImage) {
        errors.push('personality 缺少 selfImage (自我认知/对自己的看法)');
      }
      if (npc.personality.dimensions) {
        const dims = npc.personality.dimensions;
        for (const dim of ['extraversion', 'neuroticism', 'conscientiousness', 'agreeableness', 'openness']) {
          if (dims[dim] !== undefined && (typeof dims[dim] !== 'number' || dims[dim] < 0 || dims[dim] > 100)) {
            errors.push(`personality.dimensions.${dim} 必须在 0 到 100 之间`);
          }
        }
      }
    }

    // 5. Desires & Boundaries Layer
    if (!npc.desiresAndBoundaries) {
      errors.push('缺少 desiresAndBoundaries (欲望与界限层)');
    } else {
      const db = npc.desiresAndBoundaries;
      if (!Array.isArray(db.goals) || db.goals.length === 0) {
        errors.push('desiresAndBoundaries.goals 必须包含明确的个人目标');
      }
      if (!db.boundaries || typeof db.boundaries !== 'object') {
        errors.push('desiresAndBoundaries 缺少 boundaries (界限定义)');
      } else {
        if (!Array.isArray(db.boundaries.refused) || db.boundaries.refused.length === 0) {
          errors.push('boundaries.refused 必须包含不可侵犯的绝对底线/拒绝事项');
        }
      }
    }

    // 6. Behavior Layer
    if (!npc.behavior) {
      errors.push('缺少 behavior (外在表现层)');
    } else {
      if (!npc.behavior.speechStyle) {
        errors.push('behavior.speechStyle 必须包含说话风格/口吻');
      }
    }

    // 7. History Layer
    if (!npc.history) {
      errors.push('缺少 history (经历与成因层)');
    } else {
      if (!npc.history.originStory) {
        errors.push('history.originStory 必须包含经历背景故事');
      }
    }

    // 8. Agency Layer
    if (!npc.agency) {
      errors.push('缺少 agency (自主动机与计划层)');
    } else {
      if (!Array.isArray(npc.agency.shortTermGoals)) {
        errors.push('agency.shortTermGoals 必须为数组');
      }
      if (!Array.isArray(npc.agency.longTermGoals)) {
        errors.push('agency.longTermGoals 必须为数组');
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Validate World Profile
   * @param {Object} world 
   * @returns {{ valid: boolean, errors: string[] }}
   */
  static validateWorld(world) {
    const errors = [];
    if (!world || typeof world !== 'object') {
      return { valid: false, errors: ['世界观档案不能为空'] };
    }
    if (!world.worldId) errors.push('缺少 worldId');
    if (!world.overview || !world.overview.title) errors.push('缺少世界观标题 overview.title');
    if (!world.overview || !world.overview.summary) errors.push('缺少世界观简介 overview.summary');
    if (!Array.isArray(world.facts)) errors.push('facts 必须为事实数组');

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Validate Relationship Profile
   * @param {Object} rel 
   * @returns {{ valid: boolean, errors: string[] }}
   */
  static validateRelationship(rel) {
    const errors = [];
    if (!rel || typeof rel !== 'object') {
      return { valid: false, errors: ['关系档案不能为空'] };
    }
    if (!rel.npcId) errors.push('缺少 npcId');
    if (!rel.otherParty || !rel.otherParty.id) errors.push('缺少对方身份 otherParty.id');
    if (!rel.dimensions) {
      errors.push('缺少 dimensions 维度数据');
    } else {
      const requiredDims = [
        'affection', 'trust', 'respect', 'wariness',
        'security', 'emotionalDependence', 'possessiveness',
        'intimacyWillingness', 'exclusivity'
      ];
      for (const d of requiredDims) {
        const val = rel.dimensions[d];
        if (typeof val !== 'number' || val < 0 || val > 100) {
          errors.push(`关系维度 ${d} 必须为 0-100 的数值`);
        }
      }
    }
    return {
      valid: errors.length === 0,
      errors,
    };
  }
}
